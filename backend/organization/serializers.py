from rest_framework import serializers

from .models import ACTIVE_NAME_TAKEN, Faculty


class FacultySerializer(serializers.ModelSerializer):
    """
    Facultad (E1-12, E1-13, E1-14).

    La universidad es de solo lectura para quien manda los datos: nunca se asigna
    desde el body, siempre viene del contexto (`context={'university': ...}`). Eso
    incluye al SuperAdmin: aunque él sí indica en cuál universidad crear la facultad,
    la vista la resuelve antes y la pasa por el contexto igual que al Admin de
    Universidad, que nunca puede elegir otra que no sea la suya.
    """

    university = serializers.SerializerMethodField()

    class Meta:
        model = Faculty
        fields = ['id', 'name', 'is_active', 'university']
        read_only_fields = ['is_active']

    def get_university(self, faculty):
        return {'id': faculty.university_id, 'name': faculty.university.name}

    def validate_name(self, value):
        university = self.context['university']
        taken = Faculty.objects.filter(university=university, is_active=True, name__iexact=value)
        if self.instance is not None:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError(ACTIVE_NAME_TAKEN)
        return value

    def create(self, validated_data):
        validated_data['university'] = self.context['university']
        return super().create(validated_data)
