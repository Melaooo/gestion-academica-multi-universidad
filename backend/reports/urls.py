from django.urls import path

from . import views

urlpatterns = [
    path('universities/', views.universities),
    path('periods/', views.periods),
    path('summary/', views.summary),
    path('professors/', views.professors),
]
