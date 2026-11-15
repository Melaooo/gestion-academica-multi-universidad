from django.urls import path

from . import views

urlpatterns = [
    path('sections/<int:pk>/', views.section_materials),
    path('<int:pk>/', views.material_detail),
    path('<int:pk>/file/', views.material_file, name='material-file'),
]
