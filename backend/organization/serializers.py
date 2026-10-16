from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from accounts.models import Role
from accounts.services import create_account
from institutions.serializers import UniversityAdminSerializer

from .models import ACTIVE_NAME_TAKEN, PROGRAM_ACTIVE_NAME_TAKEN, Faculty, Program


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
        return {'id': program.faculty_id, 'name': program.faculty.name}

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
