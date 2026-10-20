import re

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models

from accounts.models import Role

# Roles que el Admin de Universidad asigna a los usuarios de su universidad (E1-25).
# Los de apoyo solo se pueden asignar si la universidad los usa (E1-09).
SUPPORT_ROLES = (Role.TEACHING_ASSISTANT, Role.GRADER)
UNIVERSITY_USER_ROLES = (Role.PROFESSOR, Role.STUDENT, *SUPPORT_ROLES)

RUT_TAKEN = 'Ya existe un usuario con este RUT en la universidad.'


def rut_check_digit(body):
    """Dígito verificador de un RUT, calculado con módulo 11 sobre sus dígitos."""
    total = sum(int(digit) * (2 + index % 6) for index, digit in enumerate(reversed(body)))
    remainder = 11 - total % 11
    return {11: '0', 10: 'K'}.get(remainder, str(remainder))


def normalize_rut(value):
    """Devuelve el RUT como `12345678-5`, sin puntos, o lanza ValidationError si no es válido."""
    cleaned = re.sub(r'[.\s-]', '', value).upper()
    if not re.fullmatch(r'\d{6,8}[\dK]', cleaned):
        raise ValidationError('Ingresa un RUT válido, por ejemplo 12.345.678-5.')
    body, check_digit = cleaned[:-1], cleaned[-1]
    if rut_check_digit(body) != check_digit:
        raise ValidationError('El dígito verificador del RUT no es válido.')
    return f'{int(body)}-{check_digit}'


class UserProfileManager(models.Manager):
    def get_by_natural_key(self, email):
        return self.get(user__email=email)


class UserProfile(models.Model):
    """
    Datos personales de un usuario de universidad (E1-25).

    La universidad se copia de la del usuario para que la base de datos garantice
    que el RUT no se repite dentro de una misma universidad. Una persona que está
    en dos universidades tiene una cuenta, y un perfil, en cada una.
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='profile',
        verbose_name='usuario',
    )
    university = models.ForeignKey(
        'institutions.University',
        on_delete=models.PROTECT,
        related_name='user_profiles',
        editable=False,
        verbose_name='universidad',
    )
    full_name = models.CharField('nombre completo', max_length=200)
    nationality = models.CharField('nacionalidad', max_length=100)
    rut = models.CharField('RUT', max_length=12)
    address = models.CharField('dirección', max_length=255)

    objects = UserProfileManager()

    class Meta:
        verbose_name = 'perfil de usuario'
        verbose_name_plural = 'perfiles de usuario'
        constraints = [
            models.UniqueConstraint(fields=['university', 'rut'], name='user_management_rut_unico_por_universidad'),
        ]

    def __str__(self):
        return self.full_name

    def clean(self):
        super().clean()
        errors = {}
        try:
            self.rut = normalize_rut(self.rut)
        except ValidationError as error:
            errors['rut'] = error.messages
        else:
            others = UserProfile.objects.exclude(pk=self.pk).filter(university_id=self.university_id, rut=self.rut)
            if others.exists():
                errors['rut'] = [RUT_TAKEN]
        if errors:
            raise ValidationError(errors)

    def save(self, **kwargs):
        self.university_id = self.user.university_id
        super().save(**kwargs)

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return self.user.natural_key()

    natural_key.dependencies = ['accounts.user']
