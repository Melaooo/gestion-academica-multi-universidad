from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers

from accounts.models import Role
from accounts.services import create_account, validate_email_change
from institutions.serializers import UniversityAdminSerializer

from .models import ACTIVE_NAME_TAKEN, PROGRAM_ACTIVE_NAME_TAKEN, Faculty, Program

PROGRAM_OUT_OF_SCOPE = 'La carrera no existe o no es de tu facultad.'
PROGRAM_NOT_AVAILABLE = 'La carrera está desactivada.'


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


class FacultyAdminSerializer(UniversityAdminSerializer):
    """
    Admin de Facultad (E1-20). La contraseña inicial solo se recibe.

    Hereda de UniversityAdminSerializer solo los campos (correo y contraseña) y la
    forma de validarlos; la cuenta que crea es distinta, con el rol Admin de
    Facultad en vez de Admin de Universidad. Al crear, necesita la facultad en el
    contexto: `context={'faculty': ...}`. La universidad es la de la facultad.
    """

    def create(self, validated_data):
        faculty = self.context['faculty']
        try:
            return create_account(
                validated_data['email'],
                faculty.university,
                Role.FACULTY_ADMIN,
                validated_data['password'],
                faculty=faculty,
            )
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error


class ProgramSerializer(serializers.ModelSerializer):
    """
    Carrera (E1-16, E1-17, E1-18).

    La facultad es de solo lectura para quien manda los datos: nunca se asigna
    desde el body, siempre viene del contexto (`context={'faculty': ...}`). Eso
    incluye al Admin de Universidad y al SuperAdmin, que sí indican en cuál
    facultad crear la carrera; la vista la resuelve antes y la pasa por el
    contexto igual que al Admin de Facultad, que nunca puede elegir otra que
    no sea la suya.
    """

    faculty = serializers.SerializerMethodField()

    class Meta:
        model = Program
        fields = ['id', 'name', 'is_active', 'faculty']
        read_only_fields = ['is_active']

    def get_faculty(self, program):
        return {'id': program.faculty_id, 'name': program.faculty.name, 'is_active': program.faculty.is_active}

    def validate_name(self, value):
        faculty = self.context['faculty']
        taken = Program.objects.filter(faculty=faculty, is_active=True, name__iexact=value)
        if self.instance is not None:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError(PROGRAM_ACTIVE_NAME_TAKEN)
        return value

    def create(self, validated_data):
        validated_data['faculty'] = self.context['faculty']
        return super().create(validated_data)


class ProgramAdminSerializer(UniversityAdminSerializer):
    """
    Admin de Carrera (E1-21). La contraseña inicial solo se recibe.

    Hereda de UniversityAdminSerializer solo los campos (correo y contraseña) y la
    forma de validarlos; la cuenta que crea lleva el rol Admin de Carrera y la
    carrera. Al crear, necesita la carrera en el contexto: `context={'program': ...}`.
    La universidad es la de su facultad.
    """

    def create(self, validated_data):
        program = self.context['program']
        try:
            return create_account(
                validated_data['email'],
                program.faculty.university,
                Role.PROGRAM_ADMIN,
                validated_data['password'],
                program=program,
            )
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error


class ProgramAdminAccountSerializer(serializers.Serializer):
    """
    Admin de Carrera tal como se consulta (E1-22): la cuenta, su estado y la carrera
    a la que está asociado. Se serializa a partir de su asignación de rol.
    """

    def to_representation(self, assignment):
        user, program = assignment.user, assignment.program
        return {
            'id': user.pk,
            'email': user.email,
            'is_active': user.is_active,
            'program': {
                'id': program.pk,
                'name': program.name,
                'is_active': program.is_active,
                'faculty': {'id': program.faculty_id, 'name': program.faculty.name},
            },
        }


class ProgramAdminUpdateSerializer(serializers.Serializer):
    """
    Datos que se editan de un Admin de Carrera (E1-23): su correo y su carrera.

    `program` es el id de la nueva carrera: tiene que estar entre las que ve quien
    edita (`context={'programs': ...}`), de la universidad del administrador y activa.
    La contraseña no se cambia desde aquí.
    """

    email = serializers.EmailField(required=False)
    program = serializers.IntegerField(required=False)

    def to_internal_value(self, data):
        # Si `program` falla, el correo igual se revisa para informar los dos errores juntos.
        try:
            return super().to_internal_value(data)
        except serializers.ValidationError as error:
            detail = dict(error.detail)
            email = data.get('email') if hasattr(data, 'get') else None
            if 'email' not in detail and isinstance(email, str):
                user = self.context['assignment'].user
                original = user.email
                detail.update(validate_email_change(user, email))
                user.email = original
            raise serializers.ValidationError(detail)

    def validate_program(self, value):
        assignment = self.context['assignment']
        program = self.context['programs'].filter(pk=value).first()
        if program is None:
            raise serializers.ValidationError(PROGRAM_OUT_OF_SCOPE)
        if program.faculty.university_id != assignment.user.university_id:
            raise serializers.ValidationError(PROGRAM_OUT_OF_SCOPE)
        # La carrera que ya tiene se acepta aunque esté desactivada: así se puede cambiar
        # solo el correo. Sólo las carreras nuevas tienen que estar activas.
        if program.pk != assignment.program_id and not (program.is_active and program.faculty.is_active):
            raise serializers.ValidationError(PROGRAM_NOT_AVAILABLE)
        return program

    def update(self, assignment, validated_data):
        user = assignment.user
        errors = {}
        if 'email' in validated_data:
            errors.update(validate_email_change(user, validated_data['email']))
        if errors:
            raise serializers.ValidationError(errors)
        with transaction.atomic():
            if 'email' in validated_data:
                user.save(update_fields=['email'])
            if 'program' in validated_data:
                assignment.program = validated_data['program']
                assignment.save()
        return assignment
