import io

from django.core.exceptions import ObjectDoesNotExist
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import F, Prefetch, Q
from django.http import FileResponse
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from academics.models import Course, Enrollment, Section
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university

from .models import OPEN_STATUSES, CourseSyllabus, ProposalStatus, ScheduleEntry, SectionStructure
from .serializers import (
    MyCourseSerializer,
    MySectionSerializer,
    ReviewStructureSerializer,
    ReviewSyllabusSerializer,
    StructureContentSerializer,
    StructureSerializer,
    StudentStructureSerializer,
    StudentSyllabusSerializer,
    SyllabusContentSerializer,
    SyllabusSerializer,
)
from .services import (
    COURSE_INACTIVE,
    NOT_IN_REVIEW,
    SECTION_INACTIVE,
    ProposalConflict,
    approve,
    check_editable,
    open_structure,
    open_syllabus,
    reject,
    replace_content,
    save_syllabus,
    submit,
)

SECTION_NOT_FOUND = 'La sección no existe.'
STRUCTURE_NOT_FOUND = 'La propuesta no existe.'
NO_CURRENT_STRUCTURE = 'La sección todavía no tiene una estructura aprobada.'
INVALID_STATUS_FILTER = 'Solo se puede filtrar por in_review, approved, rejected o superseded.'
COURSE_NOT_FOUND = 'El curso no existe.'
SYLLABUS_NOT_FOUND = 'La propuesta no existe.'
NO_CURRENT_SYLLABUS = 'El curso todavía no tiene un syllabus aprobado.'
NO_PDF = 'La propuesta todavía no tiene PDF.'
NOT_TEACHING = (
    'Solo puede cambiar el syllabus quien dicta el curso: hace falta una sección activa en un período activo.'
)
# Los mismos mensajes de academics: lo desactivado no admite nuevas operaciones.
UNIVERSITY_INACTIVE = 'La universidad está desactivada.'
FACULTY_INACTIVE = 'La facultad está desactivada.'
PROGRAM_INACTIVE = 'La carrera está desactivada.'

# Lo que ve el Admin de Carrera: todo menos los borradores, que son solo del profesor.
REVIEWABLE_STATUSES = [
    ProposalStatus.IN_REVIEW,
    ProposalStatus.APPROVED,
    ProposalStatus.REJECTED,
    ProposalStatus.SUPERSEDED,
]


def _get_or_404(queryset, message, **filters):
    """Como get_object_or_404, pero con un mensaje en español en vez del de Django."""
    try:
        return queryset.get(**filters)
    except ObjectDoesNotExist:
        raise NotFound(message) from None


def _reviewable_structures(user):
    """
    Las propuestas de estructura que revisa quien pide: las de cursos de su carrera el
    Admin de Carrera, y todas el SuperAdmin. Una propuesta de otra carrera, o un
    borrador, responde lo mismo que una que no existe.
    """
    structures = filter_by_university(SectionStructure.objects.filter(status__in=REVIEWABLE_STATUSES), user)
    if user.has_role(Role.SUPERADMIN):
        return structures
    programs = user.role_assignments.filter(role=Role.PROGRAM_ADMIN).values('program')
    return structures.filter(section__course__program__in=programs)


def _with_content(structures):
    # Con lo que muestra StructureSerializer, sin una consulta por fila: la sección, quién envió y
    # revisó la propuesta, sus unidades y su cronograma.
    return structures.select_related(
        'section__course', 'section__academic_period', 'submitted_by', 'reviewed_by'
    ).prefetch_related('units', Prefetch('schedule', queryset=ScheduleEntry.objects.select_related('unit')))


def _visible_structures(user):
    """
    Las propuestas de estructura que ve quien pide en detalle: todas las de sus secciones
    el profesor, en cualquier estado, y las que revisa el Admin de Carrera.
    """
    reviewable = _reviewable_structures(user).values('pk')
    return filter_by_university(
        _with_content(SectionStructure.objects.filter(Q(section__professor=user) | Q(pk__in=reviewable))), user
    )


def _reviewable_structures_with_program(user):
    # Para aprobar o rechazar: con la sección, su carrera, su facultad y su universidad, que se revisan antes.
    return _reviewable_structures(user).select_related('section__course__program__faculty__university')


def _check_program_active(program):
    """
    Una propuesta de una universidad, facultad o carrera desactivada no se revisa, igual que
    academics no deja crear cursos en ellas: lanza ProposalConflict con el mismo mensaje y
    en el mismo orden.
    """
    if not program.faculty.university.is_active:
        raise ProposalConflict(UNIVERSITY_INACTIVE)
    if not program.faculty.is_active:
        raise ProposalConflict(FACULTY_INACTIVE)
    if not program.is_active:
        raise ProposalConflict(PROGRAM_INACTIVE)


def _check_reviewable(proposal):
    """
    Lo desactivado no admite operaciones nuevas: una propuesta no se revisa si están desactivadas
    la universidad, la facultad o la carrera del curso, ni la sección de la estructura o el curso
    del syllabus, igual que no se abre, guarda ni envía. Lanza ProposalConflict con el mensaje del
    primero que encuentra, en ese orden.
    """
    if isinstance(proposal, CourseSyllabus):
        _check_program_active(proposal.course.program)
        if not proposal.course.is_active:
            raise ProposalConflict(COURSE_INACTIVE)
    else:
        _check_program_active(proposal.section.course.program)
        if not proposal.section.is_active:
            raise ProposalConflict(SECTION_INACTIVE)


def _reviewable_syllabi(user):
    """Como _reviewable_structures, pero con los syllabus de los cursos de su carrera."""
    syllabi = filter_by_university(CourseSyllabus.objects.filter(status__in=REVIEWABLE_STATUSES), user)
    if user.has_role(Role.SUPERADMIN):
        return syllabi
    programs = user.role_assignments.filter(role=Role.PROGRAM_ADMIN).values('program')
    return syllabi.filter(course__program__in=programs)


def _visible_syllabi(user):
    """
    Las propuestas de syllabus que ve quien pide en detalle: todas las de los cursos donde
    tiene una sección el profesor, en cualquier estado, y las que revisa el Admin de Carrera.
    """
    reviewable = _reviewable_syllabi(user).values('pk')
    return filter_by_university(
        CourseSyllabus.objects.filter(Q(course__in=_professor_courses(user)) | Q(pk__in=reviewable)).select_related(
            'course', 'submitted_by', 'reviewed_by'
        ),
        user,
    )


def _downloadable_syllabi(user):
    """
    Los syllabus cuyo PDF descarga quien pide: los que ve en detalle (_visible_syllabi) y, para el
    alumno, solo la versión vigente de los cursos donde está inscrito en alguna sección (E3-13).
    """
    visible = _visible_syllabi(user).values('pk')
    current = CourseSyllabus.objects.filter(course__in=_readable_courses(user), status=ProposalStatus.APPROVED)
    return filter_by_university(CourseSyllabus.objects.filter(Q(pk__in=visible) | Q(pk__in=current.values('pk'))), user)


def _reviewable_syllabi_with_program(user):
    # Para aprobar o rechazar: con el curso, su carrera, su facultad y su universidad, que se revisan antes.
    return _reviewable_syllabi(user).select_related('course__program__faculty__university')


def _review_queue(proposals, request):
    """
    Lo que lista el Admin de Carrera: filtrado por ?status= si viene, y de la más antigua a
    la más nueva según su envío. Las que no tienen fecha de envío van al final.
    """
    requested_status = request.query_params.get('status')
    if requested_status is not None:
        if requested_status not in REVIEWABLE_STATUSES:
            raise ValidationError({'status': [INVALID_STATUS_FILTER]})
        proposals = proposals.filter(status=requested_status)
    return proposals.order_by(F('submitted_at').asc(nulls_last=True), 'id')


def _reject_with_reason(proposal, request):
    """
    Rechaza la propuesta con el motivo de la solicitud ({"reason": "..."}). El estado va
    antes que el motivo: si ya no está en revisión, lanza ProposalConflict aunque falte el
    motivo, y el servicio lo vuelve a revisar con la fila bloqueada. Un motivo vacío, o que
    no es texto, responde 400 en `reason`.
    """
    if proposal.status != ProposalStatus.IN_REVIEW:
        raise ProposalConflict(NOT_IN_REVIEW)
    reason = request.data.get('reason')
    try:
        reject(proposal, request.user, reason if isinstance(reason, str) else None)
    except DjangoValidationError as error:
        raise ValidationError(error.message_dict) from error


def _professor_sections(user):
    # Una sección de otro profesor, o de otra universidad, responde lo mismo que una que no existe.
    return filter_by_university(Section.objects.filter(professor=user), user)


def _readable_sections(user):
    # Las secciones cuya versión vigente ve quien pide: el profesor, las suyas; el alumno, aquellas donde
    # tiene una inscripción activa (E2-16). Cualquier otra responde lo mismo que una que no existe.
    enrolled = Enrollment.objects.filter(student=user, is_active=True).values('section')
    return filter_by_university(Section.objects.filter(Q(professor=user) | Q(pk__in=enrolled)), user)


def _professor_structures(user):
    return filter_by_university(_with_content(SectionStructure.objects.filter(section__professor=user)), user)


def _professor_courses(user):
    # Los cursos donde el profesor tiene al menos una sección, en cualquier estado (E3-01). Un curso
    # sin secciones suyas, o de otra universidad, responde lo mismo que uno que no existe.
    return filter_by_university(Course.objects.filter(sections__professor=user).distinct(), user)


def _readable_courses(user):
    # Los cursos cuyo syllabus vigente ve quien pide: los de las secciones que ve (_readable_sections).
    return filter_by_university(Course.objects.filter(pk__in=_readable_sections(user).values('course')), user)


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
@permission_classes([HasRole(Role.PROFESSOR, Role.STUDENT)])
def my_sections(request):
    """
    Las secciones del profesor, con la versión vigente y la propuesta abierta de su estructura
    (E3-04), y las secciones donde el alumno está inscrito, con su versión vigente (E3-13).
    """
    sections = _readable_sections(request.user).select_related('course', 'academic_period').prefetch_related(
        Prefetch(
            'structures',
            queryset=SectionStructure.objects.filter(status=ProposalStatus.APPROVED),
            to_attr='current_structures',
        ),
        Prefetch(
            'structures',
            # Las propuestas son del profesor de la sección: en las secciones del alumno, siempre vacía.
            queryset=SectionStructure.objects.filter(status__in=OPEN_STATUSES, section__professor=request.user),
            to_attr='open_structures',
        ),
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


@api_view(['GET'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def structure_list(request):
    """
    Las propuestas de estructura de la carrera del Admin de Carrera, de la más antigua a la
    más nueva según su envío (E3-07). Con ?status=in_review, las que le toca revisar.
    """
    structures = _reviewable_structures(request.user).select_related(
        'section__course', 'section__academic_period', 'submitted_by'
    )
    return Response(ReviewStructureSerializer(_review_queue(structures, request), many=True).data)


@api_view(['GET', 'PUT'])
@permission_classes([HasRole(Role.PROFESSOR, Role.PROGRAM_ADMIN)])
def structure_detail(request, pk):
    """
    Muestra una propuesta de estructura: al profesor de la sección, en cualquier estado, y
    al Admin de Carrera de la carrera del curso, salvo los borradores (E3-07). El profesor
    también guarda su contenido completo (PUT) mientras está en borrador o rechazada.
    """
    if request.method == 'GET':
        structure = _get_or_404(_visible_structures(request.user), STRUCTURE_NOT_FOUND, pk=pk)
        return Response(StructureSerializer(structure).data)

    # Guardar es solo del profesor de la sección: el Admin de Carrera revisa, no edita.
    if not request.user.has_role(Role.PROFESSOR):
        raise PermissionDenied()
    structure = _get_or_404(_professor_structures(request.user), STRUCTURE_NOT_FOUND, pk=pk)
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


@api_view(['POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def approve_structure(request, pk):
    """
    Aprueba una propuesta en revisión de la carrera del Admin de Carrera: pasa a ser la
    versión vigente de su sección, y la anterior pasa al historial (E3-08).
    """
    structure = _get_or_404(_reviewable_structures_with_program(request.user), STRUCTURE_NOT_FOUND, pk=pk)
    try:
        _check_reviewable(structure)
        approve(structure, request.user)
    except ProposalConflict as error:
        return _conflict(error)
    structure = _visible_structures(request.user).get(pk=pk)
    return Response(StructureSerializer(structure).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def reject_structure(request, pk):
    """
    Rechaza una propuesta en revisión de la carrera del Admin de Carrera, con un motivo que
    el profesor ve para corregirla (E3-09). Body: {"reason": "..."}.
    """
    structure = _get_or_404(_reviewable_structures_with_program(request.user), STRUCTURE_NOT_FOUND, pk=pk)
    try:
        # Lo desactivado va primero: responde 409 aunque falte el motivo.
        _check_reviewable(structure)
        _reject_with_reason(structure, request)
    except ProposalConflict as error:
        return _conflict(error)
    structure = _visible_structures(request.user).get(pk=pk)
    return Response(StructureSerializer(structure).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR, Role.STUDENT)])
def current_structure(request, pk):
    """
    La versión vigente de la estructura de la sección, la aprobada: la ven su profesor y los
    alumnos inscritos en ella (E3-13). El alumno nunca ve las propuestas, y de esta versión ve
    solo el contenido y desde cuándo rige.
    """
    section = _get_or_404(_readable_sections(request.user), SECTION_NOT_FOUND, pk=pk)
    structure = _get_or_404(_with_content(section.structures), NO_CURRENT_STRUCTURE, status=ProposalStatus.APPROVED)
    # Los datos de la revisión son del profesor de la sección; el alumno inscrito ve solo el contenido.
    serializer = StructureSerializer if section.professor_id == request.user.pk else StudentStructureSerializer
    return Response(serializer(structure).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR, Role.STUDENT)])
def my_courses(request):
    """
    Los cursos del profesor, con la versión vigente y la propuesta abierta de su syllabus (E3-10),
    y los cursos de las secciones donde el alumno está inscrito, con su versión vigente (E3-13).
    """
    courses = _readable_courses(request.user).prefetch_related(
        Prefetch(
            'syllabi',
            queryset=CourseSyllabus.objects.filter(status=ProposalStatus.APPROVED),
            to_attr='current_syllabi',
        ),
        Prefetch(
            'syllabi',
            # Las propuestas son de los profesores del curso: en los cursos del alumno, siempre vacía.
            queryset=CourseSyllabus.objects.filter(
                status__in=OPEN_STATUSES, course__in=_professor_courses(request.user)
            ),
            to_attr='open_syllabi',
        ),
    )
    return Response(MyCourseSerializer(courses, many=True).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def syllabus_list(request):
    """
    Las propuestas de syllabus de los cursos de la carrera del Admin de Carrera, de la más
    antigua a la más nueva según su envío (E3-07). Con ?status=in_review, las que le toca revisar.
    """
    syllabi = _reviewable_syllabi(request.user).select_related('course', 'submitted_by')
    return Response(ReviewSyllabusSerializer(_review_queue(syllabi, request), many=True).data)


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
@permission_classes([HasRole(Role.PROFESSOR, Role.PROGRAM_ADMIN)])
def syllabus_detail(request, pk):
    """
    Muestra una propuesta de syllabus: a los profesores del curso, en cualquier estado, y
    al Admin de Carrera de su carrera, salvo los borradores (E3-07). Los profesores también
    la guardan (PUT, en multipart/form-data) mientras está en borrador o rechazada: el
    motivo del cambio y, si viene, un PDF nuevo o el texto redactado (E3-03, E3-11 y E3-14).
    """
    if request.method == 'GET':
        syllabus = _get_or_404(_visible_syllabi(request.user), SYLLABUS_NOT_FOUND, pk=pk)
        return Response(SyllabusSerializer(syllabus).data)

    # Guardar es solo de los profesores del curso: el Admin de Carrera revisa, no edita.
    if not request.user.has_role(Role.PROFESSOR):
        raise PermissionDenied()
    syllabus = _get_or_404(_professor_syllabi(request.user), SYLLABUS_NOT_FOUND, pk=pk)
    _check_teaches(request.user, syllabus.course)
    serializer = SyllabusContentSerializer(data=request.data)
    try:
        # El estado va antes que los datos, igual que al guardar la estructura.
        check_editable(syllabus)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        save_syllabus(syllabus, data['change_reason'], data.get('file'), data.get('content'))
    except ProposalConflict as error:
        return _conflict(error)
    syllabus = _professor_syllabi(request.user).get(pk=pk)
    return Response(SyllabusSerializer(syllabus).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR, Role.PROGRAM_ADMIN, Role.STUDENT)])
def syllabus_file(request, pk):
    """
    El PDF de una propuesta de syllabus, para abrirlo en el navegador. Lo descargan los
    mismos que ven la propuesta: los profesores del curso y el Admin de Carrera que la revisa.
    El alumno inscrito en el curso descarga solo el de la versión vigente (E3-13).
    """
    syllabus = _get_or_404(_downloadable_syllabi(request.user), SYLLABUS_NOT_FOUND, pk=pk)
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


@api_view(['POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def approve_syllabus(request, pk):
    """
    Aprueba una propuesta de syllabus en revisión de la carrera del Admin de Carrera: pasa
    a ser la versión vigente del curso, y la anterior pasa al historial (E3-08 y E3-12).
    """
    syllabus = _get_or_404(_reviewable_syllabi_with_program(request.user), SYLLABUS_NOT_FOUND, pk=pk)
    try:
        _check_reviewable(syllabus)
        approve(syllabus, request.user)
    except ProposalConflict as error:
        return _conflict(error)
    syllabus = _visible_syllabi(request.user).get(pk=pk)
    return Response(SyllabusSerializer(syllabus).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROGRAM_ADMIN)])
def reject_syllabus(request, pk):
    """
    Rechaza una propuesta de syllabus en revisión de la carrera del Admin de Carrera, con
    un motivo que ven los profesores del curso para corregirla (E3-09). Body: {"reason": "..."}.
    """
    syllabus = _get_or_404(_reviewable_syllabi_with_program(request.user), SYLLABUS_NOT_FOUND, pk=pk)
    try:
        # Lo desactivado va primero: responde 409 aunque falte el motivo.
        _check_reviewable(syllabus)
        _reject_with_reason(syllabus, request)
    except ProposalConflict as error:
        return _conflict(error)
    syllabus = _visible_syllabi(request.user).get(pk=pk)
    return Response(SyllabusSerializer(syllabus).data)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR, Role.STUDENT)])
def current_syllabus(request, pk):
    """
    La versión vigente del syllabus del curso, la aprobada (E3-02): la ven los profesores del
    curso y los alumnos inscritos en alguna de sus secciones (E3-13). El alumno ve solo el PDF
    o el texto redactado (E3-14) y desde cuándo rige.
    """
    course = _get_or_404(_readable_courses(request.user), COURSE_NOT_FOUND, pk=pk)
    syllabus = _get_or_404(
        course.syllabi.select_related('course', 'submitted_by', 'reviewed_by'),
        NO_CURRENT_SYLLABUS,
        status=ProposalStatus.APPROVED,
    )
    # Los datos de la revisión son de los profesores del curso; el alumno inscrito ve solo el PDF.
    teaches = _professor_courses(request.user).filter(pk=course.pk).exists()
    serializer = SyllabusSerializer if teaches else StudentSyllabusSerializer
    return Response(serializer(syllabus).data)
