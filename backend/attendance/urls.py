from django.urls import path

from . import views

urlpatterns = [
    path('sections/<int:pk>/', views.section_classes),
    path('classes/<int:pk>/', views.class_detail),
]
