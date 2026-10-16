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


PROGRAM_ACTIVE_NAME_TAKEN = 'Ya existe una carrera activa con este nombre en esta facultad.'


class ProgramManager(models.Manager):
    def get_by_natural_key(self, name, faculty_name, university_domain):
        # Solo entre las activas: el nombre se repite entre una desactivada y la que la reemplaza.
        return self.get(
            name=name,
            faculty__name=faculty_name,
            faculty__is_active=True,
            faculty__university__domain=university_domain,
            is_active=True,
        )


class Program(models.Model):
    """
    Carrera de una facultad (E1-16).

    El nombre solo no se repite entre carreras activas de la misma facultad,
    sin distinguir mayúsculas; una carrera desactivada libera su nombre,
    igual que pasa con facultades y universidades.
    """

    name = models.CharField('nombre', max_length=200)
    faculty = models.ForeignKey(
        Faculty,
        on_delete=models.PROTECT,
        related_name='programs',
        verbose_name='facultad',
    )
    is_active = models.BooleanField('activa', default=True)

    objects = ProgramManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'faculty__university'

    class Meta:
        verbose_name = 'carrera'
        verbose_name_plural = 'carreras'
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                Lower('name'),
                'faculty',
                condition=models.Q(is_active=True),
                name='organization_program_nombre_activo_unico_por_facultad',
                violation_error_message=PROGRAM_ACTIVE_NAME_TAKEN,
            ),
        ]

    def __str__(self):
        return self.name

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (self.name, *self.faculty.natural_key())

    natural_key.dependencies = ['organization.faculty']
