from django.core.validators import DomainNameValidator, MaxValueValidator
from django.db import models
from django.db.models.functions import Lower

ACTIVE_NAME_TAKEN = 'Ya existe una universidad activa con este nombre.'
MIN_ATTENDANCE_OUT_OF_RANGE = 'La asistencia mínima debe estar entre 0 y 100 %.'


class Palette(models.TextChoices):
    """
    Paletas de colores que puede elegir una universidad (E1-30). La API manda la clave y
    el frontend la aplica: los colores de cada una están en frontend/src/styles/tokens.css.
    """

    TERRACOTTA = 'terracotta', 'Terracota'
    BLUE = 'blue', 'Azul'
    TEAL = 'teal', 'Petróleo'
    GREEN = 'green', 'Verde'
    BURGUNDY = 'burgundy', 'Burdeo'
    VIOLET = 'violet', 'Violeta'


class UniversityManager(models.Manager):
    def get_by_natural_key(self, domain):
        return self.get(domain=domain.lower())


class University(models.Model):
    """
    Universidad de la plataforma (E1-03).

    El dominio se guarda en minúsculas y nunca se repite, ni siquiera con una
    universidad desactivada, porque los correos de sus usuarios lo siguen usando.
    El nombre solo no se repite entre universidades activas, sin distinguir mayúsculas.
    """

    name = models.CharField('nombre', max_length=200)
    domain = models.CharField(
        'dominio institucional',
        max_length=253,
        unique=True,
        validators=[DomainNameValidator(accept_idna=False)],
        help_text='Por ejemplo, uandes.cl.',
    )
    is_active = models.BooleanField('activa', default=True)
    # E1-09: si se desactiva, no se asignan nuevos ayudantes ni correctores (E2-18).
    uses_support_roles = models.BooleanField('usa ayudantes y correctores', default=True)
    # Asistencia mínima de la universidad, en %: la auditoría del curso marca a quien esté por debajo (E7-03).
    min_attendance = models.PositiveSmallIntegerField(
        'asistencia mínima (porcentaje)', default=70, validators=[MaxValueValidator(100)]
    )
    # E1-30: colores de la interfaz para los usuarios de esta universidad.
    palette = models.CharField(
        'paleta de colores',
        max_length=16,
        choices=Palette.choices,
        default=Palette.TERRACOTTA,
    )

    objects = UniversityManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'pk'

    class Meta:
        verbose_name = 'universidad'
        verbose_name_plural = 'universidades'
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                Lower('name'),
                condition=models.Q(is_active=True),
                name='institutions_university_nombre_activo_unico',
                violation_error_message=ACTIVE_NAME_TAKEN,
            ),
        ]

    def __str__(self):
        return self.name

    def clean(self):
        super().clean()
        self.domain = self.domain.lower()

    def save(self, **kwargs):
        self.domain = self.domain.lower()
        super().save(**kwargs)

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (self.domain,)
