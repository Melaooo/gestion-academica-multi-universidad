from django.db import IntegrityError
from django.db.models import Count, Max, Q
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.response import Response

from academics.models import Enrollment, Section
from academics.views import SECTION_NOT_FOUND, _taught_sections
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university
from organization.views import _get_or_404

from .models import DATE_TAKEN, AttendanceStatus, ClassSession
from .serializers import ClassRecordSerializer, CorrectionSerializer, SectionSerializer, class_data, student_data
from .services import attendance_percentage, correct_class, record_blocker, record_class, student_totals

CLASS_NOT_FOUND = 'La clase no existe.'


class ReadOrRecord(BasePermission):
    """
    El permiso de section_classes, revisado por método: consultar (GET) es del profesor y del alumno
    (E5-05), y registrar una clase (POST), solo del profesor. Así un método de escritura nuevo no
    queda abierto al alumno.
    """

    def has_permission(self, request, view):
        roles = (Role.PROFESSOR, Role.STUDENT) if request.method in SAFE_METHODS else (Role.PROFESSOR,)
        return HasRole(*roles)().has_permission(request, view)


def _staff_sections(user):
    """
    Las secciones cuya asistencia registra, corrige y consulta quien pide como profesor: las que
    tiene asignadas, mientras la cuenta conserve el rol Profesor, como en el material. Una cuenta
    que pasó de Profesor a Alumno y sigue asignada ya no entra a ellas como profesor.
    """
    sections = _taught_sections(user)
    return sections if user.has_role(Role.PROFESSOR) else sections.none()


def _student_sections(user):
    """
    Las secciones cuya asistencia propia ve el alumno (E5-05 y E5-06): aquellas donde tiene una
    inscripción activa, también de períodos anteriores y desactivadas, como el material. Al
    desinscribirse deja de verla, y la inscripción cuenta solo mientras la cuenta conserve el rol
    Alumno.
    """
    enrolled = Enrollment.objects.filter(student=user, is_active=True)
    if not user.has_role(Role.STUDENT):
        enrolled = enrolled.none()
    return filter_by_university(Section.objects.filter(pk__in=enrolled.values('section')), user)


def _with_program(sections):
    # Para record_blocker: el curso, su carrera, su facultad, su universidad y el período.
    return sections.select_related('course__program__faculty__university', 'academic_period')


def _enrolled(section):
    """
    Los alumnos inscritos hoy en la sección, como en el libro de notas: quien se desinscribió no
    aparece, aunque sus marcas se conservan.
    """
    return section.enrollments.filter(is_active=True).select_related('student__profile')


def _status_count(status):
    # Las marcas de una clase con esa marca, contando solo a los alumnos inscritos hoy.
    return Count('records', filter=Q(records__status=status, records__enrollment__is_active=True))


@api_view(['GET', 'POST'])
@permission_classes([ReadOrRecord])
def section_classes(request, pk):
    """
    La asistencia de una sección. `viewer` dice cómo entra quien pide, como en el material: `staff`
    si es el profesor responsable (_staff_view) o `student` si es un alumno inscrito, que ve solo lo
    suyo (_student_view). Una cuenta con los dos roles entra a cada sección según lo que es en ella.

    POST registra una clase con la marca de cada alumno (E5-01) y responde su detalle con 201. Es
    solo del profesor: el alumno recibe 403 (ReadOrRecord). Lo desactivado, o un período que todavía
    no empieza, responde 409 antes de revisar los datos (services.record_blocker).

    Otra sección, una de otra universidad o el SuperAdmin, que no tiene secciones propias, reciben
    404. Al traspasar la sección (E2-22), el profesor nuevo ve las clases y el anterior deja de verlas.
    """
    staff = _staff_sections(request.user)
    if request.method == 'POST' or staff.filter(pk=pk).exists():
        section = _get_or_404(_with_program(staff), SECTION_NOT_FOUND, pk=pk)
        if request.method == 'POST':
            return _record(request, section)
        return Response(_staff_view(section))
    section = _get_or_404(
        _student_sections(request.user).select_related('course', 'academic_period'), SECTION_NOT_FOUND, pk=pk
    )
    return Response(_student_view(section, request.user))


def _staff_view(section):
    """
    Lo que ve el profesor (E5-02): las clases registradas, de la más reciente a la más antigua, con
    la sección, si recibe clases nuevas (`can_record`) y, si no, por qué (`record_blocker`), y los
    alumnos inscritos, que son los que se marcan. Cada clase trae cuántos de los inscritos hoy
    quedaron presentes, ausentes y justificados, y cuántos no tienen marca (`missing`) porque se
    inscribieron después.
    """
    blocker = record_blocker(section)
    students = [student_data(enrollment) for enrollment in _enrolled(section)]
    # Con los totales, la consulta agrupa y deja de usar el orden del modelo: va explícito.
    classes = (
        section.class_sessions.select_related('recorded_by__profile')
        .annotate(
            present=_status_count(AttendanceStatus.PRESENT),
            absent=_status_count(AttendanceStatus.ABSENT),
            excused=_status_count(AttendanceStatus.EXCUSED),
        )
        .order_by('-date', '-id')
    )
    return {
        'section': SectionSerializer(section).data,
        'viewer': 'staff',
        'can_record': blocker is None,
        'record_blocker': blocker,
        'students': students,
        'classes': [
            {
                **class_data(class_session),
                'counts': {
                    'present': class_session.present,
                    'absent': class_session.absent,
                    'excused': class_session.excused,
                    'missing': len(students) - class_session.present - class_session.absent - class_session.excused,
                },
            }
            for class_session in classes
        ],
    }


def _student_view(section, user):
    """
    Lo que ve el alumno de su asistencia en la sección (E5-05 y E5-06): cada clase registrada, de la
    más reciente a la más antigua, con su marca y, si el profesor la corrigió (E5-03), cuándo fue la
    última corrección (`corrected_at`). En las clases anteriores a su inscripción `status` es null.
    Además, sus totales y su porcentaje, con el mismo cálculo del resumen del profesor
    (services.attendance_percentage). Nada de los demás alumnos ni de quién registró o corrigió.
    """
    enrollment = section.enrollments.get(student=user, is_active=True)
    records = {
        record.class_session_id: record
        for record in enrollment.attendance_records.annotate(corrected_at=Max('events__created_at'))
    }
    counts = dict.fromkeys(AttendanceStatus.values, 0)
    classes = []
    for class_session in section.class_sessions.order_by('-date', '-id'):
        record = records.get(class_session.pk)
        if record is not None:
            counts[record.status] += 1
        classes.append(
            {
                'id': class_session.pk,
                'date': class_session.date,
                'status': record.status if record else None,
                'corrected_at': record.corrected_at if record else None,
            }
        )
    return {
        'section': SectionSerializer(section).data,
        'viewer': 'student',
        'classes': classes,
        'counts': {**counts, 'missing': len(classes) - sum(counts.values())},
        'percentage': attendance_percentage(**counts),
    }


def _record(request, section):
    """Registra una clase en la sección (POST de section_classes, E5-01)."""
    blocker = record_blocker(section)
    if blocker is not None:
        return Response({'detail': blocker}, status=status.HTTP_409_CONFLICT)
    serializer = ClassRecordSerializer(data=request.data, context={'section': section})
    serializer.is_valid(raise_exception=True)
    try:
        class_session = record_class(
            section, serializer.validated_data['date'], serializer.validated_data['records'], request.user
        )
    except IntegrityError:
        # Otra solicitud registró la misma fecha después de la validación.
        raise ValidationError({'date': [DATE_TAKEN]}) from None
    return Response(_class_detail(class_session), status=status.HTTP_201_CREATED)


@api_view(['GET', 'PUT'])
@permission_classes([HasRole(Role.PROFESSOR)])
def class_detail(request, pk):
    """
    Una clase de una sección del profesor con la marca de cada alumno inscrito hoy (E5-02). Quien
    se inscribió después de la clase aparece con `status` en null. Dice además si la sección admite
    corregirla (`can_record`) y, si no, por qué (`record_blocker`), como la lista de clases.

    PUT corrige marcas de la clase (E5-03) y responde el detalle actualizado. Solo vienen las que
    cambian; las demás quedan como estaban. Como al registrar, lo desactivado responde 409 antes de
    revisar los datos (services.record_blocker).

    Una clase de otra sección, o de otra universidad, responde 404.
    """
    classes = ClassSession.objects.filter(section__in=_taught_sections(request.user)).select_related(
        'section__course__program__faculty__university', 'section__academic_period', 'recorded_by__profile'
    )
    class_session = _get_or_404(classes, CLASS_NOT_FOUND, pk=pk)
    if request.method == 'PUT':
        blocker = record_blocker(class_session.section)
        if blocker is not None:
            return Response({'detail': blocker}, status=status.HTTP_409_CONFLICT)
        serializer = CorrectionSerializer(data=request.data, context={'section': class_session.section})
        serializer.is_valid(raise_exception=True)
        correct_class(class_session, serializer.validated_data['records'], request.user)
    return Response(_class_detail(class_session))


def _class_detail(class_session):
    # Necesita la sección como la deja _with_program, para record_blocker.
    section = class_session.section
    blocker = record_blocker(section)
    marks = dict(class_session.records.values_list('enrollment_id', 'status'))
    return {
        'section': SectionSerializer(section).data,
        'can_record': blocker is None,
        'record_blocker': blocker,
        'class_session': class_data(class_session),
        'students': [{**student_data(enrollment), 'status': marks.get(enrollment.pk)} for enrollment in _enrolled(section)],
    }


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def section_summary(request, pk):
    """
    Asistencia consolidada de una sección del profesor (E5-04): por cada alumno inscrito hoy, en
    cuántas clases quedó presente, ausente y justificado, en cuántas no tiene marca (`missing`,
    porque se inscribió después) y su porcentaje de asistencia (services.attendance_percentage),
    con el total de clases registradas. Se calcula al consultar, así que refleja lo registrado y
    lo corregido.

    Como la lista de clases, se consulta también en una sección desactivada o de un período
    anterior. Otra sección, una de otra universidad o el SuperAdmin reciben 404.
    """
    section = _get_or_404(
        _taught_sections(request.user).select_related('course', 'academic_period'), SECTION_NOT_FOUND, pk=pk
    )
    class_count = section.class_sessions.count()
    totals = student_totals(section)
    students = []
    for enrollment in _enrolled(section):
        counts = totals.get(enrollment.pk, dict.fromkeys(AttendanceStatus.values, 0))
        students.append(
            {
                **student_data(enrollment),
                'counts': {**counts, 'missing': class_count - sum(counts.values())},
                'percentage': attendance_percentage(**counts),
            }
        )
    return Response({'section': SectionSerializer(section).data, 'classes': class_count, 'students': students})
