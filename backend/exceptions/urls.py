from django.urls import path

from . import views

urlpatterns = [
    path('my-sections/<int:pk>/grades/', views.section_grades),
    path('my-sections/<int:pk>/requests/', views.section_requests),
    path('my-faculty/requests/', views.faculty_requests),
    path('my-faculty/requests/<int:pk>/approve/', views.approve_faculty_request),
    path('my-faculty/requests/<int:pk>/reject/', views.reject_faculty_request),
]
