from django.core.exceptions import ObjectDoesNotExist
from django.db.models import ProtectedError, RestrictedError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university
from institutions.models import University

from .models import ACTIVE_NAME_TAKEN, Faculty
from .permissions import IsFacultyAdmin
from .serializers import FacultyAdminSerializer, FacultySerializer

FACULTY_NOT_FOUND = 'La facultad no existe.'
UNIVERSITY_NOT_FOUND = 'La universidad no existe.'
# Una universidad desactivada no admite nuevas operaciones (E1-06), tampoco sobre sus facultades.
UNIVERSITY_INACTIVE = 'La universidad está desactivada.'
# Una facultad desactivada no admite nuevas operaciones (E1-15).
FACULTY_INACTIVE = 'La facultad está desactivada.'


def _get_or_404(queryset, message, **filters):
    """Como get_object_or_404, pero con un mensaje en español en vez del de Django."""
    try:
        return queryset.get(**filters)
    except ObjectDoesNotExist:
        raise NotFound(message) from None


def _target_university(request):
    # El SuperAdmin no tiene universidad propia: indica en cuál crear la facultad.
    # Al Admin de Universidad se le ignora este campo si lo envía: siempre es la suya.
    if not request.user.has_role(Role.SUPERADMIN):
        return request.user.university
    university_id = request.data.get('university')
    if not university_id:
        raise ValidationError({'university': ['Este campo es obligatorio para el SuperAdmin.']})
    try:
        university_id = int(university_id)
    except (TypeError, ValueError):
        raise ValidationError({'university': ['Debe ser un número entero.']})
    return _get_or_404(University.objects.all(), UNIVERSITY_NOT_FOUND, pk=university_id)


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def faculties(request):
    """Lista las facultades (E1-13) o crea una nueva (E1-12). El SuperAdmin ve y opera sobre todas."""
    if request.method == 'GET':
        visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
        return Response(FacultySerializer(visible, many=True).data)

    university = _target_university(request)
    if not university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = FacultySerializer(data=request.data, context={'university': university})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def faculty_detail(request, pk):
    """Muestra una facultad (E1-13), edita su nombre (E1-14) o la elimina si está desactivada (E1-15)."""
    visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
    faculty = _get_or_404(visible, FACULTY_NOT_FOUND, pk=pk)

    if request.method == 'GET':
        return Response(FacultySerializer(faculty).data)
    if request.method == 'PATCH':
        return _edit_faculty(request, faculty)

    if faculty.is_active:
        return Response(
            {'detail': 'Primero hay que desactivar la facultad.'},
            status=status.HTTP_409_CONFLICT,
        )
    try:
        faculty.delete()
    except (ProtectedError, RestrictedError):
        return Response(
            {'detail': 'La facultad tiene datos asociados; no se puede eliminar.'},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(status=status.HTTP_204_NO_CONTENT)


def _edit_faculty(request, faculty):
    if not faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Igual que con las universidades: una facultad desactivada no se edita.
    if not faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = FacultySerializer(
        faculty, data=request.data, partial=True, context={'university': faculty.university}
    )
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def deactivate_faculty(request, pk):
    """Desactiva una facultad: deja de estar disponible para nuevas operaciones (E1-15)."""
    visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
    faculty = _get_or_404(visible, FACULTY_NOT_FOUND, pk=pk)
    faculty.is_active = False
    faculty.save(update_fields=['is_active'])
    return Response(FacultySerializer(faculty).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def activate_faculty(request, pk):
    """Reactiva una facultad, si no hay otra activa con el mismo nombre en su universidad."""
    visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
    faculty = _get_or_404(visible, FACULTY_NOT_FOUND, pk=pk)
    if not faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    name_taken = (
        Faculty.objects.filter(university=faculty.university, is_active=True, name__iexact=faculty.name)
        .exclude(pk=faculty.pk)
        .exists()
    )
    if name_taken:
        return Response({'detail': ACTIVE_NAME_TAKEN}, status=status.HTTP_409_CONFLICT)
    faculty.is_active = True
    faculty.save(update_fields=['is_active'])
    return Response(FacultySerializer(faculty).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def faculty_admins(request, pk):
    """
    Registra un Admin de Facultad para una facultad de la universidad del Admin (E1-20).
    El SuperAdmin puede hacerlo para una facultad de cualquier universidad.

    Una facultad fuera del alcance de quien pide responde lo mismo que una que no
    existe, y una facultad desactivada no admite nuevas cuentas.
    """
    visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
    faculty = _get_or_404(visible, FACULTY_NOT_FOUND, pk=pk)
    if not faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = FacultyAdminSerializer(data=request.data, context={'faculty': faculty})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def my_faculty(request):
    """
    Muestra la facultad del Admin de Facultad (E1-20): la única a la que tiene acceso.

    Las demás facultades de su universidad, y su administración, son del Admin de Universidad.
    """
    assignment = request.user.role_assignments.select_related('faculty__university').get(role=Role.FACULTY_ADMIN)
    return Response(FacultySerializer(assignment.faculty).data)
