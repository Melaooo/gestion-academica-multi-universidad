from django.urls import path

from . import views

urlpatterns = [
    path('my-sections/<int:pk>/evaluations/', views.evaluations),
    path('my-sections/<int:pk>/evaluations/<int:evaluation_pk>/', views.evaluation_detail),
    path('my-sections/<int:pk>/weights/', views.weights),
    path('my-sections/<int:pk>/evaluations/<int:evaluation_pk>/grades/', views.evaluation_grades),
    path('my-sections/<int:pk>/gradebook/', views.gradebook),
    path('my-sections/<int:pk>/pending-grades/', views.pending_grades),
    path('my-sections/<int:pk>/pending-grades/<int:grade_pk>/approve/', views.approve_grade),
    path('my-sections/<int:pk>/pending-grades/<int:grade_pk>/reject/', views.reject_grade),
    path('my-grades/', views.my_grades),
    path('records/', views.records),
    path('records/<int:pk>/changes/', views.grade_changes),
    path('records/<int:pk>/audit/', views.section_audit),
    path('my-support-sections/<int:pk>/grades/', views.support_grades),
    path('my-support-sections/<int:pk>/evaluations/<int:evaluation_pk>/grades/', views.support_evaluation_grades),
]
