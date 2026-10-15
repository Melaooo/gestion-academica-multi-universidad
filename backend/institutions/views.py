from django.core.exceptions import ObjectDoesNotExist
from django.db.models import ProtectedError, RestrictedError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from accounts.models import Role, User
from accounts.permissions import HasRole, IsSuperAdmin
from accounts.scoping import filter_by_university

from .models import ACTIVE_NAME_TAKEN, University
from .serializers import UniversityAdminSerializer, UniversitySerializer

# Una universidad desactivada no admite nuevas operaciones (E1-06).
UNIVERSITY_INACTIVE = 'La universidad está desactivada.'

UNIVERSITY_NOT_FOUND = 'La universidad no existe.'
ADMIN_NOT_FOUND = 'El administrador no existe en esta universidad.'


def _get_or_404(queryset, message, **filters):
    """Como get_object_or_404, pero con un mensaje en español en vez del de Django."""
    try:
        return queryset.get(**filters)
    except ObjectDoesNotExist:
        raise NotFound(message) from None


class CanManageUniversity(BasePermission):
    """Ver y editar una universidad: su Admin de Universidad y el SuperAdmin. Eliminarla: solo el SuperAdmin."""

    def has_permission(self, request, view):
        if request.method == 'DELETE':
            return IsSuperAdmin().has_permission(request, view)
        return HasRole(Role.UNIVERSITY_ADMIN)().has_permission(request, view)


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


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([CanManageUniversity])
def university_detail(request, pk):
    """
    Muestra una universidad o edita sus datos y su configuración (E1-05 y E1-09); el
    Admin de Universidad solo ve la suya. Eliminarla (E1-06) exige que ya esté
    desactivada y sin nada asociado.
    """
    # Para el Admin de Universidad, otra universidad responde lo mismo que una que no existe.
    visible = filter_by_university(University.objects.all(), request.user)
    university = _get_or_404(visible, UNIVERSITY_NOT_FOUND, pk=pk)
    if request.method == 'GET':
        return Response(UniversitySerializer(university).data)
    if request.method == 'PATCH':
        return _edit_university(request, university)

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


def _edit_university(request, university):
    # El estado no se edita aquí: is_active es de solo lectura en el serializer.
    if not university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = UniversitySerializer(university, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def deactivate_university(request, pk):
    """Desactiva una universidad: sus usuarios dejan de tener acceso (E1-06)."""
    university = _get_or_404(University.objects.all(), UNIVERSITY_NOT_FOUND, pk=pk)
    university.is_active = False
    university.save(update_fields=['is_active'])
    return Response(UniversitySerializer(university).data)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def activate_university(request, pk):
    """Reactiva una universidad, si no hay otra activa con el mismo nombre."""
    university = _get_or_404(University.objects.all(), UNIVERSITY_NOT_FOUND, pk=pk)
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
    university = _get_or_404(University.objects.all(), UNIVERSITY_NOT_FOUND, pk=pk)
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
    admin = _get_or_404(_admins_of(pk), ADMIN_NOT_FOUND, pk=user_pk)
    admin.is_active = False
    admin.save(update_fields=['is_active'])
    return Response(UniversityAdminSerializer(admin).data)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def activate_university_admin(request, pk, user_pk):
    """Reactiva la cuenta de un Admin de Universidad, si su universidad está activa."""
    admin = _get_or_404(_admins_of(pk), ADMIN_NOT_FOUND, pk=user_pk)
    if not admin.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    admin.is_active = True
    admin.save(update_fields=['is_active'])
    return Response(UniversityAdminSerializer(admin).data)


@api_view(['DELETE'])
@permission_classes([IsSuperAdmin])
def university_admin_detail(request, pk, user_pk):
    """Elimina la cuenta de un Admin de Universidad ya desactivado, y libera su correo."""
    admin = _get_or_404(_admins_of(pk), ADMIN_NOT_FOUND, pk=user_pk)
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
