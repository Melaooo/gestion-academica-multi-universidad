from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxLengthValidator, MinValueValidator
from django.db import models

from academics.models import Course


class ProposalStatus(models.TextChoices):
    """Estados de una propuesta. La API los manda como código y el frontend muestra la etiqueta."""

    DRAFT = 'draft', 'Borrador'
    IN_REVIEW = 'in_review', 'En revisión'
    APPROVED = 'approved', 'Aprobada'
    REJECTED = 'rejected', 'Rechazada'
    SUPERSEDED = 'superseded', 'Reemplazada'


# Una propuesta abierta todavía no está aprobada: el profesor la edita o espera la revisión.
OPEN_STATUSES = [ProposalStatus.DRAFT, ProposalStatus.IN_REVIEW, ProposalStatus.REJECTED]

OPEN_PROPOSAL_EXISTS = 'La sección ya tiene una propuesta abierta.'
OPEN_SYLLABUS_EXISTS = 'El curso ya tiene una propuesta abierta.'
PDF_AND_CONTENT = 'Un syllabus es un PDF o un texto redactado, no los dos.'

# Largo máximo del syllabus redactado en la plataforma (E3-14), en caracteres de Markdown.
CONTENT_MAX_LENGTH = 50_000


def date_outside_period_message(period):
    """Error de una fecha del cronograma que cae fuera del período de la sección."""
    return f'La fecha debe estar dentro del período: del {period.start_date} al {period.end_date}.'


class Proposal(models.Model):
    """
    Base de lo que aprueba el Admin de Carrera: la estructura de la sección y el
    syllabus del curso siguen el mismo flujo.

    Cada versión es una fila. La aprobada es la vigente y las reemplazadas son su
    historial (E3-12). Al corregir una propuesta rechazada se reutiliza la misma
    fila, y el motivo de rechazo se conserva hasta el siguiente rechazo.
    """

    status = models.CharField(
        'estado',
        max_length=16,
        choices=ProposalStatus.choices,
        default=ProposalStatus.DRAFT,
    )
    rejection_reason = models.TextField('motivo de rechazo', blank=True)
    created_at = models.DateTimeField('fecha de creación', auto_now_add=True)
    updated_at = models.DateTimeField('última modificación', auto_now=True)
    submitted_at = models.DateTimeField('fecha de envío', null=True, blank=True)
    # Quien la envió o la revisó no se puede borrar; su cuenta solo se desactiva.
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='+',
        verbose_name='enviada por',
    )
    reviewed_at = models.DateTimeField('fecha de revisión', null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='+',
        verbose_name='revisada por',
    )

    class Meta:
        abstract = True


class CourseSyllabusManager(models.Manager):
    """Deja el PDF fuera de las consultas: se lee recién cuando se usa, como al descargarlo."""

    def get_queryset(self):
        return super().get_queryset().defer('pdf')


class CourseSyllabus(Proposal):
    """
    Syllabus de un curso: los contenidos y lineamientos académicos que rigen sus
    secciones. Es un PDF que sube el profesor (E3-01) o un texto en Markdown que
    redacta en la plataforma (E3-14), nunca los dos: guardar uno borra el otro. El
    sistema no revisa lo que dice: lo revisa a mano el Admin de Carrera.

    Pertenece al curso y no a un profesor: si cambian los profesores del curso,
    los nuevos siguen con él. Un curso tiene a lo más una propuesta abierta y una
    versión vigente. No se puede borrar un curso que tenga syllabus.
    """

    course = models.ForeignKey(
        'academics.Course',
        on_delete=models.PROTECT,
        related_name='syllabi',
        verbose_name='curso',
    )
    # El PDF se guarda en la base de datos y no en el disco, porque en Render el disco
    # se borra con cada deploy. Un borrador puede no tenerlo todavía.
    pdf = models.BinaryField('PDF', null=True, blank=True)
    pdf_name = models.CharField('nombre del PDF', max_length=255, blank=True)
    pdf_size = models.PositiveIntegerField('tamaño del PDF en bytes', null=True, blank=True)
    # Por qué se propone un cambio sobre la versión vigente (E3-12).
    change_reason = models.TextField('motivo del cambio', blank=True)
    # El syllabus redactado en la plataforma, en Markdown (E3-14). Vacío si es un PDF.
    content = models.TextField(
        'contenido redactado',
        blank=True,
        validators=[MaxLengthValidator(CONTENT_MAX_LENGTH)],
    )

    objects = CourseSyllabusManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping. Se arma
    # desde el del curso para seguirlo si cambia, como cuando el curso pase a ser de
    # una carrera (E2-05).
    university_field = f'course__{Course.university_field}'

    class Meta:
        verbose_name = 'syllabus de curso'
        verbose_name_plural = 'syllabus de cursos'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['course'],
                condition=models.Q(status__in=OPEN_STATUSES),
                name='syllabus_coursesyllabus_una_abierta_por_curso',
                violation_error_message=OPEN_SYLLABUS_EXISTS,
            ),
            models.UniqueConstraint(
                fields=['course'],
                condition=models.Q(status=ProposalStatus.APPROVED),
                name='syllabus_coursesyllabus_una_vigente_por_curso',
                violation_error_message='El curso ya tiene una versión vigente.',
            ),
            models.CheckConstraint(
                condition=~models.Q(status=ProposalStatus.REJECTED) | ~models.Q(rejection_reason=''),
                name='syllabus_coursesyllabus_rechazada_con_motivo',
                violation_error_message='Una propuesta rechazada necesita un motivo.',
            ),
            # Un curso no tiene dos syllabus: o el PDF o el texto (E3-14).
            models.CheckConstraint(
                condition=models.Q(pdf_size__isnull=True) | models.Q(content=''),
                name='syllabus_coursesyllabus_pdf_o_texto',
                violation_error_message=PDF_AND_CONTENT,
            ),
        ]

    def __str__(self):
        return f'{self.course} · {self.get_status_display()}'

    def versions(self):
        """Las versiones del syllabus de su curso, incluida esta."""
        return CourseSyllabus.objects.filter(course_id=self.course_id)


class SectionStructure(Proposal):
    """
    Estructura de una sección: sus unidades y su cronograma (E3-04).

    Pertenece a la sección y no al profesor: si cambia el profesor asignado, el
    nuevo sigue con ella. Una sección tiene a lo más una propuesta abierta y una
    versión vigente. No se puede borrar una sección que tenga estructuras.
    """

    section = models.ForeignKey(
        'academics.Section',
        on_delete=models.PROTECT,
        related_name='structures',
        verbose_name='sección',
    )

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'estructura de sección'
        verbose_name_plural = 'estructuras de sección'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['section'],
                condition=models.Q(status__in=OPEN_STATUSES),
                name='syllabus_sectionstructure_una_abierta_por_seccion',
                violation_error_message=OPEN_PROPOSAL_EXISTS,
            ),
            models.UniqueConstraint(
                fields=['section'],
                condition=models.Q(status=ProposalStatus.APPROVED),
                name='syllabus_sectionstructure_una_vigente_por_seccion',
                violation_error_message='La sección ya tiene una versión vigente.',
            ),
            models.CheckConstraint(
                condition=~models.Q(status=ProposalStatus.REJECTED) | ~models.Q(rejection_reason=''),
                name='syllabus_sectionstructure_rechazada_con_motivo',
                violation_error_message='Una propuesta rechazada necesita un motivo.',
            ),
        ]

    def __str__(self):
        return f'{self.section} · {self.get_status_display()}'

    def versions(self):
        """Las versiones de la estructura de su sección, incluida esta."""
        return SectionStructure.objects.filter(section_id=self.section_id)


class StructureUnit(models.Model):
    """Unidad de una estructura. Su número la ordena y no se repite dentro de la estructura."""

    structure = models.ForeignKey(
        SectionStructure,
        on_delete=models.CASCADE,
        related_name='units',
        verbose_name='estructura',
    )
    order = models.PositiveSmallIntegerField('número', validators=[MinValueValidator(1)])
    title = models.CharField('título', max_length=200)
    description = models.TextField('descripción', blank=True)

    class Meta:
        verbose_name = 'unidad'
        verbose_name_plural = 'unidades'
        ordering = ['order']
        constraints = [
            models.UniqueConstraint(
                fields=['structure', 'order'],
                name='syllabus_structureunit_numero_unico_por_estructura',
                violation_error_message='Ya existe una unidad con ese número en esta estructura.',
            ),
        ]

    def __str__(self):
        return f'{self.order}. {self.title}'


class ScheduleEntry(models.Model):
    """
    Fila del cronograma de una estructura: una actividad en una fecha del período
    de la sección. Puede pertenecer a una unidad de la misma estructura o a ninguna;
    si se borra su unidad, la fila queda sin unidad.
    """

    structure = models.ForeignKey(
        SectionStructure,
        on_delete=models.CASCADE,
        related_name='schedule',
        verbose_name='estructura',
    )
    date = models.DateField('fecha')
    activity = models.CharField('actividad', max_length=200)
    unit = models.ForeignKey(
        StructureUnit,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='schedule_entries',
        verbose_name='unidad',
    )

    class Meta:
        verbose_name = 'fila del cronograma'
        verbose_name_plural = 'cronograma'
        # En una misma fecha, las filas quedan en el orden en que se crearon.
        ordering = ['date', 'id']

    def __str__(self):
        return f'{self.date:%d/%m/%Y} · {self.activity}'

    def clean(self):
        super().clean()
        # Sin estructura todavía, como al crearla en el admin, no hay contra qué validar.
        if self.structure_id is None:
            return
        errors = {}
        if self.unit_id is not None and self.unit.structure_id != self.structure_id:
            errors['unit'] = ['La unidad debe ser de la misma estructura.']
        if self.date is not None:
            period = self.structure.section.academic_period
            if not (period.start_date <= self.date <= period.end_date):
                errors['date'] = [date_outside_period_message(period)]
        if errors:
            raise ValidationError(errors)
