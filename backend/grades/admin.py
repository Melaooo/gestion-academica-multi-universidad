from django.contrib import admin

from .models import Evaluation, Grade


@admin.register(Evaluation)
class EvaluationAdmin(admin.ModelAdmin):
    list_display = ['name', 'section', 'date', 'weight']
    list_filter = ['section__academic_period']
    search_fields = ['name', 'section__course__code']
    list_select_related = ['section__course', 'section__academic_period']


@admin.register(Grade)
class GradeAdmin(admin.ModelAdmin):
    list_display = ['evaluation', 'enrollment', 'value', 'status', 'entered_by']
    list_filter = ['status', 'evaluation__section__academic_period']
    search_fields = ['enrollment__student__email', 'evaluation__name']
    list_select_related = ['evaluation__section__course', 'enrollment__student', 'entered_by']
