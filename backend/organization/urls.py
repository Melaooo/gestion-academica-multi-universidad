from django.urls import path

from . import views

urlpatterns = [
    path('faculties/', views.faculties),
    path('faculties/<int:pk>/', views.faculty_detail),
    path('faculties/<int:pk>/deactivate/', views.deactivate_faculty),
    path('faculties/<int:pk>/activate/', views.activate_faculty),
    path('faculties/<int:pk>/admins/', views.faculty_admins),
    path('my-faculty/', views.my_faculty),
    path('programs/', views.programs),
    path('programs/<int:pk>/', views.program_detail),
    path('programs/<int:pk>/deactivate/', views.deactivate_program),
    path('programs/<int:pk>/activate/', views.activate_program),
    path('programs/<int:pk>/admins/', views.program_admins),
    path('program-admins/', views.program_admin_list),
    path('program-admins/<int:pk>/', views.program_admin_detail),
    path('program-admins/<int:pk>/deactivate/', views.deactivate_program_admin),
    path('program-admins/<int:pk>/activate/', views.activate_program_admin),
    path('my-program/', views.my_program),
]
