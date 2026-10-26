from django.contrib import admin

from .models import Evaluation


@admin.register(Evaluation)
class EvaluationAdmin(admin.ModelAdmin):
    list_display = ['name', 'section', 'date', 'weight']
    list_filter = ['section__academic_period']
    search_fields = ['name', 'section__course__code']
    list_select_related = ['section__course', 'section__academic_period']
