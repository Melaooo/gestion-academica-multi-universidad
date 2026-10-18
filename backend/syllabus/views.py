from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Prefetch
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from academics.models import Section
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university

from .models import OPEN_STATUSES, ProposalStatus, ScheduleEntry, SectionStructure
from .serializers import MySectionSerializer, StructureContentSerializer, StructureSerializer
from .services import ProposalConflict, check_editable, open_structure, replace_content, submit

SECTION_NOT_FOUND = 'La sección no existe.'
STRUCTURE_NOT_FOUND = 'La propuesta no existe.'
NO_CURRENT_STRUCTURE = 'La sección todavía no tiene una estructura aprobada.'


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
