from django.urls import path

from . import views

urlpatterns = [
    path('universities/', views.universities),
    path('universities/<int:pk>/', views.university_detail),
    path('universities/<int:pk>/deactivate/', views.deactivate_university),
    path('universities/<int:pk>/activate/', views.activate_university),
    path('universities/<int:pk>/admins/', views.university_admins),
    path('universities/<int:pk>/admins/<int:user_pk>/', views.university_admin_detail),
    path('universities/<int:pk>/admins/<int:user_pk>/deactivate/', views.deactivate_university_admin),
    path('universities/<int:pk>/admins/<int:user_pk>/activate/', views.activate_university_admin),
]
