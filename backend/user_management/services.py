from django.core.exceptions import ValidationError
from django.db import transaction

from accounts.models import RoleAssignment, User
from accounts.services import EMAIL_TAKEN, create_account

from .models import SUPPORT_ROLES, UNIVERSITY_USER_ROLES, UserProfile, normalize_rut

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


def update_university_user(user, data):
    """
    Edita los datos y los roles generales de un usuario de universidad (E1-27).

    `data` trae solo lo que cambia: `email`, `full_name`, `nationality`, `rut`,
    `address` y `roles`. La universidad de la cuenta no cambia, y el correo y el RUT
    siguen las mismas reglas que al registrar. Los roles que no se asignan desde aquí,
    como Admin de Facultad, se conservan. Si algo no es válido lanza ValidationError,
    con un error por campo, y no cambia nada.
    """
    university = user.university
    profile = user.profile
    errors = {}

    email = data.get('email')
    if email is not None and email.lower() != user.email:
        user.email = email.lower()
        if User.objects.exclude(pk=user.pk).filter(email=user.email).exists():
            errors['email'] = [EMAIL_TAKEN]
        else:
            try:
                # username se calcula a partir del correo y su choque se revisa en User.clean().
                user.full_clean(exclude=['username', 'password'])
            except ValidationError as error:
                errors.update(error.message_dict)

    excluded = ['user']
    for field in ('full_name', 'nationality', 'rut', 'address'):
        if field in data:
            setattr(profile, field, data[field])
    if 'rut' in data:
        # El RUT puede venir con puntos y espacios: se normaliza antes de revisar el largo.
        try:
            profile.rut = normalize_rut(data['rut'])
        except ValidationError as error:
            errors['rut'] = error.messages
            excluded.append('rut')
    try:
        profile.full_clean(exclude=excluded)
    except ValidationError as error:
        errors.update(error.message_dict)

    roles = data.get('roles')
    if roles is not None:
        current = list(user.role_assignments.values_list('role', flat=True))
        try:
            validate_roles(roles, university, already_assigned=current)
        except ValidationError as error:
            errors.update(error.message_dict)

    if errors:
        raise ValidationError(errors)

    with transaction.atomic():
        if email is not None:
            user.save(update_fields=['email'])
        profile.save()
        if roles is not None:
            user.role_assignments.filter(role__in=UNIVERSITY_USER_ROLES).exclude(role__in=roles).delete()
            for role in roles:
                RoleAssignment.objects.get_or_create(user=user, role=role)
    return user


def assignable_users(university, role=None):
    """
    Los usuarios de la universidad que se pueden elegir para una nueva asignación
    académica: los registrados con E1-25 y con la cuenta activa (E1-28). Con `role`,
    solo los que tienen ese rol.

    Las asignaciones nuevas (profesor de una sección, ayudante, alumno inscrito) deben
    partir de aquí; las que ya existen se conservan aunque la cuenta se desactive.
    """
    users = User.objects.filter(university=university, profile__isnull=False, is_active=True)
    if role is not None:
        users = users.filter(role_assignments__role=role)
    return users.select_related('profile').order_by('profile__full_name', 'email')
