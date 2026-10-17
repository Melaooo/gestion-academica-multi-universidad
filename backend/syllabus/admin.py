from django.contrib import admin

from .models import ScheduleEntry, SectionStructure, StructureUnit


class StructureUnitInline(admin.TabularInline):
    model = StructureUnit
    extra = 0


class ScheduleEntryInline(admin.TabularInline):
    model = ScheduleEntry
    extra = 0

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        # Una fila solo puede ser de una unidad de su misma estructura. Al crear la
        # estructura todavía no tiene unidades, así que no se ofrece ninguna.
        if db_field.name == 'unit':
            structure_id = request.resolver_match.kwargs.get('object_id')
            kwargs['queryset'] = StructureUnit.objects.filter(structure_id=structure_id)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)


@admin.register(SectionStructure)
class SectionStructureAdmin(admin.ModelAdmin):
    list_display = ['section', 'status', 'updated_at', 'submitted_by', 'reviewed_by']
    list_filter = ['status']
    list_select_related = ['section__course', 'section__academic_period', 'submitted_by', 'reviewed_by']
    search_fields = ['section__course__code', 'section__course__name']
    readonly_fields = ['created_at', 'updated_at']
    inlines = [StructureUnitInline, ScheduleEntryInline]
