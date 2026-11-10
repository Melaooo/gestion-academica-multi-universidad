from django.urls import path

from . import admin_views, views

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
]
