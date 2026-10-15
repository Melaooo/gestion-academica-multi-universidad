from django.db.models import ProtectedError, RestrictedError
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from accounts.permissions import IsSuperAdmin

from .models import ACTIVE_NAME_TAKEN, University
from .serializers import UniversitySerializer


@api_view(['GET', 'POST'])
@permission_classes([IsSuperAdmin])
def universities(request):
    """Lista las universidades con su estado (E1-04) o registra una nueva (E1-03)."""
    if request.method == 'GET':
        return Response(UniversitySerializer(University.objects.all(), many=True).data)

    serializer = UniversitySerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['DELETE'])
@permission_classes([IsSuperAdmin])
def university_detail(request, pk):
    """Elimina una universidad, solo si no tiene nada asociado (E1-06)."""
    university = get_object_or_404(University, pk=pk)
    try:
        university.delete()
    except (ProtectedError, RestrictedError):
        return Response(
            {'detail': 'La universidad tiene datos asociados; solo se puede desactivar.'},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def deactivate_university(request, pk):
    """Desactiva una universidad: sus usuarios dejan de tener acceso (E1-06)."""
    university = get_object_or_404(University, pk=pk)
    university.is_active = False
    university.save(update_fields=['is_active'])
    return Response(UniversitySerializer(university).data)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def activate_university(request, pk):
    """Reactiva una universidad, si no hay otra activa con el mismo nombre."""
    university = get_object_or_404(University, pk=pk)
    name_taken = (
        University.objects.filter(is_active=True, name__iexact=university.name)
        .exclude(pk=university.pk)
        .exists()
    )
    if name_taken:
        return Response({'detail': ACTIVE_NAME_TAKEN}, status=status.HTTP_409_CONFLICT)
    university.is_active = True
    university.save(update_fields=['is_active'])
    return Response(UniversitySerializer(university).data)
