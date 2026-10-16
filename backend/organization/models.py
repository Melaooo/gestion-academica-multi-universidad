from django.db import models
from django.db.models.functions import Lower

ACTIVE_NAME_TAKEN = 'Ya existe una facultad activa con este nombre en esta universidad.'


class FacultyManager(models.Manager):
    def get_by_natural_key(self, name, university_domain):
        # Solo entre las activas: el nombre se repite entre una desactivada y la que la reemplaza.
        return self.get(name=name, university__domain=university_domain, is_active=True)


class Faculty(models.Model):
    """
    Facultad de una universidad (E1-12).

    El nombre solo no se repite entre facultades activas de la misma
    universidad, sin distinguir mayúsculas; una facultad desactivada libera
    su nombre, igual que pasa con las universidades.
    """

    name = models.CharField('nombre', max_length=200)
    university = models.ForeignKey(
        'institutions.University',
        on_delete=models.PROTECT,
        related_name='faculties',
        verbose_name='universidad',
    )
    is_active = models.BooleanField('activa', default=True)

    objects = FacultyManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'university'

    class Meta:
        verbose_name = 'facultad'
        verbose_name_plural = 'facultades'
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                Lower('name'),
                'university',
                condition=models.Q(is_active=True),
                name='organization_faculty_nombre_activo_unico_por_universidad',
                violation_error_message=ACTIVE_NAME_TAKEN,
            ),
        ]

    def __str__(self):
        return self.name

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (self.name, *self.university.natural_key())

    natural_key.dependencies = ['institutions.university']
