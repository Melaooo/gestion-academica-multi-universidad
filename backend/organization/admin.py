from django.contrib import admin

from .models import Faculty, Program


@admin.register(Faculty)
class FacultyAdmin(admin.ModelAdmin):
    list_display = ('name', 'university', 'is_active')
    list_filter = ('university', 'is_active')
    search_fields = ('name',)


@admin.register(Program)
class ProgramAdmin(admin.ModelAdmin):
    list_display = ('name', 'faculty', 'is_active')
    list_filter = ('faculty', 'is_active')
    search_fields = ('name',)
