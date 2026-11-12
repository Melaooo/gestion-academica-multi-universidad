from django.urls import path

from . import views

urlpatterns = [
    path('periods/', views.periods),
    path('periods/<int:pk>/', views.period_detail),
    path('periods/<int:pk>/deactivate/', views.deactivate_period),
    path('periods/<int:pk>/activate/', views.activate_period),
    path('courses/', views.courses),
    path('courses/<int:pk>/', views.course_detail),
    path('courses/<int:pk>/deactivate/', views.deactivate_course),
    path('courses/<int:pk>/activate/', views.activate_course),
    path('my-program/staff/', views.my_program_staff),
    path('my-program/staff/candidates/', views.my_program_staff_candidates),
    path('my-program/staff/<int:pk>/', views.my_program_staff_member),
    path('sections/', views.sections),
    path('sections/<int:pk>/', views.section_detail),
    path('sections/<int:pk>/deactivate/', views.deactivate_section),
    path('sections/<int:pk>/activate/', views.activate_section),
    path('my-sections/', views.my_sections),
    path('my-history/', views.my_history),
    path('sections/<int:pk>/professor/', views.section_professor),
    path('sections/<int:pk>/transfer/', views.transfer_section),
    path('sections/<int:pk>/students/', views.section_students),
    path('sections/<int:pk>/students/candidates/', views.section_students_candidates),
    path('sections/<int:pk>/students/<int:enrollment_pk>/', views.section_student),
    path('my-sections/<int:pk>/students/', views.my_section_students),
    path('my-sections/<int:pk>/support/', views.my_section_support),
    path('my-sections/<int:pk>/support/<int:member_pk>/', views.my_section_support_member),
    path('my-support-sections/', views.my_support_sections),
]
