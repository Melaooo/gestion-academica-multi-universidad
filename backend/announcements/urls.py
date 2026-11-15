from django.urls import path

from . import views

urlpatterns = [
    path('my-announcements/', views.my_announcements, name='my-announcements'),
    path('sections/<int:pk>/', views.section_announcements, name='section-announcements'),
    path('<int:pk>/', views.announcement_detail, name='announcement-detail'),
]
