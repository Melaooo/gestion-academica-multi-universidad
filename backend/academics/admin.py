from django.contrib import admin

from .models import AcademicPeriod, Course, Section


@admin.register(AcademicPeriod)
class AcademicPeriodAdmin(admin.ModelAdmin):
    list_display = ['code', 'university', 'start_date', 'end_date', 'grades_deadline', 'is_active']
    list_filter = ['university', 'year', 'term', 'is_active']


@admin.register(Course)
class CourseAdmin(admin.ModelAdmin):
    list_display = ['code', 'name', 'is_active', 'program']
    list_filter = ['is_active', 'program', 'program__faculty__university']
    search_fields = ['code', 'name']


@admin.register(Section)
class SectionAdmin(admin.ModelAdmin):
    list_display = ['course', 'academic_period', 'number', 'capacity', 'professor', 'is_active']
    list_filter = ['is_active', 'academic_period']
    search_fields = ['course__code', 'course__name']
    list_select_related = ['course', 'academic_period', 'professor']
