from rest_framework import serializers

from .models import ACTIVE_NAME_TAKEN, University


class UniversitySerializer(serializers.ModelSerializer):
    class Meta:
        model = University
        fields = ['id', 'name', 'domain', 'is_active']
        read_only_fields = ['is_active']
        # La unicidad del dominio se revisa en validate_domain, después de pasarlo a minúsculas.
        extra_kwargs = {'domain': {'validators': []}}

    def validate_name(self, value):
        if University.objects.filter(is_active=True, name__iexact=value).exists():
            raise serializers.ValidationError(ACTIVE_NAME_TAKEN)
        return value

    def validate_domain(self, value):
        value = value.lower()
        University._meta.get_field('domain').run_validators(value)
        if University.objects.filter(domain=value).exists():
            raise serializers.ValidationError('Ya existe una universidad con este dominio.')
        return value
