from django.urls import path

from . import views

urlpatterns = [
    path('universities/', views.universities),
    path('universities/<int:pk>/', views.university_detail),
    path('universities/<int:pk>/deactivate/', views.deactivate_university),
    path('universities/<int:pk>/activate/', views.activate_university),
]
