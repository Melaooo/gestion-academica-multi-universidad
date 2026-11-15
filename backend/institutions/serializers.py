from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers

from accounts.models import Role, User
from accounts.services import create_account

from .models import ACTIVE_NAME_TAKEN, MIN_ATTENDANCE_OUT_OF_RANGE, University


class UniversitySerializer(serializers.ModelSerializer):
    """
    Universidad (E1-03 y E1-05), con su configuración de roles de apoyo (E1-09), su asistencia
    mínima, que usa la auditoría del curso (E7-03), y su paleta de colores (E1-30).

    Al cambiar el dominio cambia también el correo de todos sus usuarios: misma
    parte antes del arroba, con el dominio nuevo.
    """

    # Django arma estos mensajes con `%`: el «%» del texto va escapado como «%%».
    min_attendance = serializers.IntegerField(
        min_value=0,
        max_value=100,
        required=False,
        error_messages={
            'min_value': MIN_ATTENDANCE_OUT_OF_RANGE.replace('%', '%%'),
            'max_value': MIN_ATTENDANCE_OUT_OF_RANGE.replace('%', '%%'),
        },
    )

    class Meta:
        model = University
        fields = ['id', 'name', 'domain', 'is_active', 'uses_support_roles', 'min_attendance', 'palette']
        read_only_fields = ['is_active']
        # La unicidad del dominio se revisa en validate_domain, después de pasarlo a minúsculas.
        extra_kwargs = {'domain': {'validators': []}}

    def _other_universities(self):
        # Al editar, la universidad no choca consigo misma.
        if self.instance is None:
            return University.objects.all()
        return University.objects.exclude(pk=self.instance.pk)

    def validate_name(self, value):
        if self._other_universities().filter(is_active=True, name__iexact=value).exists():
            raise serializers.ValidationError(ACTIVE_NAME_TAKEN)
        return value

    def validate_domain(self, value):
        value = value.lower()
        University._meta.get_field('domain').run_validators(value)
        if self._other_universities().filter(domain=value).exists():
            raise serializers.ValidationError('Ya existe una universidad con este dominio.')
        if self.instance is not None and value != self.instance.domain:
            # Los correos de sus usuarios pasan a este dominio, así que no puede usarlo otra cuenta.
            if User.objects.exclude(university=self.instance).filter(email__endswith=f'@{value}').exists():
                raise serializers.ValidationError('Otras cuentas ya usan correos de este dominio.')
        return value

    @transaction.atomic
    def update(self, instance, validated_data):
        old_domain = instance.domain
        university = super().update(instance, validated_data)
        if university.domain != old_domain:
            for user in university.users.all():
                user.email = f'{user.email.rpartition("@")[0]}@{university.domain}'
                user.save(update_fields=['email'])
        return university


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
