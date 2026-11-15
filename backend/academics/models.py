from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone


# Cupo máximo de una sección (E2-11)
MAX_SECTION_CAPACITY = 200


class AcademicPeriodManager(models.Manager):
    def get_by_natural_key(self, university_domain, year, term):
        return self.get(university__domain=university_domain, year=year, term=term)


class AcademicPeriod(models.Model):
    """
    Período académico de una universidad (E2-01).

    Se identifica por año + semestre, de forma que queda 2026-10.
    Una universidad no puede repetir el mismo año y semestre.
    Las fechas deben cumplir: inicio < cierre de notas <= término.
    """

    class Term(models.TextChoices):
        FIRST = '10', 'Primer semestre'
        SECOND = '20', 'Segundo semestre'

    university = models.ForeignKey(
        'institutions.University',
        on_delete=models.PROTECT,
        related_name='academic_periods',
        verbose_name='universidad',
    )

    year = models.PositiveSmallIntegerField(
        'año',
        validators=[MinValueValidator(2000), MaxValueValidator(2100)],
    )
    term = models.CharField('semestre', max_length=2, choices=Term.choices)
    start_date = models.DateField('fecha de inicio')
    end_date = models.DateField('fecha de término')
    grades_deadline = models.DateField('fecha de cierre de notas')
    is_active = models.BooleanField('activo', default=True)

    objects = AcademicPeriodManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'university'

    class Meta:
        verbose_name = 'período académico'
        verbose_name_plural = 'períodos académicos'
        ordering = ['-year', '-term']
        constraints = [
            models.UniqueConstraint(
                fields=['university', 'year', 'term'],
                name='academics_academicperiod_semestre_unico_por_universidad',
                violation_error_message='Esta universidad ya tiene un período con ese año y semestre.',
            ),
        ]

    @property
    def code(self):
        return f'{self.year}-{self.term}'

    @property
    def grades_closed(self):
        """
        Si las actas de las secciones del período están cerradas (E7-04 y E7-05). Se cierran solas al
        terminar el día de la fecha de cierre de notas, en la hora de Chile: se calcula al consultar,
        así que no hay nada que ejecutar ni guardar. Si esa fecha se atrasa, las actas se reabren.
        """
        return timezone.localdate() > self.grades_deadline

    def __str__(self):
        return self.code

    def clean(self):
        super().clean()
        if not (self.start_date and self.end_date and self.grades_deadline):
            return
        if self.start_date >= self.end_date:
            raise ValidationError({'end_date': 'La fecha de término debe ser posterior a la de inicio.'})
        if not (self.start_date < self.grades_deadline <= self.end_date):
            raise ValidationError(
                {'grades_deadline': 'La fecha de cierre de notas debe estar entre el inicio y el término del período.'}
            )

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (*self.university.natural_key(), self.year, self.term)

    natural_key.dependencies = ['institutions.university']


class CourseManager(models.Manager):
    def get_by_natural_key(self, code, program_name, faculty_name, university_domain):
        return self.get(
            code=code,
            program__name=program_name,
            program__faculty__name=faculty_name,
            program__faculty__university__domain=university_domain,
        )


class Course(models.Model):
    """
    Curso de una carrera (E2-05).

    La sigla se guarda sin espacios al inicio ni al final y en mayúsculas. No
    se repite dentro de la carrera, ni siquiera con un curso desactivado.
    La universidad viene de la facultad de la carrera.
    """

    program = models.ForeignKey(
        'organization.Program',
        on_delete=models.PROTECT,
        related_name='courses',
        verbose_name='carrera',
    )

    code = models.CharField('sigla', max_length=20)
    name = models.CharField('nombre', max_length=200)
    is_active = models.BooleanField('activo', default=True)

    objects = CourseManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'program__faculty__university'

    class Meta:
        verbose_name = 'curso'
        verbose_name_plural = 'cursos'
        ordering = ['code']
        constraints = [
            models.UniqueConstraint(
                fields=['program', 'code'],
                name='academics_course_sigla_unica_por_carrera',
                violation_error_message='Ya existe un curso con esa sigla en esta carrera.',
            ),
        ]

    def __str__(self):
        return f'{self.code} · {self.name}'

    def clean(self):
        super().clean()
        self.code = self._normalize_code()

    def save(self, **kwargs):
        self.code = self._normalize_code()
        super().save(**kwargs)

    def _normalize_code(self):
        return self.code.strip().upper()

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (self.code, *self.program.natural_key())

    natural_key.dependencies = ['organization.program']


def section_lookups(prefix, code, program_name, faculty_name, university_domain, year, term, number):
    """
    Filtros para encontrar una sección por su clave natural. `prefix` es el camino hasta la
    sección desde el modelo que se busca, por ejemplo 'section__' para una inscripción.
    """
    return {
        f'{prefix}course__code': code,
        f'{prefix}course__program__name': program_name,
        f'{prefix}course__program__faculty__name': faculty_name,
        f'{prefix}course__program__faculty__university__domain': university_domain,
        f'{prefix}academic_period__university__domain': university_domain,
        f'{prefix}academic_period__year': year,
        f'{prefix}academic_period__term': term,
        f'{prefix}number': number,
    }


class SectionManager(models.Manager):
    def get_by_natural_key(self, *key):
        return self.get(**section_lookups('', *key))


class Section(models.Model):
    """
    Sección de un curso en un período académico (E2-11).

    El curso y el período deben ser de la misma universidad, el número de
    sección no se repite para un mismo curso y período, y los cupos van entre
    1 y 200 personas. El profesor es opcional: se asigna después, desde la
    planta docente de la carrera (E2-15), y hasta entonces el modelo no valida
    quién es. No se puede borrar un curso, un período ni un usuario que tenga
    secciones asociadas; en ese caso solo se pueden desactivar.
    """

    course = models.ForeignKey(
        Course,
        on_delete=models.PROTECT,
        related_name='sections',
        verbose_name='curso',
    )
    academic_period = models.ForeignKey(
        AcademicPeriod,
        on_delete=models.PROTECT,
        related_name='sections',
        verbose_name='período académico',
    )
    number = models.PositiveSmallIntegerField(
        'número de sección',
        validators=[MinValueValidator(1)],
    )
    capacity = models.PositiveSmallIntegerField(
        'cupos',
        validators=[
            MinValueValidator(1),
            MaxValueValidator(MAX_SECTION_CAPACITY),
        ],
    )
    professor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='taught_sections',
        verbose_name='profesor',
    )
    is_active = models.BooleanField('activo', default=True)

    objects = SectionManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'academic_period__university'

    class Meta:
        verbose_name = 'sección'
        verbose_name_plural = 'secciones'
        ordering = ['academic_period', 'course', 'number']
        constraints = [
            models.UniqueConstraint(
                fields=['course', 'academic_period', 'number'],
                name='academics_section_numero_unico_por_curso_y_periodo',
                violation_error_message='Ya existe una sección con ese curso, período académico y número.',
            ),
        ]

    def __str__(self):
        return f'{self.course.code} · {self.academic_period.code} · sección {self.number}'

    def clean(self):
        super().clean()
        previous_course_id = None
        previous_period_id = None
        if not self._state.adding:
            previous = (
                Section.objects
                    .filter(pk=self.pk)
                    .values_list('course_id', 'academic_period_id')
                    .first()
            )
            previous_course_id, previous_period_id = previous if previous else (None, None)

        errors = {}

        if self.course_id and (self.course_id != previous_course_id):
            if not self.course.is_active:
                errors['course'] = ['El curso debe estar activo.']
        if self.academic_period_id and (self.academic_period_id != previous_period_id):
            if not self.academic_period.is_active:
                errors['academic_period'] = ['El período académico debe estar activo.']
        if self.course_id and self.academic_period_id:
            if self.course.program.faculty.university_id != self.academic_period.university_id:
                errors.setdefault('course', []).append('El curso debe ser de la misma universidad que el período académico.')
        if errors:
            raise ValidationError(errors)

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    # El período es de la misma universidad que el curso, así que basta su año y semestre.
    def natural_key(self):
        return (*self.course.natural_key(), self.academic_period.year, self.academic_period.term, self.number)

    natural_key.dependencies = ['academics.course', 'academics.academicperiod']


class TeachingStaffMemberManager(models.Manager):
    def get_by_natural_key(self, program_name, faculty_name, university_domain, professor_email):
        return self.get(
            program__name=program_name,
            program__faculty__name=faculty_name,
            program__faculty__university__domain=university_domain,
            professor__email=professor_email,
        )


class TeachingStaffMember(models.Model):
    """
    Profesor de la planta docente de una carrera (E2-09 y E2-10).

    Solo los profesores de la planta se podrán asignar a las secciones de la
    carrera (E2-15). Quitar a un profesor borra esta fila, no su cuenta.
    """

    program = models.ForeignKey(
        'organization.Program',
        on_delete=models.PROTECT,
        related_name='teaching_staff',
        verbose_name='carrera',
    )
    professor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='teaching_staff',
        verbose_name='profesor',
    )

    objects = TeachingStaffMemberManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'program__faculty__university'

    class Meta:
        verbose_name = 'miembro de la planta docente'
        verbose_name_plural = 'planta docente'
        ordering = ['program__name', 'professor__email']
        constraints = [
            models.UniqueConstraint(
                fields=['program', 'professor'],
                name='academics_teachingstaffmember_profesor_unico_por_carrera',
                violation_error_message='Este profesor ya está en la planta docente de esta carrera.',
            ),
        ]

    def __str__(self):
        return f'{self.professor} · {self.program}'

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (*self.program.natural_key(), self.professor.email)

    natural_key.dependencies = ['organization.program', 'accounts.user']


class EnrollmentManager(models.Manager):
    def get_by_natural_key(self, *key):
        *section_key, student_email = key
        return self.get(**section_lookups('section__', *section_key), student__email=student_email)


class Enrollment(models.Model):
    """
    Inscripción de un alumno en una sección (E2-16 y E2-17).

    Solo registra que el alumno pertenece a la sección dentro de la plataforma; no es
    una toma de ramos. Desinscribir lo desactiva (`is_active=False`) en vez de borrar
    la fila, para conservar el historial; inscribirlo de nuevo la reactiva. No se puede
    borrar una sección ni un usuario que tenga inscripciones.
    """

    section = models.ForeignKey(
        Section,
        on_delete=models.PROTECT,
        related_name='enrollments',
        verbose_name='sección',
    )
    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='enrollments',
        verbose_name='alumno',
    )
    is_active = models.BooleanField('activo', default=True)

    objects = EnrollmentManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'inscripción'
        verbose_name_plural = 'inscripciones'
        ordering = ['student__email']
        constraints = [
            models.UniqueConstraint(
                fields=['student', 'section'],
                name='academics_enrollment_alumno_unico_por_seccion',
                violation_error_message='Este alumno ya está inscrito en esta sección.',
            ),
        ]

    def __str__(self):
        return f'{self.student} · {self.section}'

    def clean(self):
        super().clean()
        if not (self.section_id and self.student_id):
            return
        # La universidad de la sección es la de su período académico.
        if self.student.university_id != self.section.academic_period.university_id:
            raise ValidationError({'student': ['El alumno debe ser de la misma universidad que la sección.']})

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (*self.section.natural_key(), self.student.email)

    natural_key.dependencies = ['academics.section', 'accounts.user']


class SectionSupportStaffMemberManager(models.Manager):
    def get_by_natural_key(self, *key):
        *section_key, user_email, role = key
        return self.get(**section_lookups('section__', *section_key), user__email=user_email, role=role)


class SectionSupportStaffMember(models.Model):
    """
    Ayudante o corrector asignado a una sección (E2-18 y E2-19).

    Lo asigna el profesor de la sección, entre los usuarios de su universidad que tienen ese
    rol de apoyo. Quitarlo borra esta fila, no su cuenta ni sus roles. Un mismo usuario puede
    ser ayudante y corrector de la misma sección, pero no repetir el mismo rol.
    """

    class SupportRole(models.TextChoices):
        TEACHING_ASSISTANT = 'teaching_assistant', 'Ayudante'
        GRADER = 'grader', 'Corrector'

    section = models.ForeignKey(
        Section,
        on_delete=models.PROTECT,
        related_name='support_staff',
        verbose_name='sección',
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='support_assignments',
        verbose_name='usuario',
    )
    role = models.CharField('rol', max_length=20, choices=SupportRole.choices)

    objects = SectionSupportStaffMemberManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'ayudante o corrector de sección'
        verbose_name_plural = 'ayudantes y correctores de sección'
        ordering = ['role', 'user__email']
        constraints = [
            models.UniqueConstraint(
                fields=['section', 'user', 'role'],
                name='academics_sectionsupportstaffmember_rol_unico_por_seccion',
                violation_error_message='Este usuario ya tiene ese rol de apoyo en esta sección.',
            ),
        ]

    def __str__(self):
        return f'{self.user} · {self.get_role_display()} · {self.section}'

    def clean(self):
        super().clean()
        if not (self.section_id and self.user_id):
            return
        # La universidad de la sección es la de su período académico.
        if self.user.university_id != self.section.academic_period.university_id:
            raise ValidationError({'user': ['El usuario debe ser de la misma universidad que la sección.']})

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (*self.section.natural_key(), self.user.email, self.role)

    natural_key.dependencies = ['academics.section', 'accounts.user']
