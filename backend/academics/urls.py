from django.urls import path

from . import views

urlpatterns = [
    path('periods/', views.periods),
    path('periods/<int:pk>/', views.period_detail),
    path('periods/<int:pk>/deactivate/', views.deactivate_period),
    path('periods/<int:pk>/activate/', views.activate_period),
]
