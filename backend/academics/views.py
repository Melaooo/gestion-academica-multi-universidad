from django.db import IntegrityError, transaction
from django.db.models import Count, Max, ProtectedError, Q, RestrictedError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university
from organization.models import Program
from organization.permissions import IsProgramAdmin
from organization.views import _get_or_404, _target_university
from user_management.services import SUPPORT_ROLES_DISABLED, assignable_users

from .models import AcademicPeriod, Course, Enrollment, Section, SectionSupportStaffMember
from .serializers import (
    AcademicPeriodSerializer,
    CourseDetailSerializer,
    CourseSerializer,
    CourseUpdateSerializer,
    EnrollmentSerializer,
    MAX_SECTIONS_PER_COURSE,
    NewSectionsSerializer,
    PERIOD_INACTIVE,
    PERIOD_NOT_FOUND,
    STAFF_MEMBER_EXISTS,
    STUDENT_ALREADY_ENROLLED,
    SectionCapacitySerializer,
    SectionListSerializer,
    SUPPORT_ALREADY_ASSIGNED,
    SectionProfessorSerializer,
    SectionSerializer,
    SectionSupportSerializer,
    TeachingStaffMemberSerializer,
    group_by_period,
    my_section_data,
    support_data,
    user_data,
)
from .services import create_sections, final_averages, student_history

# Mismos mensajes que organization: lo desactivado no admite nuevas operaciones.
UNIVERSITY_INACTIVE = 'La universidad está desactivada.'
FACULTY_INACTIVE = 'La facultad está desactivada.'
PROGRAM_INACTIVE = 'La carrera está desactivada.'
PROGRAM_NOT_FOUND = 'La carrera no existe.'
PERIOD_HAS_SECTIONS = 'No se puede cambiar el año ni el semestre de un período con secciones.'
COURSE_NOT_FOUND = 'El curso no existe.'
COURSE_INACTIVE = 'El curso está desactivado.'
COURSE_STILL_ACTIVE = 'Primero hay que desactivar el curso.'
COURSE_HAS_DATA = 'El curso tiene datos asociados; no se puede eliminar.'
STAFF_MEMBER_NOT_FOUND = 'El profesor no está en la planta docente.'
SECTION_NOT_FOUND = 'La sección no existe.'
SECTION_INACTIVE = 'La sección está desactivada.'
ENROLLMENT_NOT_FOUND = 'La inscripción no existe.'
SECTION_WITHOUT_PROFESSOR = 'La sección no tiene profesor: asígnale uno en vez de traspasarla.'
SAME_PROFESSOR = 'La sección ya está a cargo de este profesor.'
NOT_AN_INTEGER = 'Debe ser un número entero.'
SUPPORT_MEMBER_NOT_FOUND = 'El ayudante o corrector no está asignado a la sección.'
COURSE_WITHOUT_FIRST_SECTION = 'El curso no tiene sección 1: no se sabe en qué período agregar la sección.'
SECTION_LIMIT_REACHED = f'El curso ya tiene el máximo de {MAX_SECTIONS_PER_COURSE} secciones en este período.'
SECTION_ADDED_AT_THE_SAME_TIME = 'Se agregó otra sección al mismo tiempo; vuelve a intentarlo.'
SECTION_ACTIVE = 'Primero hay que desactivar la sección.'
SECTION_NOT_LAST = 'Solo se puede eliminar la última sección del curso (la {}).'
SECTION_HAS_DATA = 'La sección tiene datos asociados; no se puede eliminar.'


class CanViewOrCreatePeriods(BasePermission):
    """
    Consultar los períodos: el Admin de Universidad y el Admin de Carrera, que los necesita
    para crear secciones (E2-11). Crearlos: solo el Admin de Universidad.
    """

    def has_permission(self, request, view):
        if request.method == 'GET':
            return HasRole(Role.UNIVERSITY_ADMIN, Role.PROGRAM_ADMIN)().has_permission(request, view)
        return HasRole(Role.UNIVERSITY_ADMIN)().has_permission(request, view)


@api_view(['GET', 'POST'])
@permission_classes([CanViewOrCreatePeriods])
def periods(request):
    """
    Lista los períodos (E2-02) o crea uno nuevo (E2-01). El SuperAdmin ve y opera sobre todos.
    El Admin de Universidad ve y crea solo en la suya; el Admin de Carrera solo ve los de su
    universidad, para elegir dónde crear las secciones (E2-11).
    """
    if request.method == 'GET':
        visible = filter_by_university(AcademicPeriod.objects.select_related('university'), request.user)
        return Response(AcademicPeriodSerializer(visible, many=True).data)

    # El Admin de Universidad usa la suya; el SuperAdmin indica 'university' en el JSON.
    university = _target_university(request)

    if not university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = AcademicPeriodSerializer(data=request.data, context={'university': university})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def period_detail(request, pk):
    """Muestra un período (E2-02), edita sus fechas (E2-03) o lo elimina si está desactivado (E2-04)."""
    visible = filter_by_university(AcademicPeriod.objects.select_related('university'), request.user)
    period = _get_or_404(visible, PERIOD_NOT_FOUND, pk=pk)

    if request.method == 'GET':
        return Response(AcademicPeriodSerializer(period).data)

    if request.method == 'DELETE':
        if period.is_active:
            return Response(
                {'detail': 'Primero hay que desactivar el período académico.'},
                status=status.HTTP_409_CONFLICT,
            )
        try:
            period.delete()
        except (ProtectedError, RestrictedError):
            return Response(
                {'detail': 'El período académico tiene secciones; no se puede eliminar.'},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    if not period.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Igual que las facultades: un período desactivado no se edita.
    if not period.is_active:
        return Response({'detail': PERIOD_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = AcademicPeriodSerializer(
        period, data=request.data, partial=True, context={'university': period.university}
    )
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    changes_term = data.get('year', period.year) != period.year or data.get('term', period.term) != period.term
    if changes_term and period.sections.exists():
        return Response({'detail': PERIOD_HAS_SECTIONS}, status=status.HTTP_409_CONFLICT)
    # En una transacción: lo que reacciona al guardar el período (sus señales, como la de las
    # excepciones cuando se reabre el acta) queda en la misma, y si falla, el período no cambia.
    with transaction.atomic():
        serializer.save()
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def deactivate_period(request, pk):
    """Desactiva un período: deja de estar disponible para crear secciones (E2-04)."""
    visible = filter_by_university(AcademicPeriod.objects.select_related('university'), request.user)
    period = _get_or_404(visible, PERIOD_NOT_FOUND, pk=pk)
    period.is_active = False
    period.save(update_fields=['is_active'])
    return Response(AcademicPeriodSerializer(period).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def activate_period(request, pk):
    """Reactiva un período desactivado (E2-04)."""
    visible = filter_by_university(AcademicPeriod.objects.select_related('university'), request.user)
    period = _get_or_404(visible, PERIOD_NOT_FOUND, pk=pk)
    if not period.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    period.is_active = True
    period.save(update_fields=['is_active'])
    return Response(AcademicPeriodSerializer(period).data)


def _own_program(user):
    """La carrera que administra el Admin de Carrera (E1-21), con su facultad y universidad."""
    assignment = (
        user.role_assignments.filter(role=Role.PROGRAM_ADMIN)
        .select_related('program__faculty__university')
        .first()
    )
    return assignment.program


def _target_program(request):
    # El Admin de Carrera crea siempre en su carrera: se ignora `program` si lo envía.
    # El SuperAdmin no tiene carrera propia, así que indica en cuál crear el curso.
    if not request.user.has_role(Role.SUPERADMIN):
        return _own_program(request.user)
    program_id = request.data.get('program')
    if not program_id:
        raise ValidationError({'program': ['Este campo es obligatorio para el SuperAdmin.']})
    try:
        program_id = int(program_id)
    except (TypeError, ValueError):
        raise ValidationError({'program': [NOT_AN_INTEGER]})
    return _get_or_404(Program.objects.select_related('faculty__university'), PROGRAM_NOT_FOUND, pk=program_id)


def _visible_courses(request):
    """Los cursos que puede ver quien pide: todos el SuperAdmin; los de su carrera el Admin de Carrera."""
    courses = Course.objects.select_related('program__faculty__university')
    if request.user.has_role(Role.SUPERADMIN):
        return courses
    return courses.filter(program=_own_program(request.user))


def _visible_sections(request):
    """
    Las secciones que puede ver quien pide (E2-12): todas el SuperAdmin; las de los cursos
    de su carrera el Admin de Carrera. Trae en la misma consulta lo que muestra la lista.
    """
    sections = Section.objects.select_related(
        'course__program__faculty__university',
        'academic_period',
        'professor__profile',
    )
    if request.user.has_role(Role.SUPERADMIN):
        return sections
    return sections.filter(course__program=_own_program(request.user))


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def courses(request):
    """
    Lista los cursos (E2-06) o crea uno nuevo (E2-05). El SuperAdmin ve todos y,
    al crear, indica la carrera; el Admin de Carrera ve y crea solo en la suya.

    Al crear un curso se crean también sus secciones, numeradas desde 1, en un
    período de la universidad de la carrera (E2-11). Se validan el curso y las
    secciones a la vez, para responder todos los errores juntos, y se guardan en
    una sola transacción: si algo falla, no queda ni el curso ni sus secciones.
    Responde el curso con sus secciones.
    """
    if request.method == 'GET':
        return Response(CourseSerializer(_visible_courses(request), many=True).data)

    # Una universidad, facultad o carrera desactivada no admite cursos nuevos.
    program = _target_program(request)
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.is_active:
        return Response({'detail': PROGRAM_INACTIVE}, status=status.HTTP_409_CONFLICT)
    course_serializer = CourseSerializer(data=request.data, context={'program': program})
    section_serializer = NewSectionsSerializer(data=request.data, context={'program': program})
    errors = {}
    if not course_serializer.is_valid():
        errors.update(course_serializer.errors)
    if not section_serializer.is_valid():
        errors.update(section_serializer.errors)
    if errors:
        raise ValidationError(errors)
    with transaction.atomic():
        course = course_serializer.save()
        create_sections(
            course,
            section_serializer.validated_data['academic_period'],
            section_serializer.validated_data['section_count'],
            section_serializer.validated_data['capacity'],
        )
    return Response(CourseDetailSerializer(course).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def course_detail(request, pk):
    """
    Muestra un curso con sus secciones (E2-05, E2-11), edita su nombre (E2-07) o lo
    elimina (E2-08). Solo se elimina si está desactivado y no tiene secciones ni syllabus.
    """
    course = _get_or_404(_visible_courses(request), COURSE_NOT_FOUND, pk=pk)

    if request.method == 'GET':
        return Response(CourseDetailSerializer(course).data)
    if request.method == 'PATCH':
        return _edit_course(request, course)

    if course.is_active:
        return Response({'detail': COURSE_STILL_ACTIVE}, status=status.HTTP_409_CONFLICT)
    try:
        course.delete()
    except (ProtectedError, RestrictedError):
        return Response({'detail': COURSE_HAS_DATA}, status=status.HTTP_409_CONFLICT)
    return Response(status=status.HTTP_204_NO_CONTENT)


def _edit_course(request, course):
    """Edita el nombre de un curso (E2-07); no se puede si él o algo sobre él está desactivado."""
    program = course.program
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.is_active:
        return Response({'detail': PROGRAM_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Igual que con las carreras: un curso desactivado no se edita.
    if not course.is_active:
        return Response({'detail': COURSE_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Sin contexto: la sigla y la carrera son de solo lectura, así que nadie lo usa.
    serializer = CourseUpdateSerializer(course, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    course = serializer.save()
    return Response(CourseDetailSerializer(course).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def deactivate_course(request, pk):
    """Desactiva un curso: no admite secciones nuevas, pero las suyas siguen activas (E2-08)."""
    course = _get_or_404(_visible_courses(request), COURSE_NOT_FOUND, pk=pk)
    course.is_active = False
    course.save(update_fields=['is_active'])
    return Response(CourseDetailSerializer(course).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def activate_course(request, pk):
    """Reactiva un curso, si su universidad, su facultad y su carrera están activas (E2-08)."""
    course = _get_or_404(_visible_courses(request), COURSE_NOT_FOUND, pk=pk)
    program = course.program
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.is_active:
        return Response({'detail': PROGRAM_INACTIVE}, status=status.HTTP_409_CONFLICT)
    course.is_active = True
    course.save(update_fields=['is_active'])
    return Response(CourseDetailSerializer(course).data)


@api_view(['GET', 'POST'])
@permission_classes([IsProgramAdmin])
def my_program_staff(request):
    """Lista la planta docente de la carrera del Admin de Carrera o le agrega un profesor (E2-09)."""
    program = _own_program(request.user)

    if request.method == 'GET':
        staff = program.teaching_staff.select_related('professor__profile')
        return Response(TeachingStaffMemberSerializer(staff, many=True).data)

    serializer = TeachingStaffMemberSerializer(data=request.data, context={'program': program})
    serializer.is_valid(raise_exception=True)
    try:
        with transaction.atomic():
            serializer.save()
    except IntegrityError as error:
        # Otro Admin agregó al mismo profesor al mismo tiempo y la restricción de
        # profesor único por carrera detuvo el segundo insert.
        raise ValidationError({'professor': [STAFF_MEMBER_EXISTS]}) from error
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsProgramAdmin])
def my_program_staff_candidates(request):
    """Profesores de la universidad que se pueden agregar a la planta (E2-09)."""
    program = _own_program(request.user)
    candidates = assignable_users(program.faculty.university, Role.PROFESSOR).exclude(
        teaching_staff__program=program
    )
    return Response([user_data(user) for user in candidates])


@api_view(['DELETE'])
@permission_classes([IsProgramAdmin])
def my_program_staff_member(request, pk):
    """Quita un profesor de la planta (E2-10). No toca su cuenta ni sus secciones ya asignadas."""
    program = _own_program(request.user)
    member = _get_or_404(program.teaching_staff.all(), STAFF_MEMBER_NOT_FOUND, pk=pk)
    member.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def sections(request):
    """
    Lista las secciones de la carrera (E2-12), con su curso, período y profesor. El SuperAdmin
    ve las de todas las carreras. Se puede filtrar por un período con `?academic_period=<id>`:
    un id que no es un número entero responde 400, y uno de otra universidad, una lista vacía.
    El orden es el de Section.Meta: período, curso y número.

    El POST agrega una sección al final de un curso (E2-13); ver _add_section.
    """
    if request.method == 'POST':
        return _add_section(request)

    sections = _visible_sections(request)
    param = request.query_params.get('academic_period')
    if param is not None:
        try:
            period_id = int(param)
        except (TypeError, ValueError):
            raise ValidationError({'academic_period': [NOT_AN_INTEGER]})
        sections = sections.filter(academic_period_id=period_id)
    return Response(SectionListSerializer(sections, many=True).data)


def _target_course(request):
    # El curso viene en el body y se busca solo entre los visibles: uno de otra carrera
    # responde lo mismo que uno que no existe, como un período de otra universidad.
    course_id = request.data.get('course')
    if course_id in (None, ''):
        raise ValidationError({'course': ['Este campo es obligatorio.']})
    try:
        course_id = int(course_id)
    except (TypeError, ValueError):
        raise ValidationError({'course': [NOT_AN_INTEGER]})
    try:
        return _visible_courses(request).get(pk=course_id)
    except Course.DoesNotExist:
        raise ValidationError({'course': [COURSE_NOT_FOUND]}) from None


def _add_section(request):
    """
    Agrega una sección al final de un curso (E2-13), con los cupos del body.

    El número nunca se elige: las secciones van de 1 a n sin huecos, así que la nueva
    queda con el siguiente al mayor. Va en el período de la sección 1 y sin profesor.
    No se puede si están desactivados la universidad, la facultad, la carrera, el
    curso o ese período (409), ni si el curso ya tiene MAX_SECTIONS_PER_COURSE
    secciones en el período (400). Responde la sección con 201.
    """
    course = _target_course(request)
    program = course.program
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.is_active:
        return Response({'detail': PROGRAM_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not course.is_active:
        return Response({'detail': COURSE_INACTIVE}, status=status.HTTP_409_CONFLICT)
    first_section = course.sections.select_related('academic_period').filter(number=1).first()
    if first_section is None:
        return Response({'detail': COURSE_WITHOUT_FIRST_SECTION}, status=status.HTTP_409_CONFLICT)
    period = first_section.academic_period
    if not period.is_active:
        return Response({'detail': PERIOD_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = SectionCapacitySerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    last_number = course.sections.filter(academic_period=period).aggregate(Max('number'))['number__max']
    if last_number >= MAX_SECTIONS_PER_COURSE:
        raise ValidationError({'course': [SECTION_LIMIT_REACHED]})
    try:
        with transaction.atomic():
            serializer.save(course=course, academic_period=period, number=last_number + 1)
    except IntegrityError:
        # Otra petición se llevó el mismo número y la restricción única detuvo esta.
        return Response({'detail': SECTION_ADDED_AT_THE_SAME_TIME}, status=status.HTTP_409_CONFLICT)
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def section_detail(request, pk):
    """
    Edita los cupos de una sección de la carrera (E2-13) o la elimina (E2-14); el
    SuperAdmin, de cualquiera. Una sección de otra carrera responde 404.

    Para eliminarla, primero hay que desactivarla, y debe ser la última de su curso
    y período: así las secciones siguen de 1 a n sin huecos, y la 1 solo se elimina
    cuando es la única. Con inscripciones (también de alumnos desinscritos),
    ayudantes o estructura de syllabus responde 409; un profesor asignado no lo impide.
    """
    section = _get_or_404(_visible_sections(request), SECTION_NOT_FOUND, pk=pk)
    if request.method == 'PATCH':
        return _edit_section(request, section)

    if section.is_active:
        return Response({'detail': SECTION_ACTIVE}, status=status.HTTP_409_CONFLICT)
    last_number = Section.objects.filter(
        course=section.course, academic_period=section.academic_period
    ).aggregate(Max('number'))['number__max']
    if section.number < last_number:
        return Response({'detail': SECTION_NOT_LAST.format(last_number)}, status=status.HTTP_409_CONFLICT)
    try:
        section.delete()
    except (ProtectedError, RestrictedError):
        return Response({'detail': SECTION_HAS_DATA}, status=status.HTTP_409_CONFLICT)
    return Response(status=status.HTTP_204_NO_CONTENT)


def _edit_section(request, section):
    """
    Edita los cupos de la sección (E2-13). El número, el curso, el período y el
    profesor no se editan aquí (el profesor tiene E2-15 y E2-22): si llegan, se ignoran.
    Cambiar los cupos no toca las inscripciones, los ayudantes ni la estructura de la
    sección. Responde la sección como la trae el detalle del curso.
    """
    program = section.course.program
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.is_active:
        return Response({'detail': PROGRAM_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Si lo desactivado es el curso o el período, la sección sigue activa y se puede
    # editar, igual que al asignar el profesor o inscribir (Section.clean).
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = SectionCapacitySerializer(section, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def deactivate_section(request, pk):
    """
    Desactiva una sección (E2-14): deja de admitir profesor, traspasos, inscripciones,
    ayudantes, cambios de cupos y de syllabus. No toca las otras secciones ni el curso.
    """
    section = _get_or_404(_visible_sections(request), SECTION_NOT_FOUND, pk=pk)
    section.is_active = False
    section.save(update_fields=['is_active'])
    return Response(SectionSerializer(section).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def activate_section(request, pk):
    """
    Reactiva una sección desactivada (E2-14), si no lo están su universidad, su facultad
    ni su carrera (409). Con el curso o el período desactivados sí se puede, igual que editarla.
    """
    section = _get_or_404(_visible_sections(request), SECTION_NOT_FOUND, pk=pk)
    program = section.course.program
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.is_active:
        return Response({'detail': PROGRAM_INACTIVE}, status=status.HTTP_409_CONFLICT)
    section.is_active = True
    section.save(update_fields=['is_active'])
    return Response(SectionSerializer(section).data)


@api_view(['PUT'])
@permission_classes([IsProgramAdmin])
def section_professor(request, pk):
    """Asigna (o reemplaza) el profesor responsable de una sección de la carrera (E2-15)."""
    program = _own_program(request.user)
    sections = Section.objects.filter(course__program=program)
    section = _get_or_404(sections, SECTION_NOT_FOUND, pk=pk)

    # Una sección desactivada no admite nuevas asignaciones (409). Si lo desactivado es su
    # curso o su período, la sección sigue activa y se puede seguir editando (Section.clean).
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = SectionProfessorSerializer(data=request.data, context={'program': program})
    serializer.is_valid(raise_exception=True)

    section.professor = serializer.validated_data['professor']
    section.save(update_fields=['professor'])
    return Response({'id': section.pk, 'professor': user_data(section.professor)})


@api_view(['POST'])
@permission_classes([IsProgramAdmin])
def transfer_section(request, pk):
    """
    Traspasa una sección de la carrera a otro profesor de la planta docente (E2-22).

    Solo cambia el profesor responsable. El syllabus, la estructura, las inscripciones y
    el resto de lo registrado pertenecen a la sección, no al profesor, así que el nuevo
    profesor sigue con ellos; el anterior deja de verla como suya y de poder modificarla.
    A diferencia de asignar (E2-15), exige que la sección ya tenga profesor y que sea otro.
    """
    program = _own_program(request.user)
    sections = Section.objects.filter(course__program=program).select_related('professor__profile')
    section = _get_or_404(sections, SECTION_NOT_FOUND, pk=pk)

    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if section.professor is None:
        return Response({'detail': SECTION_WITHOUT_PROFESSOR}, status=status.HTTP_409_CONFLICT)

    serializer = SectionProfessorSerializer(data=request.data, context={'program': program})
    serializer.is_valid(raise_exception=True)
    new_professor = serializer.validated_data['professor']
    previous_professor = section.professor
    if new_professor.pk == previous_professor.pk:
        raise ValidationError({'professor': [SAME_PROFESSOR]})

    section.professor = new_professor
    section.save(update_fields=['professor'])
    return Response(
        {
            'id': section.pk,
            'professor': user_data(new_professor),
            'previous_professor': user_data(previous_professor),
        }
    )


@api_view(['GET', 'POST'])
@permission_classes([IsProgramAdmin])
def section_students(request, pk):
    """
    Lista los alumnos inscritos en una sección de la carrera o inscribe a uno (E2-16).

    El POST responde 201 tanto si crea la inscripción como si reactiva la de un alumno
    desinscrito, y 400 si ya estaba inscrito. En una sección desactivada el POST responde
    409; el GET sigue funcionando. Si lo desactivado es el curso o el período, la sección
    sigue activa y se puede inscribir (Section.clean), igual que al asignar el profesor.
    """
    program = _own_program(request.user)
    sections = Section.objects.filter(course__program=program).select_related('academic_period__university')
    section = _get_or_404(sections, SECTION_NOT_FOUND, pk=pk)

    if request.method == 'GET':
        # Solo las inscripciones activas: el desinscrito no aparece.
        enrollments = section.enrollments.filter(is_active=True).select_related('student__profile')
        return Response([{'id': e.pk, 'student': user_data(e.student)} for e in enrollments])

    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = EnrollmentSerializer(data=request.data, context={'section': section})
    serializer.is_valid(raise_exception=True)
    student = serializer.validated_data['student']

    # get_or_create ya cubre dos peticiones al mismo tiempo: la UniqueConstraint decide.
    enrollment, created = Enrollment.objects.get_or_create(section=section, student=student)
    if not created:
        # Si ya estaba activa, error 400 en `student`; si estaba desinscrita, se reactiva
        # (E2-17 la desactiva) y se responde igual que al crear.
        if enrollment.is_active:
            raise ValidationError({'student': [STUDENT_ALREADY_ENROLLED]})
        enrollment.is_active = True
        enrollment.save(update_fields=['is_active'])
    return Response(
        {'id': enrollment.pk, 'student': user_data(student)},
        status=status.HTTP_201_CREATED,
    )


def _taught_sections(user):
    """Las secciones donde el usuario es el profesor responsable, de su universidad."""
    return filter_by_university(Section.objects.filter(professor=user), user)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def my_sections(request):
    """
    Las secciones que el profesor tiene asignadas (E2-20), con la carrera y la universidad
    de cada una. Una sección de otro profesor no aparece. Las desactivadas se listan
    marcadas, porque siguen siendo suyas.
    """
    sections = (
        _taught_sections(request.user)
        .select_related('course__program__faculty__university', 'academic_period')
        .annotate(student_count=Count('enrollments', filter=Q(enrollments__is_active=True)))
    )
    return Response([my_section_data(section) for section in sections])


@api_view(['GET'])
@permission_classes([HasRole(Role.STUDENT)])
def my_history(request):
    """
    El historial académico del alumno (E9-01): sus secciones con el acta cerrada, agrupadas
    por período, del más reciente al más antiguo. Es siempre el del usuario de la sesión;
    no recibe un id, así que no se puede pedir el de otro. Sin historial responde [].
    """
    # Lista: se recorre dos veces (las notas y el agrupado) sin repetir la consulta.
    enrollments = list(student_history(request.user))
    return Response(group_by_period(enrollments, final_averages(enrollments)))


def _own_section(request, pk):
    """La sección de la carrera del Admin de Carrera con ese id; si es de otra carrera o no existe, 404."""
    program = _own_program(request.user)
    sections = Section.objects.filter(course__program=program).select_related('academic_period__university')
    return _get_or_404(sections, SECTION_NOT_FOUND, pk=pk)


@api_view(['GET'])
@permission_classes([IsProgramAdmin])
def section_students_candidates(request, pk):
    """Alumnos de la universidad que se pueden inscribir en la sección: los que aún no están inscritos (E2-16)."""
    section = _own_section(request, pk)

    # Los alumnos con una inscripción ACTIVA en esta sección. Uno desinscrito (is_active=False)
    # sí puede volver a inscribirse, así que sigue siendo candidato.
    enrolled = section.enrollments.filter(is_active=True).values('student')
    # Se excluye con una subconsulta de ids y no con .exclude(enrollments__section=...,
    # enrollments__is_active=True): dos condiciones sobre una relación múltiple en un mismo
    # exclude no hablan de la misma inscripción.
    candidates = assignable_users(section.academic_period.university, Role.STUDENT).exclude(pk__in=enrolled)
    return Response([user_data(user) for user in candidates])


@api_view(['DELETE'])
@permission_classes([IsProgramAdmin])
def section_student(request, pk, enrollment_pk):
    """
    Desinscribe a un alumno de la sección (E2-17): desactiva la inscripción, no borra la fila,
    para conservar el historial. Volver a inscribirlo la reactiva (E2-16). Responde 204; una
    inscripción que no es de esa sección, o que ya estaba desinscrita, responde 404, y una
    sección desactivada, 409, como al inscribir.
    """
    section = _own_section(request, pk)
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)

    # Solo las inscripciones ACTIVAS de esta sección: una ya desinscrita no existe.
    enrollment = _get_or_404(section.enrollments.filter(is_active=True), ENROLLMENT_NOT_FOUND, pk=enrollment_pk)
    enrollment.is_active = False
    enrollment.save(update_fields=['is_active'])
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def my_section_students(request, pk):
    """
    Los alumnos inscritos en una sección del profesor (E2-21). Solo las inscripciones
    vigentes: quien se desinscribió (E2-17) no aparece. Una sección que el profesor no
    tiene asignada responde igual que una que no existe.
    """
    sections = _taught_sections(request.user).select_related('course', 'academic_period')
    section = _get_or_404(sections, SECTION_NOT_FOUND, pk=pk)
    enrollments = section.enrollments.filter(is_active=True).select_related('student__profile')
    return Response(
        {
            'section': {
                'id': section.pk,
                'number': section.number,
                'is_active': section.is_active,
                'course': {'code': section.course.code, 'name': section.course.name},
                'period': {'code': section.academic_period.code},
            },
            'students': [{'id': e.pk, 'student': user_data(e.student)} for e in enrollments],
        }
    )


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def my_section_support(request, pk):
    """
    Lista los ayudantes y correctores de una sección del profesor, con los usuarios que puede
    asignar, o asigna uno (E2-18). Solo está disponible si la universidad usa roles de apoyo
    (E1-09): si no, el POST responde 409 y no se ofrecen candidatos. En una sección
    desactivada el POST responde 409, igual que al asignar el profesor.
    """
    section = _get_or_404(
        _taught_sections(request.user).select_related('academic_period__university'), SECTION_NOT_FOUND, pk=pk
    )
    university = section.academic_period.university

    if request.method == 'GET':
        assigned = list(section.support_staff.select_related('user__profile'))
        candidates = {role: [] for role in SectionSupportStaffMember.SupportRole.values}
        if university.uses_support_roles:
            for role in candidates:
                taken = [member.user_id for member in assigned if member.role == role]
                users = assignable_users(university, role).exclude(pk__in=taken)
                candidates[role] = [user_data(user) for user in users]
        return Response(
            {
                'enabled': university.uses_support_roles,
                'assignments': [support_data(member) for member in assigned],
                'candidates': candidates,
            }
        )

    if not university.uses_support_roles:
        return Response({'detail': SUPPORT_ROLES_DISABLED}, status=status.HTTP_409_CONFLICT)
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = SectionSupportSerializer(data=request.data, context={'section': section})
    serializer.is_valid(raise_exception=True)
    try:
        # La UniqueConstraint decide si dos peticiones asignan lo mismo al mismo tiempo.
        with transaction.atomic():
            member = SectionSupportStaffMember.objects.create(section=section, **serializer.validated_data)
    except IntegrityError:
        raise ValidationError({'user': [SUPPORT_ALREADY_ASSIGNED]}) from None
    return Response(support_data(member), status=status.HTTP_201_CREATED)


@api_view(['DELETE'])
@permission_classes([HasRole(Role.PROFESSOR)])
def my_section_support_member(request, pk, member_pk):
    """
    Quita a un ayudante o corrector de una sección del profesor (E2-19). Borra solo la
    asignación: la cuenta y sus roles quedan igual, y el usuario deja de ver la sección.
    Siempre se puede quitar, aunque la universidad ya no use roles de apoyo o la sección
    esté desactivada, porque quitar solo revoca permisos.
    """
    section = _get_or_404(_taught_sections(request.user), SECTION_NOT_FOUND, pk=pk)
    member = _get_or_404(section.support_staff.all(), SUPPORT_MEMBER_NOT_FOUND, pk=member_pk)
    member.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET'])
@permission_classes([HasRole(Role.TEACHING_ASSISTANT, Role.GRADER)])
def my_support_sections(request):
    """
    Las secciones donde el profesor asignó al ayudante o corrector (E2-18). Cada una trae los
    roles de apoyo que cumple en ella; solo cuenta el rol que la cuenta todavía tiene.
    """
    user_roles = list(request.user.role_assignments.values_list('role', flat=True))
    members = SectionSupportStaffMember.objects.filter(user=request.user, role__in=user_roles)
    roles_by_section = {}
    for role, section_id in members.values_list('role', 'section_id'):
        roles_by_section.setdefault(section_id, []).append(role)
    sections = (
        filter_by_university(Section.objects.filter(pk__in=roles_by_section), request.user)
        .select_related('course__program__faculty__university', 'academic_period', 'professor__profile')
        .annotate(student_count=Count('enrollments', filter=Q(enrollments__is_active=True)))
    )
    return Response(
        [
            {
                **my_section_data(section),
                'roles': sorted(roles_by_section[section.pk]),
                'professor': section.professor and user_data(section.professor),
            }
            for section in sections
        ]
    )
