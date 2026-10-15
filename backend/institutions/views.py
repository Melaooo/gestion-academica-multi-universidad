from django.db.models import ProtectedError, RestrictedError
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from accounts.models import Role, User
from accounts.permissions import IsSuperAdmin

from .models import ACTIVE_NAME_TAKEN, University
from .serializers import UniversityAdminSerializer, UniversitySerializer

# Una universidad desactivada no admite nuevas operaciones (E1-06).
UNIVERSITY_INACTIVE = 'La universidad está desactivada.'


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


@api_view(['GET', 'DELETE'])
@permission_classes([IsSuperAdmin])
def university_detail(request, pk):
    """Muestra una universidad, o la elimina si ya está desactivada y no tiene nada asociado (E1-06)."""
    university = get_object_or_404(University, pk=pk)
    if request.method == 'GET':
        return Response(UniversitySerializer(university).data)

    if university.is_active:
        return Response(
            {'detail': 'Primero hay que desactivar la universidad.'},
            status=status.HTTP_409_CONFLICT,
        )
    try:
        university.delete()
    except (ProtectedError, RestrictedError):
        return Response(
            {'detail': 'La universidad tiene datos asociados; no se puede eliminar.'},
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


def _admins_of(university):
    return User.objects.filter(university=university, role_assignments__role=Role.UNIVERSITY_ADMIN)


@api_view(['GET', 'POST'])
@permission_classes([IsSuperAdmin])
def university_admins(request, pk):
    """Lista los Admins de Universidad con su estado (E1-08) o registra uno nuevo (E1-07)."""
    university = get_object_or_404(University, pk=pk)
    if request.method == 'GET':
        admins = _admins_of(university).order_by('email')
        return Response(UniversityAdminSerializer(admins, many=True).data)

    if not university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = UniversityAdminSerializer(data=request.data, context={'university': university})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def deactivate_university_admin(request, pk, user_pk):
    """Desactiva la cuenta de un Admin de Universidad: no puede volver a entrar (E1-08)."""
    admin = get_object_or_404(_admins_of(pk), pk=user_pk)
    admin.is_active = False
    admin.save(update_fields=['is_active'])
    return Response(UniversityAdminSerializer(admin).data)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def activate_university_admin(request, pk, user_pk):
    """Reactiva la cuenta de un Admin de Universidad, si su universidad está activa."""
    admin = get_object_or_404(_admins_of(pk), pk=user_pk)
    if not admin.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    admin.is_active = True
    admin.save(update_fields=['is_active'])
    return Response(UniversityAdminSerializer(admin).data)


@api_view(['DELETE'])
@permission_classes([IsSuperAdmin])
def university_admin_detail(request, pk, user_pk):
    """Elimina la cuenta de un Admin de Universidad ya desactivado, y libera su correo."""
    admin = get_object_or_404(_admins_of(pk), pk=user_pk)
    if admin.is_active:
        return Response({'detail': 'Primero hay que desactivar la cuenta.'}, status=status.HTTP_409_CONFLICT)
    # Eliminar al admin no debe borrar, por ejemplo, al profesor que es la misma cuenta.
    if admin.role_assignments.exclude(role=Role.UNIVERSITY_ADMIN).exists():
        return Response(
            {'detail': 'La cuenta tiene otros roles; no se puede eliminar.'},
            status=status.HTTP_409_CONFLICT,
        )
    try:
        admin.delete()
    except (ProtectedError, RestrictedError):
        return Response(
            {'detail': 'La cuenta tiene datos asociados; no se puede eliminar.'},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(status=status.HTTP_204_NO_CONTENT)
