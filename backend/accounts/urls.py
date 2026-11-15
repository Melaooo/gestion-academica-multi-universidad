from django.urls import path

from . import views

urlpatterns = [
    path('session/', views.session),
    path('superadmin/login/', views.superadmin_login),
    path('superadmin/logout/', views.superadmin_logout),
    path('directorio/login/', views.directorio_login),
    path('directorio/logout/', views.directorio_logout),
    path('login/', views.institutional_login),
    path('logout/', views.institutional_logout),
    path('password/', views.change_password),
]
