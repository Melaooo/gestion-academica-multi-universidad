from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from accounts.models import Role
from accounts.permissions import HasRole
from institutions.models import University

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


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def university_users(request):
    """
    Registra un profesor, alumno, ayudante o corrector en la universidad del Admin (E1-25).
    El SuperAdmin indica la universidad en `university`.
    """
    university, error = get_target_university(request)
    if error:
        return error
    serializer = UniversityUserSerializer(data=request.data, context={'university': university})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)
