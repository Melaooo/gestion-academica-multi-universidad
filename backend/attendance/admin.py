from django.contrib import admin

from .models import AttendanceRecord, ClassSession


class AttendanceRecordInline(admin.TabularInline):
    model = AttendanceRecord
    fields = ['enrollment', 'status']
    readonly_fields = fields
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(ClassSession)
class ClassSessionAdmin(admin.ModelAdmin):
    """
    Solo para revisar. La asistencia se registra por la API, que valida la fecha y exige una marca
    para cada alumno inscrito; aquí no se agrega, cambia ni borra.
    """

    list_display = ['date', 'section', 'recorded_by', 'created_at']
    list_select_related = ['section__course', 'section__academic_period', 'recorded_by']
    search_fields = ['section__course__code', 'section__course__name']
    inlines = [AttendanceRecordInline]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
