from django.utils import timezone
from rest_framework import serializers

from accounts.models import Role, User
from user_management.services import assignable_users

from .models import AcademicPeriod, Course, TeachingStaffMember

CODE_TAKEN = 'Ya existe un curso con esa sigla en esta carrera.'
STAFF_MEMBER_EXISTS = 'Este profesor ya está en la planta docente de esta carrera.'
NOT_AN_ACTIVE_PROFESSOR = 'Este usuario no es un profesor activo de la universidad.'
PROFESSOR_NOT_IN_STAFF = 'Este profesor no pertenece a la planta docente de la carrera.'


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


class CourseSerializer(serializers.ModelSerializer):
    """
    Curso (E2-05).

    La carrera es de solo lectura para quien manda los datos: nunca se asigna
    desde el body, siempre viene del contexto (`context={'program': ...}`). La
    vista la resuelve antes: el SuperAdmin indica en cuál crear el curso y el
    Admin de Carrera siempre usa la suya. La facultad y la universidad se
    muestran a partir de la carrera.
    """

    program = serializers.SerializerMethodField()
    faculty = serializers.SerializerMethodField()
    university = serializers.SerializerMethodField()

    class Meta:
        model = Course
        fields = ['id', 'code', 'name', 'is_active', 'program', 'faculty', 'university']
        read_only_fields = ['is_active']

    def get_program(self, course):
        return {'id': course.program_id, 'name': course.program.name}

    def get_faculty(self, course):
        faculty = course.program.faculty
        return {'id': faculty.id, 'name': faculty.name}

    def get_university(self, course):
        university = course.program.faculty.university
        return {'id': university.id, 'name': university.name}

    def validate_code(self, value):
        # Se normaliza antes de revisar la unicidad, igual que Course.save().
        normalized_value = value.upper()
        program = self.context['program']
        taken = Course.objects.filter(program=program, code=normalized_value)
        if self.instance is not None:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError(CODE_TAKEN)
        return normalized_value

    def create(self, validated_data):
        validated_data['program'] = self.context['program']
        return super().create(validated_data)


class TeachingStaffMemberSerializer(serializers.ModelSerializer):
    """
    Profesor de la planta docente de una carrera (E2-09).

    Se recibe solo `professor` (el id de un usuario). La carrera viene del contexto
    (`context={'program': ...}`), como en CourseSerializer: el Admin de Carrera
    nunca la elige.
    """

    professor = serializers.PrimaryKeyRelatedField(queryset=User.objects.all())

    class Meta:
        model = TeachingStaffMember
        fields = ['id', 'professor']

    def validate_professor(self, user):
        program = self.context['program']
        university = program.faculty.university
        if not assignable_users(university, Role.PROFESSOR).filter(pk=user.pk).exists():
            raise serializers.ValidationError(NOT_AN_ACTIVE_PROFESSOR)
        if TeachingStaffMember.objects.filter(program=program, professor=user).exists():
            raise serializers.ValidationError(STAFF_MEMBER_EXISTS)
        return user

    def create(self, validated_data):
        validated_data['program'] = self.context['program']
        return super().create(validated_data)

    def to_representation(self, member):
        return {'id': member.id, 'professor': professor_data(member.professor)}


def professor_data(user):
    """El profesor como lo muestran la planta y los candidatos: id, correo y nombre."""
    return {'id': user.pk, 'email': user.email, 'full_name': user.profile.full_name}


class SectionProfessorSerializer(serializers.Serializer):
    """
    Profesor responsable de una sección (E2-15).

    Se recibe solo `professor` (el id de un usuario). La carrera viene del contexto
    (`context={'program': ...}`), como en TeachingStaffMemberSerializer. No guarda
    nada: la vista asigna el profesor a la sección.
    """

    professor = serializers.PrimaryKeyRelatedField(queryset=User.objects.all())

    def validate_professor(self, user):
        program = self.context['program']
        # Debe estar en la planta docente de la carrera.
        if not program.teaching_staff.filter(professor=user).exists():
            raise serializers.ValidationError(PROFESSOR_NOT_IN_STAFF)
        # Y seguir siendo un profesor activo: la planta puede conservar a un exprofesor.
        university = program.faculty.university
        if not assignable_users(university, Role.PROFESSOR).filter(pk=user.pk).exists():
            raise serializers.ValidationError(NOT_AN_ACTIVE_PROFESSOR)
        return user
