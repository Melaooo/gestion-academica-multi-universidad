from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from grades.models import MAX_GRADE, MIN_GRADE

PENDING_REQUEST_EXISTS = 'Esta nota ya tiene una solicitud de excepción pendiente.'
SAME_VALUE = 'La nota propuesta debe ser distinta de la nota actual.'


class ExceptionStatus(models.TextChoices):
    """
    Estados de una solicitud de excepción. La API los manda como código y el frontend muestra la
    etiqueta. Aprobada y Rechazada las resuelve el Admin de Facultad; Aplicada es la que se aplicó
    sola porque el acta se reabrió mientras estaba pendiente (services.apply_pending_requests).
    """

    PENDING = 'pending', 'Pendiente'
    APPROVED = 'approved', 'Aprobada'
    REJECTED = 'rejected', 'Rechazada'
    APPLIED = 'applied', 'Aplicada'


class ExceptionRequest(models.Model):
    """
    Solicitud para cambiar una nota oficial después del cierre del acta (E7-06 a E7-10).

    El profesor la pide para una nota de su sección, con la nota propuesta y una justificación, y
    queda guardada la nota que había al pedirla. La nota oficial no cambia mientras la solicitud está
    pendiente. El Admin de Facultad la aprueba, y entonces la nota toma el valor propuesto, o la
    rechaza con un motivo que ve el profesor. Si antes el acta se reabre, la solicitud se aplica sola:
    la nota toma el valor propuesto y la solicitud queda Aplicada, sin nadie que la haya resuelto. Una
    nota tiene a lo más una solicitud pendiente; las resueltas quedan como historial, y una nota con
    solicitudes no se puede borrar.
    """

    grade = models.ForeignKey(
        'grades.Grade',
        on_delete=models.PROTECT,
        related_name='exception_requests',
        verbose_name='nota',
    )
    previous_value = models.DecimalField(
        'nota anterior',
        max_digits=3,
        decimal_places=1,
        validators=[MinValueValidator(MIN_GRADE), MaxValueValidator(MAX_GRADE)],
    )
    proposed_value = models.DecimalField(
        'nota propuesta',
        max_digits=3,
        decimal_places=1,
        validators=[MinValueValidator(MIN_GRADE), MaxValueValidator(MAX_GRADE)],
    )
    justification = models.TextField('justificación')
    status = models.CharField(
        'estado',
        max_length=10,
        choices=ExceptionStatus.choices,
        default=ExceptionStatus.PENDING,
    )
    rejection_reason = models.TextField('motivo de rechazo', blank=True)
    # Quien la pidió o la resolvió no se puede borrar; su cuenta solo se desactiva.
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='+',
        verbose_name='solicitada por',
    )
    requested_at = models.DateTimeField('fecha de solicitud', auto_now_add=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='+',
        verbose_name='resuelta por',
    )
    reviewed_at = models.DateTimeField('fecha de resolución', null=True, blank=True)

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'grade__evaluation__section__academic_period__university'

    class Meta:
        verbose_name = 'solicitud de excepción'
        verbose_name_plural = 'solicitudes de excepción'
        ordering = ['-requested_at', '-id']
        constraints = [
            models.UniqueConstraint(
                fields=['grade'],
                condition=models.Q(status=ExceptionStatus.PENDING),
                name='exceptions_exceptionrequest_una_pendiente_por_nota',
                violation_error_message=PENDING_REQUEST_EXISTS,
            ),
            models.CheckConstraint(
                condition=models.Q(
                    previous_value__gte=MIN_GRADE,
                    previous_value__lte=MAX_GRADE,
                    proposed_value__gte=MIN_GRADE,
                    proposed_value__lte=MAX_GRADE,
                ),
                name='exceptions_exceptionrequest_notas_dentro_de_la_escala',
            ),
            models.CheckConstraint(
                condition=~models.Q(proposed_value=models.F('previous_value')),
                name='exceptions_exceptionrequest_nota_propuesta_distinta',
                violation_error_message=SAME_VALUE,
            ),
            models.CheckConstraint(
                condition=~models.Q(justification=''),
                name='exceptions_exceptionrequest_con_justificacion',
                violation_error_message='La solicitud necesita una justificación.',
            ),
            models.CheckConstraint(
                condition=~models.Q(status=ExceptionStatus.REJECTED) | ~models.Q(rejection_reason=''),
                name='exceptions_exceptionrequest_rechazada_con_motivo',
                violation_error_message='Una solicitud rechazada necesita un motivo.',
            ),
        ]

    def __str__(self):
        return (
            f'{self.grade.enrollment.student} · {self.grade.evaluation} · '
            f'{self.previous_value} → {self.proposed_value} · {self.get_status_display()}'
        )
