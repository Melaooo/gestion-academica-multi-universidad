from django.conf import settings
from django.db import models

DATE_TAKEN = 'Ya hay una clase registrada en esa fecha.'


class AttendanceStatus(models.TextChoices):
    """
    La marca de un alumno en una clase. En el porcentaje (E5-04, E5-06 y los reportes de la
    Épica 10) solo Presente cuenta como asistencia: Justificado cuenta como Ausente, y la diferencia
    queda en el registro (ver services.attendance_percentage).
    """

    PRESENT = 'present', 'Presente'
    ABSENT = 'absent', 'Ausente'
    EXCUSED = 'excused', 'Justificado'


class ClassSession(models.Model):
    """
    Clase de una sección en la que el profesor pasó lista (E5-01). Se identifica por su fecha:
    una sección tiene a lo más una clase por día.

    Pertenece a la sección y no a quien la registró: si la sección cambia de profesor (E2-22),
    el nuevo ve su asistencia. No se puede borrar una sección que tenga clases.
    """

    section = models.ForeignKey(
        'academics.Section',
        on_delete=models.PROTECT,
        related_name='class_sessions',
        verbose_name='sección',
    )
    date = models.DateField('fecha')
    # Quien la registró no se puede borrar; su cuenta solo se desactiva.
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='+',
        verbose_name='registrada por',
    )
    created_at = models.DateTimeField('fecha de registro', auto_now_add=True)

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'clase'
        verbose_name_plural = 'clases'
        # La más reciente va primero.
        ordering = ['-date', '-id']
        constraints = [
            models.UniqueConstraint(
                fields=['section', 'date'],
                name='attendance_classsession_fecha_unica_por_seccion',
                violation_error_message=DATE_TAKEN,
            ),
        ]

    def __str__(self):
        return f'{self.section} · {self.date:%d/%m/%Y}'


class AttendanceRecord(models.Model):
    """
    Marca de asistencia de un alumno en una clase (E5-01). Hay una sola por alumno y clase. El
    profesor la puede corregir (E5-03), pero no quitar: una vez marcado, el alumno siempre tiene
    marca en esa clase.

    Cuelga de la inscripción y no del usuario, como las notas: si el alumno se desinscribe,
    la marca se conserva. No se puede borrar una clase ni una inscripción que tenga marcas.
    """

    class_session = models.ForeignKey(
        ClassSession,
        on_delete=models.PROTECT,
        related_name='records',
        verbose_name='clase',
    )
    enrollment = models.ForeignKey(
        'academics.Enrollment',
        on_delete=models.PROTECT,
        related_name='attendance_records',
        verbose_name='inscripción',
    )
    status = models.CharField('marca', max_length=10, choices=AttendanceStatus.choices)

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'class_session__section__academic_period__university'

    class Meta:
        verbose_name = 'marca de asistencia'
        verbose_name_plural = 'marcas de asistencia'
        ordering = ['class_session', 'enrollment__student__email']
        constraints = [
            models.UniqueConstraint(
                fields=['class_session', 'enrollment'],
                name='attendance_attendancerecord_marca_unica_por_alumno_y_clase',
                violation_error_message='Este alumno ya tiene una marca en esta clase.',
            ),
        ]

    def __str__(self):
        return f'{self.get_status_display()} · {self.enrollment.student} · {self.class_session}'


class AttendanceEvent(models.Model):
    """
    Corrección de una marca de asistencia (E5-03): la marca anterior, la nueva, quién la cambió y
    cuándo. No tiene pantalla; queda en la base de datos, por ejemplo para la auditoría del curso
    (E7-03).

    Solo registra el cambio de una marca que ya existía: la que recibe al corregir un alumno que se
    inscribió después de la clase no deja registro. Una marca o una cuenta con registro no se pueden
    borrar.
    """

    record = models.ForeignKey(
        AttendanceRecord,
        on_delete=models.PROTECT,
        related_name='events',
        verbose_name='marca',
    )
    previous_status = models.CharField('marca anterior', max_length=10, choices=AttendanceStatus.choices)
    new_status = models.CharField('marca nueva', max_length=10, choices=AttendanceStatus.choices)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='+',
        verbose_name='usuario',
    )
    created_at = models.DateTimeField('fecha', auto_now_add=True)

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'record__class_session__section__academic_period__university'

    class Meta:
        verbose_name = 'corrección de asistencia'
        verbose_name_plural = 'correcciones de asistencia'
        ordering = ['created_at', 'id']

    def __str__(self):
        return (
            f'{self.record.enrollment.student} · {self.record.class_session} · '
            f'{self.get_previous_status_display()} → {self.get_new_status_display()}'
        )
