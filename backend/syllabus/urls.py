from django.urls import path

from . import views

urlpatterns = [
    path('my-sections/', views.my_sections),
    path('sections/<int:pk>/structures/', views.section_structures),
    path('sections/<int:pk>/current-structure/', views.current_structure),
    path('structures/<int:pk>/', views.structure_detail),
    path('structures/<int:pk>/submit/', views.submit_structure),
]
