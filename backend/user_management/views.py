from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from accounts.models import Role, User
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university
from institutions.models import University

from .models import UNIVERSITY_USER_ROLES
from .serializers import UniversityUserSerializer

UNIVERSITY_INACTIVE = 'La universidad está desactivada.'
UNIVERSITY_REQUIRED = 'Indica la universidad.'
UNIVERSITY_NOT_FOUND = 'No existe esa universidad.'


def get_target_university(request):
    """
    Universidad sobre la que opera el usuario: la suya, o la que indica `university`
    en el cuerpo si es el SuperAdmin, que no pertenece a ninguna.

    Devuelve (universidad, None), o (None, respuesta de error) si falta, no existe
    o está desactivada.
    """
    user = request.user
    if user.university_id is not None:
        return user.university, None
    raw_id = request.data.get('university')
    if raw_id in (None, ''):
        return None, Response({'university': [UNIVERSITY_REQUIRED]}, status=status.HTTP_400_BAD_REQUEST)
    try:
        university = University.objects.get(pk=raw_id)
    except (University.DoesNotExist, ValueError, TypeError):
        return None, Response({'university': [UNIVERSITY_NOT_FOUND]}, status=status.HTTP_400_BAD_REQUEST)
    if not university.is_active:
        return None, Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    return university, None


def _university_users(user):
    """Los usuarios registrados en la universidad de quien consulta, con su perfil (E1-25)."""
    return filter_by_university(
        User.objects.filter(profile__isnull=False)
        .select_related('profile')
        .prefetch_related('role_assignments')
        .order_by('profile__full_name', 'email'),
        user,
    )


def _university_inactive_response(user):
    """409 si la universidad del usuario está desactivada: no admite nuevas operaciones."""
    if not user.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    return None


def _get_university_user(request, pk):
    try:
        return _university_users(request.user).get(pk=pk)
    except User.DoesNotExist:
        raise NotFound('El usuario no existe en esta universidad.') from None


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def university_users(request):
    """
    Lista los usuarios de la universidad del Admin, con sus roles y su estado (E1-26),
    o registra uno nuevo (E1-25). El SuperAdmin ve los de todas las universidades y,
    para registrar, indica la universidad en `university`.

    La lista se puede filtrar con `?role=professor` y `?active=true` o `?active=false`.
    """
    if request.method == 'GET':
        users = _university_users(request.user)
        role = request.query_params.get('role')
        if role:
            if role not in UNIVERSITY_USER_ROLES:
                return Response({'role': ['Rol no válido.']}, status=status.HTTP_400_BAD_REQUEST)
            users = users.filter(role_assignments__role=role)
        active = request.query_params.get('active')
        if active:
            if active not in ('true', 'false'):
                return Response({'active': ['Debe ser true o false.']}, status=status.HTTP_400_BAD_REQUEST)
            users = users.filter(is_active=active == 'true')
        return Response(UniversityUserSerializer(users, many=True).data)

    university, error = get_target_university(request)
    if error:
        return error
    serializer = UniversityUserSerializer(data=request.data, context={'university': university})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


# Campos que la edición no acepta (E1-27), con el motivo.
NOT_EDITABLE = {
    'university': 'No se puede cambiar la universidad de una cuenta.',
    'password': 'La contraseña no se cambia desde aquí.',
}


@api_view(['GET', 'PATCH'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def university_user_detail(request, pk):
    """Muestra un usuario de la universidad del Admin o edita sus datos y roles generales (E1-27)."""
    user = _get_university_user(request, pk)
    if request.method == 'GET':
        return Response(UniversityUserSerializer(user).data)

    inactive = _university_inactive_response(user)
    if inactive:
        return inactive
    rejected = {field: [message] for field, message in NOT_EDITABLE.items() if field in request.data}
    if rejected:
        return Response(rejected, status=status.HTTP_400_BAD_REQUEST)
    serializer = UniversityUserSerializer(user, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def deactivate_university_user(request, pk):
    """
    Desactiva la cuenta de un usuario de la universidad: no puede volver a entrar y deja
    de estar disponible para nuevas asignaciones (E1-28). No borra nada: su perfil, sus
    roles y su historia académica se conservan.
    """
    return _set_active(request, pk, False)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def activate_university_user(request, pk):
    """Reactiva la cuenta de un usuario de la universidad desactivado."""
    return _set_active(request, pk, True)


def _set_active(request, pk, is_active):
    user = _get_university_user(request, pk)
    if is_active:
        inactive = _university_inactive_response(user)
        if inactive:
            return inactive
    user.is_active = is_active
    user.save(update_fields=['is_active'])
    return Response(UniversityUserSerializer(user).data)
