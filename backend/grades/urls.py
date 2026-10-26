from django.urls import path

from . import views

urlpatterns = [
    path('my-sections/<int:pk>/evaluations/', views.evaluations),
    path('my-sections/<int:pk>/evaluations/<int:evaluation_pk>/', views.evaluation_detail),
    path('my-sections/<int:pk>/weights/', views.weights),
]
