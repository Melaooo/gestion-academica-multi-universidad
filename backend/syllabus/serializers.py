from rest_framework import serializers

from academics.models import Section

from .models import ScheduleEntry, SectionStructure, StructureUnit, date_outside_period_message


class SectionSerializer(serializers.ModelSerializer):
    """Sección con su curso y su período. Las fechas del período limitan las del cronograma."""

    course = serializers.SerializerMethodField()
    period = serializers.SerializerMethodField()

    class Meta:
        model = Section
        fields = ['id', 'number', 'is_active', 'course', 'period']

    def get_course(self, section):
        course = section.course
        return {'id': course.pk, 'code': course.code, 'name': course.name}

    def get_period(self, section):
        period = section.academic_period
        return {
            'id': period.pk,
            'code': period.code,
            'start_date': period.start_date.isoformat(),
            'end_date': period.end_date.isoformat(),
        }


class CurrentStructureSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = SectionStructure
        fields = ['id', 'reviewed_at']


class OpenStructureSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = SectionStructure
        fields = ['id', 'status']


class MySectionSerializer(SectionSerializer):
    """
    Sección del profesor, con su versión vigente y su propuesta abierta, o `null` si no hay.

    Necesita las propuestas precargadas en `current_structures` y `open_structures`,
    como hace la vista `my_sections`, para no consultar una vez por sección.
    """

    current_structure = serializers.SerializerMethodField()
    open_structure = serializers.SerializerMethodField()

    class Meta(SectionSerializer.Meta):
        fields = [*SectionSerializer.Meta.fields, 'current_structure', 'open_structure']

    def get_current_structure(self, section):
        current = next(iter(section.current_structures), None)
        return current and CurrentStructureSummarySerializer(current).data

    def get_open_structure(self, section):
        proposal = next(iter(section.open_structures), None)
        return proposal and OpenStructureSummarySerializer(proposal).data


class UnitSerializer(serializers.ModelSerializer):
    class Meta:
        model = StructureUnit
        fields = ['order', 'title', 'description']


class ScheduleEntrySerializer(serializers.ModelSerializer):
    # La unidad se identifica por su número, igual que al guardar.
    unit = serializers.SerializerMethodField()

    class Meta:
        model = ScheduleEntry
        fields = ['date', 'activity', 'unit']

    def get_unit(self, entry):
        return entry.unit and entry.unit.order


class StructureSerializer(serializers.ModelSerializer):
    """
    Propuesta de estructura, con el formato del contrato de E3. Un motivo de rechazo
    vacío, y quien todavía no la envía o no la revisa, salen como null.
    """

    section = SectionSerializer(read_only=True)
    rejection_reason = serializers.SerializerMethodField()
    units = UnitSerializer(many=True, read_only=True)
    schedule = ScheduleEntrySerializer(many=True, read_only=True)
    submitted_by = serializers.SerializerMethodField()
    reviewed_by = serializers.SerializerMethodField()

    class Meta:
        model = SectionStructure
        fields = [
            'id',
            'section',
            'status',
            'rejection_reason',
            'units',
            'schedule',
            'updated_at',
            'submitted_at',
            'submitted_by',
            'reviewed_at',
            'reviewed_by',
        ]

    def get_rejection_reason(self, structure):
        return structure.rejection_reason or None

    def get_submitted_by(self, structure):
        return structure.submitted_by and structure.submitted_by.email

    def get_reviewed_by(self, structure):
        return structure.reviewed_by and structure.reviewed_by.email


class UnitInputSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=200)
    description = serializers.CharField(allow_blank=True, default='')


class ScheduleEntryInputSerializer(serializers.Serializer):
    date = serializers.DateField()
    activity = serializers.CharField(max_length=200)
    unit = serializers.IntegerField(min_value=1, allow_null=True, default=None)

    def validate_date(self, value):
        period = self.context['period']
        if not (period.start_date <= value <= period.end_date):
            raise serializers.ValidationError(date_outside_period_message(period))
        return value

    def validate_unit(self, value):
        # La unidad tiene que estar en la lista enviada. Si la lista no es válida, no hay
        # contra qué comparar, y su propio error ya lo informa.
        unit_count = self.context.get('unit_count')
        if value is not None and unit_count is not None and value > unit_count:
            raise serializers.ValidationError(f'No existe la unidad {value}.')
        return value


class StructureContentSerializer(serializers.Serializer):
    """
    Lo que guarda el profesor (PUT): todas las unidades y todo el cronograma. El número de
    cada unidad es su posición en la lista, y cada fila indica su unidad con ese número.

    Los errores de una lista salen con el formato de DRF: un objeto con la posición de
    cada fila que tiene errores, por ejemplo {"schedule": {"1": {"date": [...]}}}.
    Necesita el período de la sección en el contexto: `context={'period': ...}`.
    """

    units = UnitInputSerializer(many=True)
    schedule = ScheduleEntryInputSerializer(many=True)

    def to_internal_value(self, data):
        # Cada fila revisa su unidad mientras se valida, para que ese error salga junto con
        # los demás y no recién cuando todo lo otro esté bien. Para eso necesita saber
        # cuántas unidades vienen.
        units = data.get('units') if isinstance(data, dict) else None
        self.context['unit_count'] = len(units) if isinstance(units, list) else None
        return super().to_internal_value(data)
