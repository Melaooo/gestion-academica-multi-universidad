from django.db.models import ProtectedError, RestrictedError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university
from organization.views import _get_or_404, _target_university
from .serializers import AcademicPeriodSerializer
from .models import AcademicPeriod

UNIVERSITY_INACTIVE = 'La universidad está desactivada.'
PERIOD_NOT_FOUND = 'El período académico no existe.'
PERIOD_INACTIVE = 'El período académico está desactivado.'
PERIOD_HAS_SECTIONS = 'No se puede cambiar el año ni el semestre de un período con secciones.'


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def periods(request):
    """Lista los períodos (E2-02) o crea uno nuevo (E2-01). El SuperAdmin ve y opera sobre todos."""
    if request.method == 'GET':
        visible = filter_by_university(AcademicPeriod.objects.select_related('university'), request.user)
        return Response(AcademicPeriodSerializer(visible, many=True).data)

    # El Admin de Universidad usa la suya; el SuperAdmin indica 'university' en el JSON.
    university = _target_university(request)

    if not university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = AcademicPeriodSerializer(data=request.data, context={'university': university})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def period_detail(request, pk):
    """Muestra un período (E2-02), edita sus fechas (E2-03) o lo elimina si está desactivado (E2-04)."""
    visible = filter_by_university(AcademicPeriod.objects.select_related('university'), request.user)
    period = _get_or_404(visible, PERIOD_NOT_FOUND, pk=pk)

    if request.method == 'GET':
        return Response(AcademicPeriodSerializer(period).data)

    if request.method == 'DELETE':
        if period.is_active:
            return Response(
                {'detail': 'Primero hay que desactivar el período académico.'},
                status=status.HTTP_409_CONFLICT,
            )
        try:
            period.delete()
        except (ProtectedError, RestrictedError):
            return Response(
                {'detail': 'El período académico tiene secciones; no se puede eliminar.'},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    if not period.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Igual que las facultades: un período desactivado no se edita.
    if not period.is_active:
        return Response({'detail': PERIOD_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = AcademicPeriodSerializer(
        period, data=request.data, partial=True, context={'university': period.university}
    )
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    changes_term = data.get('year', period.year) != period.year or data.get('term', period.term) != period.term
    if changes_term and period.sections.exists():
        return Response({'detail': PERIOD_HAS_SECTIONS}, status=status.HTTP_409_CONFLICT)
    serializer.save()
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def deactivate_period(request, pk):
    """Desactiva un período: deja de estar disponible para crear secciones (E2-04)."""
    visible = filter_by_university(AcademicPeriod.objects.select_related('university'), request.user)
    period = _get_or_404(visible, PERIOD_NOT_FOUND, pk=pk)
    period.is_active = False
    period.save(update_fields=['is_active'])
    return Response(AcademicPeriodSerializer(period).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def activate_period(request, pk):
    """Reactiva un período desactivado (E2-04)."""
    visible = filter_by_university(AcademicPeriod.objects.select_related('university'), request.user)
    period = _get_or_404(visible, PERIOD_NOT_FOUND, pk=pk)
    if not period.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    period.is_active = True
    period.save(update_fields=['is_active'])
    return Response(AcademicPeriodSerializer(period).data)
