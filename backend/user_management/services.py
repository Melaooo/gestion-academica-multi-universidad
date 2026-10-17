from django.core.exceptions import ValidationError
from django.db import transaction

from accounts.models import RoleAssignment
from accounts.services import create_account

from .models import SUPPORT_ROLES, UserProfile, normalize_rut

SUPPORT_ROLES_DISABLED = 'Esta universidad no usa ayudantes ni correctores.'


def validate_roles(roles, university, already_assigned=()):
    """
    Revisa los roles que se asignan a un usuario de la universidad.

    Los roles de apoyo solo se aceptan si la universidad los usa; los que el usuario
    ya tenía se conservan aunque se hayan desactivado después.
    """
    if not roles:
        raise ValidationError({'roles': ['Indica al menos un rol.']})
    new_support_roles = [role for role in roles if role in SUPPORT_ROLES and role not in already_assigned]
    if new_support_roles and not university.uses_support_roles:
        raise ValidationError({'roles': [SUPPORT_ROLES_DISABLED]})


def register_university_user(university, email, password, roles, full_name, nationality, rut, address):
    """
    Registra un profesor, alumno, ayudante o corrector en la universidad (E1-25).

    Crea la cuenta con sus roles y su perfil, o no crea nada. Si algo no es válido
    lanza ValidationError, con un error por campo.
    """
    errors = {}
    # El RUT puede venir con puntos y espacios: se normaliza antes de revisar el largo.
    try:
        rut = normalize_rut(rut)
        excluded = ['user']
    except ValidationError as error:
        errors['rut'] = error.messages
        excluded = ['user', 'rut']
    profile = UserProfile(
        university=university, full_name=full_name, nationality=nationality, rut=rut, address=address
    )
    try:
        profile.full_clean(exclude=excluded)
    except ValidationError as error:
        errors.update(error.message_dict)
    try:
        validate_roles(roles, university)
    except ValidationError as error:
        errors.update(error.message_dict)

    if not roles:
        # Sin roles no hay con qué crear la cuenta.
        raise ValidationError(errors)

    # Los errores de la cuenta (correo y contraseña) se informan junto con los demás.
    with transaction.atomic():
        try:
            user = create_account(email, university, roles[0], password)
        except ValidationError as error:
            errors.update(error.message_dict)
            user = None
        if errors:
            raise ValidationError(errors)
        for role in roles[1:]:
            RoleAssignment.objects.create(user=user, role=role)
        profile.user = user
        profile.save()
    return user
