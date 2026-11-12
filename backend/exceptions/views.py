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

from .models import ExceptionRequest, ExceptionStatus
from .serializers import ExceptionRequestSerializer, exception_request_data
from .services import ExceptionConflict, request_exception

RECORD_OPEN = 'El acta de la sección está abierta: sus notas todavía se cambian sin pedir una excepción.'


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
