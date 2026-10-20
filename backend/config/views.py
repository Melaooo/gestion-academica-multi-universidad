from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


@api_view(['GET'])
@permission_classes([AllowAny])
def health(request):
    """Indica que la API está en línea. Sirve como health check del despliegue."""
    return Response({'status': 'ok'})


@require_safe
@never_cache
def frontend(request):
    """
    El index.html del frontend compilado, para las rutas de React como /superadmin o
    /inicio: así una ruta profunda funciona al recargar la página. No se cachea, para
    que cada despliegue cargue los archivos nuevos. En desarrollo el frontend lo sirve
    Vite y aquí no hay nada.
    """
    index = Path(settings.FRONTEND_DIST) / 'index.html'
    if not index.is_file():
        raise Http404('El frontend no está compilado.')
    return FileResponse(index.open('rb'), content_type='text/html; charset=utf-8')
