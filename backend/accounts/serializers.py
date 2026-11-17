from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers

from institutions.models import University

from .models import Role, User
from .services import create_account

UNIVERSITIES_REQUIRED = 'Elige al menos una universidad.'


class LoginSerializer(serializers.Serializer):
    email = serializers.CharField()
    password = serializers.CharField(trim_whitespace=False)


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(trim_whitespace=False)
    new_password = serializers.CharField(trim_whitespace=False)
    new_password_confirmation = serializers.CharField(trim_whitespace=False)


class DirectorioUniversitySerializer(serializers.ModelSerializer):
    class Meta:
        model = University
        fields = ['id', 'name', 'is_active']


class DirectorioSerializer(serializers.ModelSerializer):
    """
    Cuenta del Directorio que administra el SuperAdmin: correo, contraseña inicial y las
    universidades a las que tiene acceso (`User.directorio_universities`), al menos una.

    La contraseña solo se recibe. `universities` se recibe como una lista de ids y se
    responde con el id, el nombre y el estado de cada una. Una universidad desactivada no
    se puede agregar, pero una que ya tenía y se desactivó después se conserva al editar.
    """

    password = serializers.CharField(write_only=True, trim_whitespace=False, label='contraseña')
    universities = serializers.PrimaryKeyRelatedField(
        source='directorio_universities',
        many=True,
        write_only=True,
        allow_empty=False,
        queryset=University.objects.all(),
        error_messages={
            'empty': UNIVERSITIES_REQUIRED,
            'does_not_exist': 'La universidad no existe.',
        },
    )

    class Meta:
        model = User
        fields = ['id', 'email', 'is_active', 'password', 'universities']
        read_only_fields = ['is_active']
        # La unicidad del correo la revisa create_account, con su propio mensaje.
        extra_kwargs = {'email': {'validators': []}}

    def validate_universities(self, universities):
        current = set()
        if self.instance is not None:
            current = set(self.instance.directorio_universities.values_list('pk', flat=True))
        inactive = sorted({u.name for u in universities if not u.is_active and u.pk not in current})
        if inactive:
            raise serializers.ValidationError([f'{name} está desactivada.' for name in inactive])
        return universities

    def to_representation(self, user):
        data = super().to_representation(user)
        universities = sorted(user.directorio_universities.all(), key=lambda university: university.name)
        data['universities'] = DirectorioUniversitySerializer(universities, many=True).data
        return data

    @transaction.atomic
    def create(self, validated_data):
        try:
            user = create_account(validated_data['email'], None, Role.DIRECTORIO, validated_data['password'])
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        user.directorio_universities.set(validated_data['directorio_universities'])
        return user

    def update(self, user, validated_data):
        # Al editar solo cambian las universidades: la vista rechaza el correo y la contraseña.
        if 'directorio_universities' in validated_data:
            user.directorio_universities.set(validated_data['directorio_universities'])
        return user
