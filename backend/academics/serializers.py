from rest_framework import serializers
from django.utils import timezone
from .models import AcademicPeriod


class AcademicPeriodSerializer(serializers.ModelSerializer):
    """
    Período académico (E2-01 a E2-04).

    La universidad se asigna desde el contexto: la del Admin de Universidad,
    o la que el SuperAdmin indica y la vista valida. Nunca se toma del JSON
    al editar.
    """

    code = serializers.CharField(read_only=True)
    university = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()

    class Meta:
        model = AcademicPeriod
        fields = [
            'id', 'code', 'year', 'term', 'start_date', 'end_date', 'grades_deadline',
            'is_active', 'university', 'status',
        ]
        read_only_fields = ['is_active']

    def get_university(self, period):
        return {'id': period.university_id, 'name': period.university.name}

    def validate(self, data):
        start = data.get('start_date', getattr(self.instance, 'start_date', None))
        deadline = data.get('grades_deadline', getattr(self.instance, 'grades_deadline', None))
        end = data.get('end_date', getattr(self.instance, 'end_date', None))

        # Las mismas reglas de fechas que AcademicPeriod.clean(): inicio < cierre de notas <= término.
        if start and end and start >= end:
            raise serializers.ValidationError({'end_date': 'La fecha de término debe ser posterior a la de inicio.'})
        if start and deadline and end and not (start < deadline <= end):
            raise serializers.ValidationError(
                {'grades_deadline': 'La fecha de cierre de notas debe estar entre el inicio y el término del período.'}
            )

        # El año y el semestre no se repiten en la universidad, aunque el período esté desactivado.
        university = self.context['university']
        year = data.get('year', getattr(self.instance, 'year', None))
        term = data.get('term', getattr(self.instance, 'term', None))
        taken = AcademicPeriod.objects.filter(university=university, year=year, term=term)
        if self.instance is not None:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError('Esta universidad ya tiene un período con ese año y semestre.')
        return data

    def create(self, validated_data):
        validated_data['university'] = self.context['university']
        return super().create(validated_data)

    def get_status(self, period):
        """Estado según las fechas de hoy: 'inactive', 'finished', 'upcoming' o 'current'."""
        today = timezone.localdate()
        if not period.is_active:
            return 'inactive'
        if period.end_date < today:
            return 'finished'
        if period.start_date > today:
            return 'upcoming'
        return 'current'
