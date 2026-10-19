import io

from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Prefetch
from django.http import FileResponse
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response

from academics.models import Course, Section
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university

from .models import OPEN_STATUSES, CourseSyllabus, ProposalStatus, ScheduleEntry, SectionStructure
from .serializers import (
    MyCourseSerializer,
    MySectionSerializer,
    StructureContentSerializer,
    StructureSerializer,
    SyllabusContentSerializer,
    SyllabusSerializer,
)
from .services import (
    ProposalConflict,
    check_editable,
    open_structure,
    open_syllabus,
    replace_content,
    save_syllabus,
    submit,
)

SECTION_NOT_FOUND = 'La sección no existe.'
STRUCTURE_NOT_FOUND = 'La propuesta no existe.'
NO_CURRENT_STRUCTURE = 'La sección todavía no tiene una estructura aprobada.'
COURSE_NOT_FOUND = 'El curso no existe.'
SYLLABUS_NOT_FOUND = 'La propuesta no existe.'
NO_CURRENT_SYLLABUS = 'El curso todavía no tiene un syllabus aprobado.'
NO_PDF = 'La propuesta todavía no tiene PDF.'
NOT_TEACHING = (
    'Solo puede cambiar el syllabus quien dicta el curso: hace falta una sección activa en un período activo.'
)


def _get_or_404(queryset, message, **filters):
    """Como get_object_or_404, pero con un mensaje en español en vez del de Django."""
    try:
        return queryset.get(**filters)
    except ObjectDoesNotExist:
        raise NotFound(message) from None


def _professor_sections(user):
    # Una sección de otro profesor, o de otra universidad, responde lo mismo que una que no existe.
    return filter_by_university(Section.objects.filter(professor=user), user)


def _professor_structures(user):
    return filter_by_university(
        SectionStructure.objects.filter(section__professor=user)
        .select_related('section__course', 'section__academic_period', 'submitted_by', 'reviewed_by')
        .prefetch_related('units', Prefetch('schedule', queryset=ScheduleEntry.objects.select_related('unit'))),
        user,
    )


def _professor_courses(user):
    # Los cursos donde el profesor tiene al menos una sección, en cualquier estado (E3-01). Un curso
    # sin secciones suyas, o de otra universidad, responde lo mismo que uno que no existe.
    return filter_by_university(Course.objects.filter(sections__professor=user).distinct(), user)


def _professor_syllabi(user):
    # El syllabus es del curso: lo ven todos los profesores con una sección del curso.
    return filter_by_university(
        CourseSyllabus.objects.filter(course__in=_professor_courses(user)).select_related(
            'course', 'submitted_by', 'reviewed_by'
        ),
        user,
    )


def _check_teaches(user, course):
    """
    Abrir, guardar y enviar el syllabus es de quien dicta el curso ahora: necesita una
    sección activa suya en un período activo. Si no, responde 403. Consultar sigue abierto
    a cualquier profesor con una sección del curso, aunque sea de un período anterior.
    """
    teaches = Section.objects.filter(
        course=course, professor=user, is_active=True, academic_period__is_active=True
    ).exists()
    if not teaches:
        raise PermissionDenied(NOT_TEACHING)


def _conflict(error):
    return Response({'detail': str(error)}, status=status.HTTP_409_CONFLICT)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def my_sections(request):
    """Las secciones del profesor, con la versión vigente y la propuesta abierta de su estructura (E3-04)."""
    sections = filter_by_university(
        Section.objects.filter(professor=request.user)
        .select_related('course', 'academic_period')
        .prefetch_related(
            Prefetch(
                'structures',
                queryset=SectionStructure.objects.filter(status=ProposalStatus.APPROVED),
                to_attr='current_structures',
            ),
            Prefetch(
                'structures',
                queryset=SectionStructure.objects.filter(status__in=OPEN_STATUSES),
                to_attr='open_structures',
            ),
        ),
        request.user,
    )
    return Response(MySectionSerializer(sections, many=True).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def section_structures(request, pk):
    """Abre una propuesta de estructura para la sección, a partir de la versión vigente si hay (E3-04)."""
    section = _get_or_404(_professor_sections(request.user), SECTION_NOT_FOUND, pk=pk)
    try:
        structure = open_structure(section)
    except ProposalConflict as error:
        return _conflict(error)
    structure = _professor_structures(request.user).get(pk=structure.pk)
    return Response(StructureSerializer(structure).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PUT'])
@permission_classes([HasRole(Role.PROFESSOR)])
def structure_detail(request, pk):
    """
    Muestra una propuesta de estructura de una sección del profesor, en cualquier estado,
    o guarda su contenido completo (PUT) mientras está en borrador o rechazada.
    """
    structure = _get_or_404(_professor_structures(request.user), STRUCTURE_NOT_FOUND, pk=pk)
    if request.method == 'GET':
        return Response(StructureSerializer(structure).data)

    serializer = StructureContentSerializer(
        data=request.data, context={'period': structure.section.academic_period}
    )
    try:
        # El estado va antes que los datos: si la propuesta no se puede editar, responde
        # 409 aunque los datos traigan errores, porque corregirlos no serviría de nada.
        check_editable(structure)
        serializer.is_valid(raise_exception=True)
        replace_content(structure, serializer.validated_data['units'], serializer.validated_data['schedule'])
    except ProposalConflict as error:
        return _conflict(error)
    structure = _professor_structures(request.user).get(pk=pk)
    return Response(StructureSerializer(structure).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def submit_structure(request, pk):
    """Envía a revisión una propuesta en borrador, o una rechazada ya corregida (E3-06)."""
    structure = _get_or_404(_professor_structures(request.user), STRUCTURE_NOT_FOUND, pk=pk)
    try:
        submit(structure, request.user)
    except ProposalConflict as error:
        return _conflict(error)
    structure = _professor_structures(request.user).get(pk=pk)
    return Response(StructureSerializer(structure).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def current_structure(request, pk):
    """La versión vigente de la estructura de la sección: la aprobada."""
    section = _get_or_404(_professor_sections(request.user), SECTION_NOT_FOUND, pk=pk)
    structure = _get_or_404(
        _professor_structures(request.user), NO_CURRENT_STRUCTURE, section=section, status=ProposalStatus.APPROVED
    )
    return Response(StructureSerializer(structure).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def my_courses(request):
    """Los cursos del profesor, con la versión vigente y la propuesta abierta de su syllabus (E3-10)."""
    courses = _professor_courses(request.user).prefetch_related(
        Prefetch(
            'syllabi',
            queryset=CourseSyllabus.objects.filter(status=ProposalStatus.APPROVED),
            to_attr='current_syllabi',
        ),
        Prefetch(
            'syllabi',
            queryset=CourseSyllabus.objects.filter(status__in=OPEN_STATUSES),
            to_attr='open_syllabi',
        ),
    )
    return Response(MyCourseSerializer(courses, many=True).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def course_syllabi(request, pk):
    """Abre una propuesta de syllabus para el curso, a partir de la versión vigente si hay (E3-01)."""
    course = _get_or_404(_professor_courses(request.user), COURSE_NOT_FOUND, pk=pk)
    _check_teaches(request.user, course)
    try:
        syllabus = open_syllabus(course)
    except ProposalConflict as error:
        return _conflict(error)
    syllabus = _professor_syllabi(request.user).get(pk=syllabus.pk)
    return Response(SyllabusSerializer(syllabus).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PUT'])
@permission_classes([HasRole(Role.PROFESSOR)])
def syllabus_detail(request, pk):
    """
    Muestra una propuesta de syllabus de un curso del profesor, en cualquier estado, o
    la guarda (PUT, en multipart/form-data) mientras está en borrador o rechazada: el
    motivo del cambio y, si viene, un PDF nuevo (E3-03 y E3-11).
    """
    syllabus = _get_or_404(_professor_syllabi(request.user), SYLLABUS_NOT_FOUND, pk=pk)
    if request.method == 'GET':
        return Response(SyllabusSerializer(syllabus).data)

    _check_teaches(request.user, syllabus.course)
    serializer = SyllabusContentSerializer(data=request.data)
    try:
        # El estado va antes que los datos, igual que al guardar la estructura.
        check_editable(syllabus)
        serializer.is_valid(raise_exception=True)
        save_syllabus(syllabus, serializer.validated_data['change_reason'], serializer.validated_data.get('file'))
    except ProposalConflict as error:
        return _conflict(error)
    syllabus = _professor_syllabi(request.user).get(pk=pk)
    return Response(SyllabusSerializer(syllabus).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def syllabus_file(request, pk):
    """El PDF de una propuesta de syllabus de un curso del profesor, para abrirlo en el navegador."""
    syllabus = _get_or_404(_professor_syllabi(request.user), SYLLABUS_NOT_FOUND, pk=pk)
    if not syllabus.pdf_size:
        raise NotFound(NO_PDF)
    return FileResponse(io.BytesIO(bytes(syllabus.pdf)), content_type='application/pdf', filename=syllabus.pdf_name)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def submit_syllabus(request, pk):
    """Envía a revisión una propuesta de syllabus en borrador, o una rechazada ya corregida (E3-06)."""
    syllabus = _get_or_404(_professor_syllabi(request.user), SYLLABUS_NOT_FOUND, pk=pk)
    _check_teaches(request.user, syllabus.course)
    try:
        submit(syllabus, request.user)
    except ProposalConflict as error:
        return _conflict(error)
    syllabus = _professor_syllabi(request.user).get(pk=pk)
    return Response(SyllabusSerializer(syllabus).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def current_syllabus(request, pk):
    """La versión vigente del syllabus del curso: la aprobada (E3-02)."""
    course = _get_or_404(_professor_courses(request.user), COURSE_NOT_FOUND, pk=pk)
    syllabus = _get_or_404(
        _professor_syllabi(request.user), NO_CURRENT_SYLLABUS, course=course, status=ProposalStatus.APPROVED
    )
    return Response(SyllabusSerializer(syllabus).data)
