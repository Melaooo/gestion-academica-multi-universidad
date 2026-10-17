from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from accounts.models import User

from .models import UNIVERSITY_USER_ROLES
from .services import register_university_user, update_university_user


class UniversityUserSerializer(serializers.Serializer):
    """
    Usuario de una universidad: profesor, alumno, ayudante o corrector (E1-25 y E1-27).

    La contraseña inicial solo se recibe al registrar: no se cambia al editar. Al
    crear, necesita la universidad en el contexto: `context={'university': ...}`.
    """

    id = serializers.IntegerField(read_only=True)
    email = serializers.EmailField(label='correo')
    password = serializers.CharField(write_only=True, trim_whitespace=False, label='contraseña')
    full_name = serializers.CharField(max_length=200, label='nombre completo')
    nationality = serializers.CharField(max_length=100, label='nacionalidad')
    rut = serializers.CharField(max_length=20, label='RUT')
    address = serializers.CharField(max_length=255, label='dirección')
    roles = serializers.ListField(
        child=serializers.ChoiceField(choices=UNIVERSITY_USER_ROLES),
        allow_empty=False,
        label='roles',
    )
    is_active = serializers.BooleanField(read_only=True)

    def validate_roles(self, value):
        # Sin repetidos y en el orden en que se indicaron.
        return list(dict.fromkeys(value))

    def to_representation(self, user):
        profile = user.profile
        return {
            'id': user.pk,
            'email': user.email,
            'full_name': profile.full_name,
            'nationality': profile.nationality,
            'rut': profile.rut,
            'address': profile.address,
            'roles': sorted(assignment.role for assignment in user.role_assignments.all()),
            'is_active': user.is_active,
        }

    def create(self, validated_data):
        try:
            return register_university_user(self.context['university'], **validated_data)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error

    def update(self, user, validated_data):
        try:
            update_university_user(user, validated_data)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        # Los roles pueden haber cambiado: se vuelve a leer al usuario, sin lo ya cargado.
        return User.objects.select_related('profile').get(pk=user.pk)
