from django.contrib import admin

from .models import UserProfile


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ('full_name', 'user', 'rut', 'nationality')
    search_fields = ('full_name', 'rut', 'user__email')
    raw_id_fields = ('user',)
