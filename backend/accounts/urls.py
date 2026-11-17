from django.urls import path

from . import views

urlpatterns = [
    path('session/', views.session),
    path('superadmin/login/', views.superadmin_login),
    path('superadmin/logout/', views.superadmin_logout),
    path('directorio/login/', views.directorio_login),
    path('directorio/logout/', views.directorio_logout),
    path('directorio/', views.directorio_accounts),
    path('directorio/<int:pk>/', views.directorio_detail),
    path('directorio/<int:pk>/deactivate/', views.deactivate_directorio),
    path('directorio/<int:pk>/activate/', views.activate_directorio),
    path('login/', views.institutional_login),
    path('logout/', views.institutional_logout),
    path('password/', views.change_password),
]
