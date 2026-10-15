from django.contrib import admin
from .models import AcademicPeriod

@admin.register(AcademicPeriod)
class AcademicPeriodAdmin(admin.ModelAdmin):
    list_display = ["code", "university","start_date", "end_date", "grades_deadline", "is_active"]
    list_filter = ["university", "year", "term", "is_active"]

# Register your models here.
