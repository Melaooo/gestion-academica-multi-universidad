from django.urls import path

from . import views

urlpatterns = [
    path('periods/', views.periods),
    path('periods/<int:pk>/', views.period_detail),
    path('periods/<int:pk>/deactivate/', views.deactivate_period),
    path('periods/<int:pk>/activate/', views.activate_period),
    path('courses/', views.courses),
    path('courses/<int:pk>/', views.course_detail),
]
