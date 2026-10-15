import math
import time

from django.contrib.auth import authenticate, login, logout
from django.core.cache import cache
from django.middleware.csrf import get_token
from rest_framework import status
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import Throttled
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import Role
from .serializers import LoginSerializer

# Límite de intentos fallidos de inicio de sesión (Entrega 3, sección 4.2).
MAX_FAILED_LOGINS = 5
FAILED_LOGINS_WINDOW = 10 * 60  # segundos

LOGIN_ERROR = 'Correo o contraseña incorrectos.'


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
    return {
        'authenticated': True,
        'user': {
            'email': user.email,
            'username': user.username,
            'roles': sorted(user.role_assignments.values_list('role', flat=True)),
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
    # DRF solo revisa CSRF cuando ya hay sesión; el inicio de sesión lo exige siempre.
    SessionAuthentication().enforce_csrf(request)

    serializer = LoginSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    email = serializer.validated_data['email'].lower()
    password = serializer.validated_data['password']

    attempts_key = f'accounts:login-fallidos:{email}:{_client_ip(request)}'
    attempts = cache.get(attempts_key)
    if attempts and attempts['failures'] >= MAX_FAILED_LOGINS:
        raise TooManyFailedLogins(wait=_seconds_until(attempts['expires']))

    user = authenticate(request, email=email, password=password)
    # Una cuenta sin el rol recibe el mismo mensaje, para no revelar que existe.
    if user is None or not user.has_role(Role.SUPERADMIN):
        _register_failed_login(attempts_key, attempts)
        return Response({'detail': LOGIN_ERROR}, status=status.HTTP_400_BAD_REQUEST)

    cache.delete(attempts_key)
    login(request, user)
    return Response(session_data(user))


@api_view(['POST'])
@permission_classes([AllowAny])
def superadmin_logout(request):
    """Cierra la sesión (E1-02). Responde 204 aunque no hubiera una sesión iniciada."""
    logout(request)
    return Response(status=status.HTTP_204_NO_CONTENT)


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
