from django.db import IntegrityError, transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from academics.views import SECTION_INACTIVE, SECTION_NOT_FOUND, _taught_sections
from accounts.models import Role
from accounts.permissions import HasRole
from organization.views import _get_or_404

from .models import EVALUATION_NAME_TAKEN
from .serializers import EvaluationSerializer, WeightsSerializer, evaluation_data
from .services import weights_summary

EVALUATION_NOT_FOUND = 'La evaluación no existe.'


def _own_section(request, pk):
    """La sección que el profesor tiene asignada con ese id; si es de otro profesor o no existe, 404."""
    sections = _taught_sections(request.user).select_related('course', 'academic_period')
    return _get_or_404(sections, SECTION_NOT_FOUND, pk=pk)


def _structure(section):
    """La estructura de calificaciones de la sección: sus datos, sus evaluaciones y sus ponderaciones."""
    evaluations = list(section.evaluations.all())
    return {
        'section': {
            'id': section.pk,
            'number': section.number,
            'is_active': section.is_active,
            'course': {'code': section.course.code, 'name': section.course.name},
            'period': {'code': section.academic_period.code},
        },
        'evaluations': [evaluation_data(evaluation) for evaluation in evaluations],
        'weights': weights_summary(evaluations),
    }


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def evaluations(request, pk):
    """
    Consulta las evaluaciones de una sección del profesor (E6-02) o crea una (E6-01). Una sección
    que el profesor no tiene asignada responde igual que una que no existe. En una sección
    desactivada no se crean evaluaciones.
    """
    section = _own_section(request, pk)

    if request.method == 'GET':
        return Response(_structure(section))

    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = EvaluationSerializer(data=request.data, context={'section': section})
    serializer.is_valid(raise_exception=True)
    try:
        # La UniqueConstraint decide si dos peticiones crean el mismo nombre al mismo tiempo.
        with transaction.atomic():
            evaluation = serializer.save(section=section)
    except IntegrityError:
        raise ValidationError({'name': [EVALUATION_NAME_TAKEN]}) from None
    return Response(evaluation_data(evaluation), status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([HasRole(Role.PROFESSOR)])
def evaluation_detail(request, pk, evaluation_pk):
    """
    Edita (E6-03) o elimina (E6-04) una evaluación de una sección del profesor. Una evaluación de
    otra sección responde 404. Como el promedio se calcula al consultar, editar o borrar una
    evaluación actualiza los promedios sin más pasos.
    """
    section = _own_section(request, pk)
    evaluation = _get_or_404(section.evaluations.all(), EVALUATION_NOT_FOUND, pk=evaluation_pk)
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)

    if request.method == 'DELETE':
        evaluation.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    serializer = EvaluationSerializer(evaluation, data=request.data, partial=True, context={'section': section})
    serializer.is_valid(raise_exception=True)
    try:
        with transaction.atomic():
            evaluation = serializer.save()
    except IntegrityError:
        raise ValidationError({'name': [EVALUATION_NAME_TAKEN]}) from None
    return Response(evaluation_data(evaluation))


@api_view(['PUT'])
@permission_classes([HasRole(Role.PROFESSOR)])
def weights(request, pk):
    """
    Define las ponderaciones de todas las evaluaciones de la sección a la vez (E6-05). Deben
    sumar 100 %: si no, no se guarda ninguna y la anterior se conserva.
    """
    section = _own_section(request, pk)
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)

    with transaction.atomic():
        # Se valida contra las evaluaciones ya bloqueadas, así una creada mientras tanto (por
        # ejemplo, desde otra pestaña) no queda fuera de la validación ni produce un error.
        evaluations = list(section.evaluations.select_for_update())
        serializer = WeightsSerializer(data=request.data, context={'evaluations': evaluations})
        serializer.is_valid(raise_exception=True)
        new_weights = {item['evaluation']: item['weight'] for item in serializer.validated_data['weights']}
        for evaluation in evaluations:
            evaluation.weight = new_weights[evaluation.pk]
            evaluation.save(update_fields=['weight'])
    return Response(_structure(section))
