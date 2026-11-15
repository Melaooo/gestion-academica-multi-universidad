from django.contrib import admin

from .models import Announcement


@admin.register(Announcement)
class AnnouncementAdmin(admin.ModelAdmin):
    """
    Solo para revisar. Los anuncios se publican por la API, que revisa la asignación del
    profesor y lo desactivado; aquí no se agregan, cambian ni borran.
    """

    list_display = ['title', 'section', 'author', 'created_at', 'updated_at']
    list_select_related = ['section__course', 'section__academic_period', 'author']
    search_fields = ['title', 'section__course__code', 'section__course__name']

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
