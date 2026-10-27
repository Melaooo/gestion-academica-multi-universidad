from django.db import IntegrityError
from django.db.models import Count, Q
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from academics.views import SECTION_NOT_FOUND, _taught_sections
from accounts.models import Role
from accounts.permissions import HasRole
from organization.views import _get_or_404

from .models import DATE_TAKEN, AttendanceStatus, ClassSession
from .serializers import ClassRecordSerializer, SectionSerializer, class_data, student_data
from .services import record_blocker, record_class

CLASS_NOT_FOUND = 'La clase no existe.'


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
@permission_classes([HasRole(Role.PROFESSOR)])
def section_classes(request, pk):
    """
    Las clases registradas en una sección del profesor, de la más reciente a la más antigua (E5-02),
    con la sección, si recibe clases nuevas (`can_record`) y, si no, por qué (`record_blocker`), y los
    alumnos inscritos, que son los que se marcan. Cada clase trae cuántos de los inscritos hoy
    quedaron presentes, ausentes y justificados, y cuántos no tienen marca (`missing`) porque se
    inscribieron después.

    POST registra una clase con la marca de cada alumno (E5-01) y responde su detalle con 201. Lo
    desactivado, o un período que todavía no empieza, responde 409 antes de revisar los datos
    (services.record_blocker).

    Solo es del profesor responsable de la sección: otra sección, una de otra universidad o el
    SuperAdmin, que no tiene secciones propias, reciben 404. Al traspasar la sección (E2-22), el
    profesor nuevo ve las clases y el anterior deja de verlas.
    """
    section = _get_or_404(_with_program(_taught_sections(request.user)), SECTION_NOT_FOUND, pk=pk)
    if request.method == 'POST':
        return _record(request, section)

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
    return Response(
        {
            'section': SectionSerializer(section).data,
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
                        'missing': len(students)
                        - class_session.present
                        - class_session.absent
                        - class_session.excused,
                    },
                }
                for class_session in classes
            ],
        }
    )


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


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def class_detail(request, pk):
    """
    Una clase de una sección del profesor con la marca de cada alumno inscrito hoy (E5-02). Quien
    se inscribió después de la clase aparece con `status` en null. Una clase de otra sección, o de
    otra universidad, responde 404.
    """
    classes = ClassSession.objects.filter(section__in=_taught_sections(request.user)).select_related(
        'section__course', 'section__academic_period', 'recorded_by__profile'
    )
    return Response(_class_detail(_get_or_404(classes, CLASS_NOT_FOUND, pk=pk)))


def _class_detail(class_session):
    section = class_session.section
    marks = dict(class_session.records.values_list('enrollment_id', 'status'))
    return {
        'section': SectionSerializer(section).data,
        'class_session': class_data(class_session),
        'students': [{**student_data(enrollment), 'status': marks.get(enrollment.pk)} for enrollment in _enrolled(section)],
    }
