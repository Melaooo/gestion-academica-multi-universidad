from django.contrib import admin
from django.urls import include, path

from .views import health

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/health/', health),
    path('api/accounts/', include('accounts.urls')),
    path('api/institutions/', include('institutions.urls')),
    path('api/organization/', include('organization.urls')),
    path('api/users/', include('user_management.urls')),
    path('api/academics/', include('academics.urls')),
    path('api/syllabus/', include('syllabus.urls')),
]
