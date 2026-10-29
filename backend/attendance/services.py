from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from .models import AttendanceEvent, AttendanceRecord, AttendanceStatus, ClassSession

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
    Por qué no se puede registrar asistencia en la sección, o None si se puede. Vale para registrar
    una clase (E5-01) y para corregirla (E5-03). Como el material, solo se registra en una sección
    activa de un período activo, con su universidad, facultad, carrera y curso activos; lo ya
    registrado se sigue consultando. Devuelve el mensaje del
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


def correct_class(class_session, marks, user):
    """
    Corrige marcas de una clase (E5-03), todo o nada. `marks` son pares (inscripción, marca) ya
    validados por CorrectionSerializer; los alumnos que no vienen quedan como estaban.

    Cambiar una marca deja una corrección en AttendanceEvent, con la anterior y la nueva; repetir la
    misma marca no cambia nada. Un alumno sin marca, porque se inscribió después de la clase, la
    recibe sin dejar registro.
    """
    with transaction.atomic():
        # Bloquea la clase: dos correcciones a la vez se aplican una después de la otra, y la segunda
        # parte de las marcas que dejó la primera.
        ClassSession.objects.select_for_update().get(pk=class_session.pk)
        current = {record.enrollment_id: record for record in class_session.records.all()}
        changed, added, events = [], [], []
        for enrollment, status in marks:
            record = current.get(enrollment.pk)
            if record is None:
                added.append(AttendanceRecord(class_session=class_session, enrollment=enrollment, status=status))
            elif record.status != status:
                events.append(AttendanceEvent(record=record, previous_status=record.status, new_status=status, user=user))
                record.status = status
                changed.append(record)
        AttendanceRecord.objects.bulk_update(changed, ['status'])
        AttendanceRecord.objects.bulk_create(added)
        AttendanceEvent.objects.bulk_create(events)


def student_totals(section):
    """
    Cuántas marcas de cada tipo tiene cada alumno en las clases de la sección, por inscripción:
    {enrollment_id: {'present': n, 'absent': n, 'excused': n}}. Un alumno sin marcas no aparece.
    Para la vista consolidada (E5-04); sirve también para el alumno (E5-06) y los reportes de la
    Épica 10.
    """
    rows = (
        AttendanceRecord.objects.filter(class_session__section=section)
        .values('enrollment_id', 'status')
        .annotate(total=Count('id'))
        # Sin el orden del modelo, que separaría los grupos.
        .order_by()
    )
    totals = {}
    for row in rows:
        totals.setdefault(row['enrollment_id'], dict.fromkeys(AttendanceStatus.values, 0))[row['status']] = row['total']
    return totals


def attendance_percentage(present, absent, excused):
    """
    El porcentaje de asistencia de un alumno, entero: presentes sobre las clases en que tiene marca,
    redondeado al más cercano (,5 hacia arriba). Justificado no es asistencia: cuenta como Ausente.
    Las clases en que no tiene marca, porque se inscribió después, no cuentan. None si no tiene
    ninguna marca.
    """
    marked = present + absent + excused
    if marked == 0:
        return None
    return int((Decimal(100 * present) / marked).quantize(Decimal(1), rounding=ROUND_HALF_UP))
