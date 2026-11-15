from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models.functions import Lower

EVALUATION_NAME_TAKEN = 'La sección ya tiene una evaluación con ese nombre.'
GRADE_CHANGE_IMMUTABLE = 'El registro de un cambio de nota no se puede modificar ni eliminar.'

# Escala de evaluación chilena, de 1,0 a 7,0 con un decimal. Es igual para todas las
# universidades porque ninguna historia permite configurarla (E6-06).
MIN_GRADE = Decimal('1.0')
MAX_GRADE = Decimal('7.0')


class Evaluation(models.Model):
    """
    Evaluación de una sección (E6-01), por ejemplo «Control 1» o «Examen».

    El nombre no se repite dentro de la sección, sin distinguir mayúsculas. La ponderación
    (E6-05) es el porcentaje que la evaluación pesa en el promedio; una evaluación sin
    ponderación no entra al promedio. No se puede borrar una sección que tenga evaluaciones:
    en ese caso solo se puede desactivar.
    """

    section = models.ForeignKey(
        'academics.Section',
        on_delete=models.PROTECT,
        related_name='evaluations',
        verbose_name='sección',
    )
    name = models.CharField('nombre', max_length=120)
    date = models.DateField('fecha', null=True, blank=True)
    weight = models.DecimalField(
        'ponderación (%)',
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(0), MaxValueValidator(100)],
    )
    created_at = models.DateTimeField('creada', auto_now_add=True)

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'evaluación'
        verbose_name_plural = 'evaluaciones'
        ordering = ['created_at', 'pk']
        constraints = [
            models.UniqueConstraint(
                'section',
                Lower('name'),
                name='grades_evaluation_nombre_unico_por_seccion',
                violation_error_message=EVALUATION_NAME_TAKEN,
            ),
        ]

    def __str__(self):
        return f'{self.name} · {self.section}'


class Grade(models.Model):
    """
    Nota de un alumno en una evaluación (E6-06 y E6-08 a E6-11).

    Hay una sola nota por alumno y evaluación. La del profesor es oficial desde que la ingresa; la de
    un ayudante o corrector queda pendiente hasta que el profesor la aprueba (oficial) o la rechaza.
    Solo las oficiales las ve el alumno y entran al promedio. Quien ingresó una nota rechazada puede
    volver a ingresarla, y eso la deja pendiente de nuevo. Cuelga de la inscripción, no del usuario,
    para que la nota siga a la sección. No se puede borrar una evaluación ni una inscripción que
    tenga notas.
    """

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pendiente de validación'
        OFFICIAL = 'official', 'Oficial'
        REJECTED = 'rejected', 'Rechazada'

    evaluation = models.ForeignKey(
        Evaluation,
        on_delete=models.PROTECT,
        related_name='grades',
        verbose_name='evaluación',
    )
    enrollment = models.ForeignKey(
        'academics.Enrollment',
        on_delete=models.PROTECT,
        related_name='grades',
        verbose_name='inscripción',
    )
    value = models.DecimalField(
        'nota',
        max_digits=3,
        decimal_places=1,
        validators=[MinValueValidator(MIN_GRADE), MaxValueValidator(MAX_GRADE)],
    )
    status = models.CharField('estado', max_length=10, choices=Status.choices)
    entered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='entered_grades',
        verbose_name='ingresada por',
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='reviewed_grades',
        verbose_name='validada por',
    )
    updated_at = models.DateTimeField('modificada', auto_now=True)

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'evaluation__section__academic_period__university'

    class Meta:
        verbose_name = 'nota'
        verbose_name_plural = 'notas'
        ordering = ['evaluation_id', 'enrollment__student__email']
        constraints = [
            models.UniqueConstraint(
                fields=['evaluation', 'enrollment'],
                name='grades_grade_nota_unica_por_alumno_y_evaluacion',
                violation_error_message='Este alumno ya tiene una nota en esta evaluación.',
            ),
            models.CheckConstraint(
                condition=models.Q(value__gte=MIN_GRADE, value__lte=MAX_GRADE),
                name='grades_grade_nota_dentro_de_la_escala',
            ),
        ]

    def __str__(self):
        return f'{self.value} · {self.enrollment.student} · {self.evaluation}'


class GradeChange(models.Model):
    """
    Modificación de una nota oficial (E7-01): el valor anterior, el nuevo, quién la cambió, cuándo y
    por qué. El Admin de Facultad lo consulta en el historial de la sección (E7-02).

    Solo se registra el cambio de valor de una nota que ya era oficial: ingresar una nota por primera
    vez, o reemplazar una pendiente o rechazada, no deja registro. Es inmutable: no hay endpoint para
    editarlo ni borrarlo, `/admin/` lo muestra de solo lectura y el modelo rechaza ambas cosas. Una
    nota con registro no se puede borrar.
    """

    grade = models.ForeignKey(Grade, on_delete=models.PROTECT, related_name='changes', verbose_name='nota')
    previous_value = models.DecimalField('nota anterior', max_digits=3, decimal_places=1)
    new_value = models.DecimalField('nota nueva', max_digits=3, decimal_places=1)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='grade_changes',
        verbose_name='modificada por',
    )
    changed_at = models.DateTimeField('modificada', auto_now_add=True)
    reason = models.TextField('motivo')

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'grade__evaluation__section__academic_period__university'

    class Meta:
        verbose_name = 'cambio de nota'
        verbose_name_plural = 'cambios de notas'
        ordering = ['changed_at', 'pk']

    def __str__(self):
        return f'{self.previous_value} → {self.new_value} · {self.grade.enrollment.student} · {self.grade.evaluation}'

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError(GRADE_CHANGE_IMMUTABLE)
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError(GRADE_CHANGE_IMMUTABLE)
