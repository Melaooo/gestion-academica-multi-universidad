from django.urls import path

from . import views

urlpatterns = [
    path('sections/<int:pk>/', views.section_announcements, name='section-announcements'),
]
