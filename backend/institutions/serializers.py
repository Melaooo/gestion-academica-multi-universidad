from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from accounts.models import Role, User
from accounts.services import create_account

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


class UniversityAdminSerializer(serializers.ModelSerializer):
    """
    Admin de Universidad (E1-07 y E1-08). La contraseña inicial solo se recibe.

    Al crear, necesita la universidad en el contexto: `context={'university': ...}`.
    """

    password = serializers.CharField(write_only=True, trim_whitespace=False, label='contraseña')

    class Meta:
        model = User
        fields = ['id', 'email', 'is_active', 'password']
        read_only_fields = ['is_active']
        # La unicidad del correo la revisa create_account, con su propio mensaje.
        extra_kwargs = {'email': {'validators': []}}

    def create(self, validated_data):
        try:
            return create_account(
                validated_data['email'],
                self.context['university'],
                Role.UNIVERSITY_ADMIN,
                validated_data['password'],
            )
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
