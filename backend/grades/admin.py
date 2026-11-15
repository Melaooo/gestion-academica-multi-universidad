from django.contrib import admin

from .models import Evaluation, Grade, GradeChange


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


@admin.register(GradeChange)
class GradeChangeAdmin(admin.ModelAdmin):
    """Solo lectura: el registro de un cambio de nota es inmutable (E7-01)."""

    list_display = ['grade', 'previous_value', 'new_value', 'changed_by', 'changed_at']
    list_filter = ['grade__evaluation__section__academic_period']
    search_fields = ['grade__enrollment__student__email', 'grade__evaluation__name', 'reason']
    list_select_related = ['grade__evaluation', 'grade__enrollment__student', 'changed_by']

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
