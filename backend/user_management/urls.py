from django.urls import path

from . import views

urlpatterns = [
    path('', views.university_users),
    path('<int:pk>/', views.university_user_detail),
    path('<int:pk>/deactivate/', views.deactivate_university_user),
    path('<int:pk>/activate/', views.activate_university_user),
]
