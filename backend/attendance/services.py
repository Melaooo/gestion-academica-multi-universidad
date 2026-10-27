from django.db import transaction
from django.utils import timezone

from .models import AttendanceRecord, ClassSession

# Los mismos mensajes de academics: lo desactivado no admite nuevas operaciones.
UNIVERSITY_INACTIVE = 'La universidad está desactivada.'
FACULTY_INACTIVE = 'La facultad está desactivada.'
PROGRAM_INACTIVE = 'La carrera está desactivada.'
COURSE_INACTIVE = 'El curso está desactivado.'
PERIOD_INACTIVE = 'El período académico está desactivado.'
SECTION_INACTIVE = 'La sección está desactivada.'
PERIOD_NOT_STARTED = 'El período {code} comienza el {start:%d/%m/%Y}.'


def record_blocker(section):
    """
    Por qué no se puede registrar asistencia en la sección, o None si se puede. Como el material,
    solo se registra en una sección activa de un período activo, con su universidad, facultad,
    carrera y curso activos; lo ya registrado se sigue consultando. Devuelve el mensaje del
    primero que está desactivado, en ese orden, como academics al crear una sección.

    Además, el período tiene que haber comenzado: una clase no puede ser posterior a hoy ni
    anterior al inicio del período, así que antes de su inicio no hay fecha que aceptar.

    Necesita la sección con su curso, su carrera, su facultad, su universidad y su período.
    """
    program = section.course.program
    period = section.academic_period
    checks = [
        (program.faculty.university.is_active, UNIVERSITY_INACTIVE),
        (program.faculty.is_active, FACULTY_INACTIVE),
        (program.is_active, PROGRAM_INACTIVE),
        (section.course.is_active, COURSE_INACTIVE),
        (period.is_active, PERIOD_INACTIVE),
        (section.is_active, SECTION_INACTIVE),
        # La fecha de hoy en Chile (TIME_ZONE), como al validar la fecha de la clase.
        (period.start_date <= timezone.localdate(), PERIOD_NOT_STARTED.format(code=period.code, start=period.start_date)),
    ]
    return next((message for ok, message in checks if not ok), None)


def record_class(section, date, marks, user):
    """
    Registra una clase de la sección con la marca de cada alumno (E5-01), todo o nada.

    `marks` son pares (inscripción, marca) ya validados por ClassRecordSerializer, uno por cada
    alumno inscrito. Si otra solicitud registró la misma fecha mientras tanto, la restricción de
    la base lanza IntegrityError y no se guarda nada.
    """
    with transaction.atomic():
        class_session = ClassSession.objects.create(section=section, date=date, recorded_by=user)
        AttendanceRecord.objects.bulk_create(
            AttendanceRecord(class_session=class_session, enrollment=enrollment, status=status)
            for enrollment, status in marks
        )
    return class_session
