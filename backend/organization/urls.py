from django.urls import path

from . import views

urlpatterns = [
    path('faculties/', views.faculties),
    path('faculties/<int:pk>/', views.faculty_detail),
    path('faculties/<int:pk>/deactivate/', views.deactivate_faculty),
    path('faculties/<int:pk>/activate/', views.activate_faculty),
    path('faculties/<int:pk>/admins/', views.faculty_admins),
    path('my-faculty/', views.my_faculty),
]
