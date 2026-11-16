from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from academics.serializers import user_data
from academics.views import SECTION_INACTIVE
from accounts.models import Role
from accounts.permissions import HasRole
from grades.models import MAX_GRADE, MIN_GRADE, Grade
from grades.views import _own_section, _section_data
from organization.permissions import IsFacultyAdmin
from organization.views import _get_or_404

from .models import ExceptionRequest, ExceptionStatus
from .serializers import ExceptionRequestSerializer, exception_request_data
from .services import ExceptionConflict, approve_request, reject_request, request_exception

RECORD_OPEN = 'El acta de la sección está abierta: sus notas todavía se cambian sin pedir una excepción.'
REQUEST_NOT_FOUND = 'La solicitud no existe.'


def _pending_data(exception_request):
    """La solicitud pendiente de una nota como la muestra la hoja de la sección, o None si no tiene."""
    if exception_request is None:
        return None
    return {'id': exception_request.pk, 'proposed_value': str(exception_request.proposed_value)}


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def section_grades(request, pk):
    """
    Las notas oficiales de una sección del profesor, para elegir la que necesita una excepción
    (E7-06): de qué evaluación y alumno son y, si ya tienen una solicitud pendiente, la nota que
    propone. `section.record_closed` dice si el acta está cerrada, que es cuando se pide la excepción.
    No cuentan los alumnos que ya no están inscritos. Una sección que el profesor no tiene asignada
    responde 404.
    """
    section = _own_section(request, pk)
    grades = (
        Grade.objects.filter(evaluation__section=section, enrollment__is_active=True, status=Grade.Status.OFFICIAL)
        .select_related('evaluation', 'enrollment__student__profile')
        .order_by('evaluation__created_at', 'evaluation_id', 'enrollment__student__email')
    )
    pending = {
        exception_request.grade_id: exception_request
        for exception_request in ExceptionRequest.objects.filter(
            grade__evaluation__section=section, status=ExceptionStatus.PENDING
        )
    }
    return Response(
        {
            'section': _section_data(section),
            'scale': {'min': str(MIN_GRADE), 'max': str(MAX_GRADE)},
            'grades': [
                {
                    'id': grade.pk,
                    'value': str(grade.value),
                    'evaluation': {'id': grade.evaluation_id, 'name': grade.evaluation.name},
                    'enrollment': grade.enrollment_id,
                    'student': user_data(grade.enrollment.student),
                    'pending_request': _pending_data(pending.get(grade.pk)),
                }
                for grade in grades
            ],
        }
    )


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def section_requests(request, pk):
    """
    Consulta las solicitudes de excepción de una sección del profesor (E7-07) o pide una para cambiar
    una nota oficial (E7-06). Una sección que el profesor no tiene asignada responde 404.

    GET las lista de la más reciente a la más antigua, con su estado y, si fue rechazada, el motivo.
    Una sección desactivada se sigue consultando, y no cuentan los alumnos que ya no están inscritos.
    Las solicitudes son de la sección: al traspasarla (E2-22), el profesor nuevo las ve y el anterior
    deja de verlas.

    POST pide la excepción con el acta cerrada, con la nota propuesta y una justificación. La
    solicitud queda pendiente para el Admin de Facultad y la nota oficial no cambia. Una sección
    desactivada, un acta abierta, una nota que no es oficial o una que ya tiene una solicitud
    pendiente responden 409.
    """
    section = _own_section(request, pk)

    if request.method == 'GET':
        exception_requests = ExceptionRequest.objects.filter(
            grade__evaluation__section=section, grade__enrollment__is_active=True
        ).select_related(
            'grade__evaluation', 'grade__enrollment__student__profile', 'requested_by__profile', 'reviewed_by__profile'
        )
        return Response([exception_request_data(exception_request) for exception_request in exception_requests])

    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Con el acta abierta, la nota se cambia por el flujo normal (E6-06): no hay nada que exceptuar.
    if not section.academic_period.grades_closed:
        return Response({'detail': RECORD_OPEN}, status=status.HTTP_409_CONFLICT)

    serializer = ExceptionRequestSerializer(data=request.data, context={'section': section})
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    try:
        exception_request = request_exception(data['grade'], data['proposed_value'], data['justification'], request.user)
    except ExceptionConflict as error:
        return Response({'detail': str(error)}, status=status.HTTP_409_CONFLICT)
    except DjangoValidationError as error:
        raise ValidationError(error.message_dict) from error
    return Response(exception_request_data(exception_request), status=status.HTTP_201_CREATED)


def _faculty_request_data(exception_request):
    """
    Una solicitud como la revisa el Admin de Facultad: además, de qué sección es y si el alumno
    sigue inscrito en ella.
    """
    return {
        **exception_request_data(exception_request),
        'section': _section_data(exception_request.grade.evaluation.section),
        'enrollment_active': exception_request.grade.enrollment.is_active,
    }


def _faculty_requests(user):
    """
    Las solicitudes de las secciones de la facultad del Admin de Facultad, pendientes o resueltas.
    También las de alumnos que ya no están inscritos: siguen en la lista para que se puedan
    resolver (E7-08).
    """
    faculty_id = user.role_assignments.get(role=Role.FACULTY_ADMIN).faculty_id
    return ExceptionRequest.objects.filter(
        grade__evaluation__section__course__program__faculty=faculty_id,
    ).select_related(
        'grade__evaluation__section__course',
        'grade__evaluation__section__academic_period',
        'grade__enrollment__student__profile',
        'requested_by__profile',
    )


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def faculty_requests(request):
    """
    Las solicitudes de excepción pendientes de las secciones de la facultad del Admin de Facultad
    (E7-08), de la más antigua a la más nueva, para revisarlas: de qué sección, alumno y evaluación
    son, la nota actual y la propuesta, qué profesor la pidió y su justificación.

    Las resueltas y las de otras facultades no aparecen. La de un alumno que ya no está inscrito
    sigue en la lista, con `enrollment_active` en false, para que se pueda resolver: oculta,
    quedaría pendiente sin que nadie la viera. La de una sección desactivada también sigue, con
    `section.is_active` en false, y no se resuelve mientras la sección lo esté. Solo entra el
    Admin de Facultad con su facultad activa (IsFacultyAdmin); el SuperAdmin no tiene facultad
    propia.
    """
    pending = _faculty_requests(request.user).filter(status=ExceptionStatus.PENDING).order_by('requested_at', 'id')
    return Response([_faculty_request_data(exception_request) for exception_request in pending])


def _resolve(request, pk, resolve):
    """
    Resuelve una solicitud de la facultad del Admin de Facultad con `resolve(solicitud)`, que la
    aprueba o la rechaza, y la devuelve ya resuelta. Una solicitud de otra facultad responde 404; la
    de un alumno que ya no está inscrito se resuelve igual, porque sigue en la lista (E7-08). Una
    sección desactivada o una solicitud que ya fue resuelta responden 409.
    """
    exception_request = _get_or_404(_faculty_requests(request.user), REQUEST_NOT_FOUND, pk=pk)
    if not exception_request.grade.evaluation.section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    try:
        resolve(exception_request)
    except ExceptionConflict as error:
        return Response({'detail': str(error)}, status=status.HTTP_409_CONFLICT)
    except DjangoValidationError as error:
        raise ValidationError(error.message_dict) from error
    return Response(_faculty_request_data(exception_request))


@api_view(['POST'])
@permission_classes([IsFacultyAdmin])
def approve_faculty_request(request, pk):
    """
    Aprueba una solicitud pendiente de la facultad del Admin de Facultad (E7-09): la nota oficial
    toma el valor propuesto y la solicitud queda aprobada, con quién la resolvió y cuándo. No lleva
    body. Devuelve la solicitud.

    Una solicitud de otra facultad responde 404; la de un alumno que ya no está inscrito se aprueba
    igual, porque sigue en la lista (E7-08). Una sección desactivada o una solicitud que ya fue
    resuelta responden 409, y la nota no cambia.
    """
    return _resolve(request, pk, lambda exception_request: approve_request(exception_request, request.user))


@api_view(['POST'])
@permission_classes([IsFacultyAdmin])
def reject_faculty_request(request, pk):
    """
    Rechaza una solicitud pendiente de la facultad del Admin de Facultad (E7-10), con un motivo que
    el profesor ve en su sección. Body: {"reason": "..."}. La nota oficial no cambia y la solicitud
    queda rechazada, con quién la resolvió y cuándo. Devuelve la solicitud.

    Una solicitud de otra facultad responde 404; la de un alumno que ya no está inscrito se rechaza
    igual, porque sigue en la lista (E7-08). Una sección desactivada o una solicitud que ya fue
    resuelta responden 409, y un motivo vacío o que no es texto, 400 en `reason`.
    """
    reason = request.data.get('reason')
    reason = reason if isinstance(reason, str) else None
    return _resolve(request, pk, lambda exception_request: reject_request(exception_request, request.user, reason))
