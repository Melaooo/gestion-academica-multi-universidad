from django.contrib import admin

from .models import Announcement


@admin.register(Announcement)
class AnnouncementAdmin(admin.ModelAdmin):
    """
    Permite revisar anuncios y sus retiros. La publicación, edición y retiro se hacen por la API.
    """

    list_display = ['title', 'section', 'author', 'created_at', 'updated_at', 'deleted_at', 'deleted_by']
    list_select_related = ['section__course', 'section__academic_period', 'author', 'deleted_by']
    search_fields = ['title', 'section__course__code', 'section__course__name']

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
