import math
import time

from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.middleware.csrf import get_token
from rest_framework import status
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import NotFound, Throttled
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import Role, User
from .permissions import IsNotSuperAdmin, IsSuperAdmin
from .serializers import ChangePasswordSerializer, DirectorioSerializer, LoginSerializer
from .services import update_password

# Límite de intentos fallidos de inicio de sesión (Entrega 3, sección 4.2).
MAX_FAILED_LOGINS = 5
FAILED_LOGINS_WINDOW = 10 * 60  # segundos

LOGIN_ERROR = 'Correo o contraseña incorrectos.'

DIRECTORIO_NOT_FOUND = 'La cuenta de Directorio no existe.'

# Campos que la edición de una cuenta del Directorio no acepta, con el motivo.
DIRECTORIO_NOT_EDITABLE = {
    'email': 'El correo no se cambia desde aquí.',
    'password': 'La contraseña no se cambia desde aquí.',
}


class TooManyFailedLogins(Throttled):
    """429 con el tiempo de espera en minutos; Retry-After sigue en segundos."""

    def __init__(self, wait):
        minutes = math.ceil(wait / 60)
        unit = 'minuto' if minutes == 1 else 'minutos'
        super().__init__(detail=f'Demasiados intentos fallidos. Intenta de nuevo en {minutes} {unit}.')
        self.wait = wait


def session_data(user):
    if not user.is_authenticated:
        return {'authenticated': False}
    university = user.university
    # Solo el Admin de Facultad tiene facultad (E1-20).
    faculty_role = user.role_assignments.select_related('faculty').filter(faculty__isnull=False).first()
    faculty = faculty_role and faculty_role.faculty
    # Solo el Admin de Carrera tiene carrera (E1-21).
    program_role = user.role_assignments.select_related('program').filter(program__isnull=False).first()
    program = program_role and program_role.program
    # Solo el Directorio tiene varias universidades, en vez de una sola (E10).
    directorio_universities = (
        list(user.directorio_universities.values('id', 'name')) if user.has_role(Role.DIRECTORIO) else None
    )
    return {
        'authenticated': True,
        'user': {
            'email': user.email,
            'username': user.username,
            'roles': sorted(user.role_assignments.values_list('role', flat=True)),
            # El SuperAdmin no tiene universidad. uses_support_roles indica si se pueden
            # asignar ayudantes y correctores (E1-09 y E2-18), y palette, los colores de
            # la interfaz (E1-30).
            'university': university and {
                'id': university.pk,
                'name': university.name,
                'uses_support_roles': university.uses_support_roles,
                'palette': university.palette,
            },
            'faculty': faculty and {'id': faculty.pk, 'name': faculty.name},
            'program': program and {'id': program.pk, 'name': program.name, 'faculty_id': program.faculty_id},
            'universities': directorio_universities,
        },
    }


@api_view(['GET'])
@permission_classes([AllowAny])
def session(request):
    """Indica si hay una sesión iniciada y de qué usuario. Siempre responde 200."""
    # Deja la cookie csrftoken, que el frontend necesita para iniciar sesión.
    get_token(request)
    return Response(session_data(request.user))


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def superadmin_login(request):
    """Inicia la sesión de un SuperAdmin (E1-01)."""
    return _login(request, can_enter=lambda user: user.has_role(Role.SUPERADMIN))


@api_view(['POST'])
@permission_classes([AllowAny])
def superadmin_logout(request):
    """Cierra la sesión (E1-02). Responde 204 aunque no hubiera una sesión iniciada."""
    logout(request)
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def directorio_login(request):
    """Inicia la sesión de un Directorio (E10). No pertenece a ninguna universidad."""
    return _login(request, can_enter=lambda user: user.has_role(Role.DIRECTORIO))


@api_view(['POST'])
@permission_classes([AllowAny])
def directorio_logout(request):
    """Cierra la sesión del Directorio. Responde 204 aunque no hubiera una sesión iniciada."""
    logout(request)
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def institutional_login(request):
    """
    Inicia la sesión de un usuario institucional con su correo (E1-10).

    El correo determina la cuenta y, con ella, la universidad. El SuperAdmin entra
    por su propio login, y nadie entra a una universidad desactivada.
    """
    return _login(request, can_enter=_belongs_to_active_university)


def _belongs_to_active_university(user):
    return user.university is not None and user.university.is_active


@api_view(['POST'])
@permission_classes([AllowAny])
def institutional_logout(request):
    """Cierra la sesión (E1-11). Responde 204 aunque no hubiera una sesión iniciada."""
    logout(request)
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['POST'])
@permission_classes([IsNotSuperAdmin])
def change_password(request):
    """
    Cambia la contraseña de quien tiene la sesión iniciada (E1-29). Responde 204.

    Su sesión sigue abierta, pero las demás sesiones de la cuenta se cierran, porque
    dependen de la contraseña. El SuperAdmin cambia la suya con `crear_superadmin`.
    """
    serializer = ChangePasswordSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        update_password(request.user, **serializer.validated_data)
    except ValidationError as error:
        return Response(error.message_dict, status=status.HTTP_400_BAD_REQUEST)
    update_session_auth_hash(request, request.user)
    return Response(status=status.HTTP_204_NO_CONTENT)


def _directorio_accounts():
    return User.objects.filter(role_assignments__role=Role.DIRECTORIO).prefetch_related('directorio_universities')


def _get_directorio(pk):
    try:
        return _directorio_accounts().get(pk=pk)
    except User.DoesNotExist:
        raise NotFound(DIRECTORIO_NOT_FOUND) from None


@api_view(['GET', 'POST'])
@permission_classes([IsSuperAdmin])
def directorio_accounts(request):
    """
    Lista las cuentas del Directorio, con su estado y sus universidades, o registra una
    nueva con su contraseña inicial. Solo el SuperAdmin las administra.
    """
    if request.method == 'GET':
        return Response(DirectorioSerializer(_directorio_accounts().order_by('email'), many=True).data)

    serializer = DirectorioSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH'])
@permission_classes([IsSuperAdmin])
def directorio_detail(request, pk):
    """Muestra una cuenta del Directorio o cambia las universidades a las que tiene acceso."""
    user = _get_directorio(pk)
    if request.method == 'GET':
        return Response(DirectorioSerializer(user).data)

    rejected = {field: [message] for field, message in DIRECTORIO_NOT_EDITABLE.items() if field in request.data}
    if rejected:
        return Response(rejected, status=status.HTTP_400_BAD_REQUEST)
    serializer = DirectorioSerializer(user, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(DirectorioSerializer(_get_directorio(pk)).data)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def deactivate_directorio(request, pk):
    """Desactiva una cuenta del Directorio: pierde el acceso en la siguiente solicitud."""
    return _set_directorio_active(pk, False)


@api_view(['POST'])
@permission_classes([IsSuperAdmin])
def activate_directorio(request, pk):
    """Reactiva una cuenta del Directorio desactivada."""
    return _set_directorio_active(pk, True)


def _set_directorio_active(pk, is_active):
    user = _get_directorio(pk)
    user.is_active = is_active
    user.save(update_fields=['is_active'])
    return Response(DirectorioSerializer(user).data)


def _login(request, can_enter):
    """Inicia la sesión si las credenciales son válidas y can_enter(usuario) lo permite."""
    # DRF solo revisa CSRF cuando ya hay sesión; el inicio de sesión lo exige siempre.
    SessionAuthentication().enforce_csrf(request)

    serializer = LoginSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    email = serializer.validated_data['email'].lower()
    password = serializer.validated_data['password']

    # El contador es el mismo para los dos inicios de sesión.
    attempts_key = f'accounts:login-fallidos:{email}:{_client_ip(request)}'
    attempts = cache.get(attempts_key)
    if attempts and attempts['failures'] >= MAX_FAILED_LOGINS:
        raise TooManyFailedLogins(wait=_seconds_until(attempts['expires']))

    user = authenticate(request, email=email, password=password)
    # Una cuenta que no puede entrar por aquí recibe el mismo mensaje, para no revelar
    # que existe. Django ya rechaza las cuentas desactivadas.
    if user is None or not can_enter(user):
        _register_failed_login(attempts_key, attempts)
        return Response({'detail': LOGIN_ERROR}, status=status.HTTP_400_BAD_REQUEST)

    cache.delete(attempts_key)
    login(request, user)
    return Response(session_data(user))


def _client_ip(request):
    # Detrás de un proxy, como el de Render, la última IP de X-Forwarded-For es la
    # que agregó el proxy; las anteriores las puede inventar el cliente.
    forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
    if forwarded_for:
        return forwarded_for.split(',')[-1].strip()
    return request.META.get('REMOTE_ADDR', '')


def _seconds_until(timestamp):
    return max(1, math.ceil(timestamp - time.time()))


def _register_failed_login(key, attempts):
    # La ventana de 10 minutos empieza con el primer intento fallido.
    if attempts is None:
        attempts = {'failures': 0, 'expires': time.time() + FAILED_LOGINS_WINDOW}
    attempts['failures'] += 1
    cache.set(key, attempts, timeout=_seconds_until(attempts['expires']))
