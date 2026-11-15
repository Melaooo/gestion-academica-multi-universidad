from django.contrib import admin
from django.urls import include, path, re_path

from .views import frontend, health

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/health/', health),
    path('api/accounts/', include('accounts.urls')),
    path('api/institutions/', include('institutions.urls')),
    path('api/organization/', include('organization.urls')),
    path('api/users/', include('user_management.urls')),
    path('api/academics/', include('academics.urls')),
    path('api/syllabus/', include('syllabus.urls')),
    path('api/grades/', include('grades.urls')),
    path('api/materials/', include('materials.urls')),
    path('api/attendance/', include('attendance.urls')),
    path('api/announcements/', include('announcements.urls')),
    path('api/reports/', include('reports.urls')),
    path('api/exceptions/', include('exceptions.urls')),
    # Las demás rutas son del frontend (React Router). Quedan fuera la API, el admin,
    # los archivos estáticos y cualquier ruta con extensión, para que un archivo que
    # no existe responda 404 y no el index.html.
    re_path(r'^(?!(?:api|admin|static|assets)(?:/|$))(?!.*\.\w+/?$).*$', frontend),
]
