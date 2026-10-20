from django.urls import path

from . import views

urlpatterns = [
    path('my-sections/', views.my_sections),
    path('my-courses/', views.my_courses),
    path('sections/<int:pk>/structures/', views.section_structures),
    path('sections/<int:pk>/current-structure/', views.current_structure),
    path('structures/', views.structure_list),
    path('structures/<int:pk>/', views.structure_detail),
    path('structures/<int:pk>/approve/', views.approve_structure),
    path('structures/<int:pk>/reject/', views.reject_structure),
    path('structures/<int:pk>/submit/', views.submit_structure),
    path('courses/<int:pk>/syllabi/', views.course_syllabi),
    path('courses/<int:pk>/current-syllabus/', views.current_syllabus),
    path('syllabi/', views.syllabus_list),
    path('syllabi/<int:pk>/', views.syllabus_detail),
    path('syllabi/<int:pk>/approve/', views.approve_syllabus),
    path('syllabi/<int:pk>/reject/', views.reject_syllabus),
    path('syllabi/<int:pk>/submit/', views.submit_syllabus),
    path('syllabi/<int:pk>/file/', views.syllabus_file, name='syllabus-file'),
]
