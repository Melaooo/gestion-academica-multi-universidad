from django.urls import path

from . import admin_views, university_views, views

urlpatterns = [
    # Directorio (E10-01 a E10-03 y E10-07).
    path('universities/', views.universities),
    path('periods/', views.periods),
    path('summary/', views.summary),
    path('professors/', views.professors),
    # Admin de Facultad (E10-04).
    path('faculty/periods/', admin_views.faculty_periods),
    path('faculty/courses/', admin_views.faculty_courses),
    path('faculty/courses/<int:pk>/grade-report/', admin_views.faculty_course_grade_report),
    path('faculty/sections/<int:pk>/grade-report/', admin_views.faculty_section_grade_report),
    # Admin de Universidad (E10-05).
    path('university/periods/', university_views.university_periods),
    path('university/faculties/performance/', university_views.faculty_performance),
    path('university/faculties/<int:pk>/courses/performance/', university_views.faculty_course_performance),
    # Admin de Universidad (E10-06).
    path('university/programs/performance/', university_views.program_performance),
    path('university/programs/<int:pk>/courses/performance/', university_views.program_course_performance),
]
