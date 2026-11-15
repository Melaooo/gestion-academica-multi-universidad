from django.contrib.auth import password_validation
from django.core.exceptions import ValidationError
from django.db import transaction

from .models import RoleAssignment, User

EMAIL_TAKEN = 'Ya existe una cuenta con este correo.'
WRONG_CURRENT_PASSWORD = 'La contraseña actual no es correcta.'
PASSWORDS_DIFFER = 'La confirmación no coincide con la nueva contraseña.'
SAME_PASSWORD = 'La nueva contraseña debe ser distinta de la actual.'


def create_account(email, university, role, password, faculty=None, program=None):
    """
    Crea una cuenta con su universidad, su rol y su contraseña inicial.

    La usan los registros de cuentas (E1-07, E1-20, E1-21 y E1-25). El Admin de
    Facultad (E1-20) lleva además su `faculty`, y el Admin de Carrera (E1-21) su
    `program`. Si algo no es válido lanza ValidationError, con un error por campo
    ('email', 'password', 'role', 'faculty' o 'program'), y no crea nada.
    """
    email = email.lower()
    user = User(email=email, university=university)
    errors = {}

    if User.objects.filter(email=email).exists():
        errors['email'] = [EMAIL_TAKEN]
    else:
        try:
            # username se calcula a partir del correo y su choque se revisa en User.clean().
            user.full_clean(exclude=['username', 'password'])
        except ValidationError as error:
            errors.update(error.message_dict)

    try:
        password_validation.validate_password(password, user)
    except ValidationError as error:
        errors['password'] = error.messages

    if errors:
        raise ValidationError(errors)

    user.set_password(password)
    with transaction.atomic():
        user.save()
        RoleAssignment.objects.create(user=user, role=role, faculty=faculty, program=program)
    return user


def validate_email_change(user, email):
    """
    Revisa el nuevo correo de una cuenta que ya existe y, si es válido, lo deja puesto en
    `user` (sin guardar). Aplica las mismas reglas que al crearla: correo del dominio de
    su universidad y sin repetir. Devuelve un diccionario de errores por campo, vacío
    si todo está bien.
    """
    email = email.lower()
    if email == user.email:
        return {}
    if User.objects.exclude(pk=user.pk).filter(email=email).exists():
        return {'email': [EMAIL_TAKEN]}
    user.email = email
    try:
        # username se calcula a partir del correo y su choque se revisa en User.clean().
        user.full_clean(exclude=['username', 'password'])
    except ValidationError as error:
        return error.message_dict
    return {}


def update_password(user, current_password, new_password, new_password_confirmation):
    """
    Cambia la contraseña de `user` (E1-29). Exige su contraseña actual y la nueva dos veces,
    que debe pasar los validadores de Django y ser distinta de la actual, para que la anterior
    deje de servir. Si algo no es válido lanza ValidationError, con un error por campo
    ('current_password', 'new_password' o 'new_password_confirmation'), y no cambia nada.
    """
    errors = {}
    if not user.check_password(current_password):
        errors['current_password'] = [WRONG_CURRENT_PASSWORD]

    if new_password == current_password:
        errors['new_password'] = [SAME_PASSWORD]
    else:
        try:
            password_validation.validate_password(new_password, user)
        except ValidationError as error:
            errors['new_password'] = error.messages

    if new_password != new_password_confirmation:
        errors['new_password_confirmation'] = [PASSWORDS_DIFFER]

    if errors:
        raise ValidationError(errors)

    user.set_password(new_password)
    user.save(update_fields=['password'])
