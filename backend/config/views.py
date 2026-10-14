from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


@api_view(['GET'])
@permission_classes([AllowAny])
def health(request):
    """Indica que la API está en línea. Sirve como health check del despliegue."""
    return Response({'status': 'ok'})
