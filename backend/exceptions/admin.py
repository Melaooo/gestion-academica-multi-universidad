from django.contrib import admin

from .models import ExceptionRequest


@admin.register(ExceptionRequest)
class ExceptionRequestAdmin(admin.ModelAdmin):
    """
    Solo para revisar. Las solicitudes se piden y se resuelven por la API, que revisa la sección, el
    acta y la nota propuesta; aquí no se agregan, cambian ni borran.
    """

    list_display = ['grade', 'previous_value', 'proposed_value', 'status', 'requested_by', 'requested_at', 'reviewed_by']
    list_filter = ['status', 'grade__evaluation__section__academic_period']
    search_fields = ['grade__enrollment__student__email', 'grade__evaluation__section__course__code']
    list_select_related = [
        'grade__evaluation__section__course',
        'grade__evaluation__section__academic_period',
        'grade__enrollment__student',
        'requested_by',
        'reviewed_by',
    ]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
