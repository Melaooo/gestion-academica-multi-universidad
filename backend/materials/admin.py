from django.contrib import admin

from .models import Material


@admin.register(Material)
class MaterialAdmin(admin.ModelAdmin):
    """
    Solo para revisar. El material se sube por la API, que valida el archivo, elige su nombre
    y deja el registro; aquí no se agrega, cambia ni borra. El contenido no se muestra.
    """

    list_display = ['name', 'section', 'content_type', 'size', 'uploaded_by', 'created_at', 'replaced_by', 'replaced_at']
    list_select_related = ['section__course', 'section__academic_period', 'uploaded_by', 'replaced_by']
    search_fields = ['name', 'section__course__code', 'section__course__name']
    exclude = ['content']

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
