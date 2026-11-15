from django.utils import timezone
from rest_framework import serializers

from accounts.models import Role, User
from grades.services import is_passing
from user_management.services import assignable_users

from .models import (
    AcademicPeriod,
    Course,
    MAX_SECTION_CAPACITY,
    Section,
    SectionSupportStaffMember,
    TeachingStaffMember,
)

CODE_TAKEN = 'Ya existe un curso con esa sigla en esta carrera.'
STAFF_MEMBER_EXISTS = 'Este profesor ya está en la planta docente de esta carrera.'
NOT_AN_ACTIVE_PROFESSOR = 'Este usuario no es un profesor activo de la universidad.'
PROFESSOR_NOT_IN_STAFF = 'Este profesor no pertenece a la planta docente de la carrera.'
# Máximo de secciones que se crean de una vez para un curso (E2-11). Evita que un
# error de tipeo cree cientos de secciones; los cupos tienen su máximo en el modelo.
MAX_SECTIONS_PER_COURSE = 20
PERIOD_NOT_FOUND = 'El período académico no existe.'
PERIOD_INACTIVE = 'El período académico está desactivado.'
STUDENT_ALREADY_ENROLLED = 'Este alumno ya está inscrito en esta sección.'
SUPPORT_USER_NOT_ACTIVE = {
    SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT: 'Este usuario no es un ayudante activo de la universidad.',
    SectionSupportStaffMember.SupportRole.GRADER: 'Este usuario no es un corrector activo de la universidad.',
}
SUPPORT_ALREADY_ASSIGNED = 'Este usuario ya tiene ese rol de apoyo en esta sección.'
CAPACITY_BELOW_ENROLLED = 'Los cupos no pueden ser menos que los alumnos inscritos ({count}).'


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
    # Si las actas de sus secciones ya se cerraron (E7-05 y E7-11): se calcula con la fecha de cierre de notas.
    grades_closed = serializers.BooleanField(read_only=True)

    class Meta:
        model = AcademicPeriod
        fields = [
            'id', 'code', 'year', 'term', 'start_date', 'end_date', 'grades_deadline',
            'is_active', 'university', 'status', 'grades_closed',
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
        return {'id': member.id, 'professor': user_data(member.professor)}


def user_data(user):
    """
    Un usuario como lo muestran la planta, los candidatos y las inscripciones: id, correo y nombre.
    Las cuentas de administración, como la del Admin de Facultad que resuelve una excepción, no
    tienen perfil: su nombre sale como null, y la pantalla muestra el correo.
    """
    profile = getattr(user, 'profile', None)
    return {'id': user.pk, 'email': user.email, 'full_name': profile.full_name if profile else None}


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


class NewSectionsSerializer(serializers.Serializer):
    """
    Petición de crear las secciones de un curso en un período (E2-11): el período,
    cuántas secciones y cuántos cupos tiene cada una.

    Solo valida, no guarda: la vista crea las secciones con create_sections. La
    carrera llega en el contexto (`context={'program': ...}`), igual que en
    CourseSerializer, y el período se busca solo entre los de su universidad, así
    que uno de otra universidad responde que no existe. Hace las revisiones que
    Section.clean() haría y que DRF y bulk_create no ejecutan: el período activo y
    de la misma universidad. En `validated_data`, `academic_period` queda como el
    objeto período, no como su id.
    """

    section_count = serializers.IntegerField(min_value=1, max_value=MAX_SECTIONS_PER_COURSE)
    capacity = serializers.IntegerField(min_value=1, max_value=MAX_SECTION_CAPACITY)
    academic_period = serializers.IntegerField()

    def validate_academic_period(self, value):
        university = self.context['program'].faculty.university
        try:
            period = AcademicPeriod.objects.get(pk=value, university=university)
        except AcademicPeriod.DoesNotExist:
            raise serializers.ValidationError(PERIOD_NOT_FOUND) from None
        if not period.is_active:
            raise serializers.ValidationError(PERIOD_INACTIVE)
        return period


class SectionSerializer(serializers.ModelSerializer):
    """
    Sección de un curso, para mostrarla (E2-11): número, cupos, estado, su
    período, con el código y las fechas que usa el detalle del curso, y el
    profesor asignado (E2-12, E2-15), o null si todavía no tiene. Quien la use
    debe traer el período y el profesor con su perfil en la misma consulta
    (select_related), para no hacer una por cada sección.
    """

    academic_period = serializers.SerializerMethodField()
    professor = serializers.SerializerMethodField()

    class Meta:
        model = Section
        fields = ['id', 'number', 'capacity', 'is_active', 'academic_period', 'professor']

    def get_academic_period(self, section):
        academic_period = section.academic_period
        return {
            'id': academic_period.id,
            'code': academic_period.code,
            'start_date': academic_period.start_date,
            'end_date': academic_period.end_date,
        }

    def get_professor(self, section):
        if section.professor is None:
            return None
        return user_data(section.professor)


class SectionListSerializer(SectionSerializer):
    """
    Sección para la lista de secciones de la carrera (E2-12).

    Además de lo que muestra el detalle del curso, trae el curso de cada sección,
    con su estado para avisar si está desactivado, y la carrera y la universidad,
    que el SuperAdmin ve en columnas aparte. El detalle del curso sigue usando
    SectionSerializer, porque ahí el curso ya se conoce.
    """

    course = serializers.SerializerMethodField()
    program = serializers.SerializerMethodField()
    university = serializers.SerializerMethodField()

    class Meta(SectionSerializer.Meta):
        fields = SectionSerializer.Meta.fields + ['course', 'program', 'university']

    def get_course(self, section):
        course = section.course
        return {
            'id': course.id,
            'code': course.code,
            'name': course.name,
            'is_active': course.is_active,
        }

    def get_program(self, section):
        program = section.course.program
        return {'id': program.id, 'name': program.name}

    def get_university(self, section):
        university = section.course.program.faculty.university
        return {'id': university.id, 'name': university.name}


class SectionCapacitySerializer(SectionSerializer):
    """
    Cupos de una sección, al editarla o al agregarla al final de su curso (E2-13).

    Solo se escriben los cupos. El número, el estado, el período y el profesor son
    de solo lectura y el curso no es un campo, así que si llegan en el body se
    ignoran: al agregar, la vista los entrega en save(). Al editar no se aceptan
    menos cupos que alumnos inscritos vigentes. Responde la sección igual que
    SectionSerializer, la forma que trae cada sección en el detalle del curso.
    """

    capacity = serializers.IntegerField(min_value=1, max_value=MAX_SECTION_CAPACITY)

    class Meta(SectionSerializer.Meta):
        read_only_fields = ['number', 'is_active']

    def validate_capacity(self, value):
        # Una sección nueva todavía no tiene inscritos.
        if self.instance is None:
            return value
        enrolled = self.instance.enrollments.filter(is_active=True).count()
        if value < enrolled:
            raise serializers.ValidationError(CAPACITY_BELOW_ENROLLED.format(count=enrolled))
        return value


class CourseDetailSerializer(CourseSerializer):
    """
    Curso con sus secciones (E2-11), para el detalle y la respuesta al crearlo.

    La lista de cursos (E2-06) sigue usando CourseSerializer, sin secciones, para
    no traer las de cada curso. Las secciones y sus períodos se leen en una sola
    consulta, ordenadas como indica Section.Meta.
    """

    sections = serializers.SerializerMethodField()

    class Meta(CourseSerializer.Meta):
        fields = CourseSerializer.Meta.fields + ['sections']

    def get_sections(self, course):
        sections = course.sections.select_related('academic_period', 'professor__profile')
        return SectionSerializer(sections, many=True).data


class CourseUpdateSerializer(CourseSerializer):
    """
    Edición de un curso (E2-07): solo cambia el nombre.

    La sigla identifica al curso y queda de solo lectura, igual que la carrera:
    si llegan en el body, se ignoran. El estado se cambia con los endpoints de
    activar y desactivar (E2-08), no editando.
    """

    class Meta(CourseSerializer.Meta):
        read_only_fields = ['is_active', 'code']


class EnrollmentSerializer(serializers.Serializer):
    """
    Alumno inscrito en una sección (E2-16). Se recibe solo `student` (el id de un usuario).
    La sección viene del contexto (`context={'section': ...}`): el Admin de Carrera
    nunca la elige en el cuerpo.
    """

    student = serializers.PrimaryKeyRelatedField(queryset=User.objects.all())

    def validate_student(self, user):
        section = self.context['section']
        university = section.academic_period.university
        # Solo alumnos registrados de la universidad y con la cuenta activa.
        if not assignable_users(university, Role.STUDENT).filter(pk=user.pk).exists():
            raise serializers.ValidationError('Este usuario no es un alumno activo de la universidad.')
        return user


def my_section_data(section):
    """
    Una sección del profesor (E2-20): el curso, el período y la universidad y carrera donde
    la tiene asignada. `student_count` lo anota la vista con las inscripciones activas.
    """
    program = section.course.program
    return {
        'id': section.pk,
        'number': section.number,
        'is_active': section.is_active,
        'student_count': section.student_count,
        'course': {'id': section.course_id, 'code': section.course.code, 'name': section.course.name},
        'period': {'id': section.academic_period_id, 'code': section.academic_period.code},
        'program': {'id': program.pk, 'name': program.name},
        'faculty': {'id': program.faculty_id, 'name': program.faculty.name},
        'university': {'id': program.faculty.university_id, 'name': program.faculty.university.name},
    }


def history_period_data(period):
    """El período de una fila del historial (E9-01)."""
    return {'id': period.pk, 'code': period.code, 'year': period.year, 'term': period.term}


def history_section_data(section, final):
    """
    Una sección cursada: el curso, el número de sección (E9-01) y su nota final (E9-02).

    `final` es `(promedio, evaluado)` de `final_averages`. `final_average` sale como texto ('5.50'),
    igual que las notas del resto de la API, o null; `passed` sale null si no hay nota.
    `evaluated_weight` es el porcentaje de la sección que entró al promedio (como en el libro de
    notas, E6-07): menos de 100 quiere decir que falta una evaluación y la nota es parcial. Sale null
    si no hay nota final.

    Aprobar se decide aquí, en el backend, con `is_passing` (grades/services.py): el historial y
    los reportes usan la misma regla (4,0 con el promedio redondeado a 1 decimal) y el front no
    repite la regla.
    """
    average, evaluated = final
    return {
        'id': section.pk,
        'number': section.number,
        'course': {'id': section.course_id, 'code': section.course.code, 'name': section.course.name},
        'final_average': None if average is None else str(average),
        'passed': None if average is None else is_passing(average),
        'evaluated_weight': None if average is None else str(evaluated),
    }


def group_by_period(enrollments, finals):
    """
    Agrupa las inscripciones por período: [{'period': {...}, 'sections': [{...}, ...]}, ...].

    Se apoya en que `enrollments` llega ordenado por período (lo hace student_history);
    con otro orden quedarían períodos repetidos. `finals` es `{id de la inscripción: (promedio, evaluado)}`
    (lo que entrega `final_averages`).
    """
    periods = []
    for enrollment in enrollments:
        period = enrollment.section.academic_period
        if not periods or periods[-1]['period']['id'] != period.id:
            periods.append({'period': history_period_data(period), 'sections': []})
        periods[-1]['sections'].append(history_section_data(enrollment.section, finals[enrollment.pk]))
    return periods


def support_data(member):
    """Un ayudante o corrector asignado a una sección (E2-18): la asignación, su rol y el usuario."""
    return {'id': member.pk, 'role': member.role, 'user': user_data(member.user)}


class SectionSupportSerializer(serializers.Serializer):
    """
    Ayudante o corrector que el profesor asigna a su sección (E2-18). Se reciben `user` (el id
    de un usuario) y `role` (`teaching_assistant` o `grader`). La sección viene del contexto
    (`context={'section': ...}`). No guarda nada: la vista crea la asignación.
    """

    user = serializers.PrimaryKeyRelatedField(queryset=User.objects.all())
    role = serializers.ChoiceField(choices=SectionSupportStaffMember.SupportRole.choices)

    def validate(self, attrs):
        section = self.context['section']
        user, role = attrs['user'], attrs['role']
        # Solo usuarios registrados de la universidad, con la cuenta activa y ese rol de apoyo.
        university = section.academic_period.university
        if not assignable_users(university, role).filter(pk=user.pk).exists():
            raise serializers.ValidationError({'user': [SUPPORT_USER_NOT_ACTIVE[role]]})
        if section.support_staff.filter(user=user, role=role).exists():
            raise serializers.ValidationError({'user': [SUPPORT_ALREADY_ASSIGNED]})
        return attrs
