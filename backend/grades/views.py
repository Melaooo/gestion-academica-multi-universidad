from django.db import IntegrityError, transaction
from django.db.models import Count, ProtectedError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from academics.models import Enrollment, Section, SectionSupportStaffMember
from academics.serializers import user_data
from academics.views import SECTION_INACTIVE, SECTION_NOT_FOUND, _taught_sections
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university
from attendance.models import AttendanceEvent, AttendanceStatus
from attendance.services import attendance_percentage, student_totals
from organization.permissions import IsFacultyAdmin
from organization.views import _get_or_404
from user_management.services import SUPPORT_ROLES_DISABLED

from .models import EVALUATION_NAME_TAKEN, MAX_GRADE, MIN_GRADE, Grade, GradeChange
from .serializers import (
    EvaluationSerializer,
    GradesSerializer,
    ProfessorGradesSerializer,
    WeightsSerializer,
    evaluation_data,
    grade_data,
)
from .services import (
    REASON_REQUIRED,
    ReasonRequired,
    compute_average,
    save_grades,
    save_official_grades,
    weights_summary,
)

EVALUATION_NOT_FOUND = 'La evaluación no existe.'
EVALUATION_HAS_GRADES = 'La evaluación tiene notas; no se puede eliminar.'
GRADE_NOT_FOUND = 'La nota no existe.'
GRADE_NOT_PENDING = 'La nota ya no está pendiente de validación.'
GRADE_ALREADY_OFFICIAL = 'La nota de {student} ya fue validada por el profesor y no se puede cambiar.'
GRADE_ENTERED_BY_OTHER = 'La nota de {student} ya la ingresó otra persona y no se puede cambiar.'
RECORD_CLOSED = 'El acta de la sección está cerrada: sus notas y evaluaciones ya no se pueden cambiar.'


def _own_section(request, pk):
    """La sección que el profesor tiene asignada con ese id; si es de otro profesor o no existe, 404."""
    sections = _taught_sections(request.user).select_related('course', 'academic_period')
    return _get_or_404(sections, SECTION_NOT_FOUND, pk=pk)


def _section_data(section):
    return {
        'id': section.pk,
        'number': section.number,
        'is_active': section.is_active,
        'record_closed': section.academic_period.grades_closed,
        'course': {'code': section.course.code, 'name': section.course.name},
        'period': {'code': section.academic_period.code},
    }


def _structure(section):
    """La estructura de calificaciones de la sección: sus datos, sus evaluaciones y sus ponderaciones."""
    evaluations = list(section.evaluations.all())
    return {
        'section': _section_data(section),
        'evaluations': [evaluation_data(evaluation) for evaluation in evaluations],
        'weights': weights_summary(evaluations),
    }


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def evaluations(request, pk):
    """
    Consulta las evaluaciones de una sección del profesor (E6-02) o crea una (E6-01). Una sección
    que el profesor no tiene asignada responde igual que una que no existe. En una sección
    desactivada no se crean evaluaciones.
    """
    section = _own_section(request, pk)

    if request.method == 'GET':
        return Response(_structure(section))

    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if section.academic_period.grades_closed:
        return Response({'detail': RECORD_CLOSED}, status=status.HTTP_409_CONFLICT)
    serializer = EvaluationSerializer(data=request.data, context={'section': section})
    serializer.is_valid(raise_exception=True)
    try:
        # La UniqueConstraint decide si dos peticiones crean el mismo nombre al mismo tiempo.
        with transaction.atomic():
            evaluation = serializer.save(section=section)
    except IntegrityError:
        raise ValidationError({'name': [EVALUATION_NAME_TAKEN]}) from None
    return Response(evaluation_data(evaluation), status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([HasRole(Role.PROFESSOR)])
def evaluation_detail(request, pk, evaluation_pk):
    """
    Edita (E6-03) o elimina (E6-04) una evaluación de una sección del profesor. Una evaluación de
    otra sección responde 404. Como el promedio se calcula al consultar, editar o borrar una
    evaluación actualiza los promedios sin más pasos. Una evaluación con notas no se elimina: borrarla
    se llevaría las notas de los alumnos.
    """
    section = _own_section(request, pk)
    evaluation = _get_or_404(section.evaluations.all(), EVALUATION_NOT_FOUND, pk=evaluation_pk)
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if section.academic_period.grades_closed:
        return Response({'detail': RECORD_CLOSED}, status=status.HTTP_409_CONFLICT)

    if request.method == 'DELETE':
        try:
            evaluation.delete()
        except ProtectedError:
            return Response({'detail': EVALUATION_HAS_GRADES}, status=status.HTTP_409_CONFLICT)
        return Response(status=status.HTTP_204_NO_CONTENT)

    serializer = EvaluationSerializer(evaluation, data=request.data, partial=True, context={'section': section})
    serializer.is_valid(raise_exception=True)
    try:
        with transaction.atomic():
            evaluation = serializer.save()
    except IntegrityError:
        raise ValidationError({'name': [EVALUATION_NAME_TAKEN]}) from None
    return Response(evaluation_data(evaluation))


@api_view(['PUT'])
@permission_classes([HasRole(Role.PROFESSOR)])
def weights(request, pk):
    """
    Define las ponderaciones de todas las evaluaciones de la sección a la vez (E6-05). Deben
    sumar 100 %: si no, no se guarda ninguna y la anterior se conserva.
    """
    section = _own_section(request, pk)
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if section.academic_period.grades_closed:
        return Response({'detail': RECORD_CLOSED}, status=status.HTTP_409_CONFLICT)

    with transaction.atomic():
        # Se valida contra las evaluaciones ya bloqueadas, así una creada mientras tanto (por
        # ejemplo, desde otra pestaña) no queda fuera de la validación ni produce un error.
        evaluations = list(section.evaluations.select_for_update())
        serializer = WeightsSerializer(data=request.data, context={'evaluations': evaluations})
        serializer.is_valid(raise_exception=True)
        new_weights = {item['evaluation']: item['weight'] for item in serializer.validated_data['weights']}
        for evaluation in evaluations:
            evaluation.weight = new_weights[evaluation.pk]
            evaluation.save(update_fields=['weight'])
    return Response(_structure(section))


def _grade_sheet(section, evaluation, grades):
    """
    Los alumnos inscritos de la sección con su nota en la evaluación, o `None` si aún no tienen.
    `grades` son las notas, por inscripción, que quien pide puede ver.
    """
    enrollments = section.enrollments.filter(is_active=True).select_related('student__profile')
    return {
        'section': _section_data(section),
        'evaluation': {'id': evaluation.pk, 'name': evaluation.name},
        'scale': {'min': str(MIN_GRADE), 'max': str(MAX_GRADE)},
        'students': [
            {
                'enrollment': enrollment.pk,
                'student': user_data(enrollment.student),
                'grade': grades.get(enrollment.pk),
            }
            for enrollment in enrollments
        ],
    }


@api_view(['GET', 'PUT'])
@permission_classes([HasRole(Role.PROFESSOR)])
def evaluation_grades(request, pk, evaluation_pk):
    """
    Consulta (GET) o ingresa (PUT) las notas de una evaluación de una sección del profesor (E6-06).
    Las notas del profesor son oficiales desde que las guarda, y reemplazan a las que un ayudante o
    corrector dejó pendientes o rechazadas. Se guardan todas o ninguna; una nota fuera de la escala
    de 1,0 a 7,0 o de un alumno que no está inscrito en la sección rechaza todo.

    Cambiar el valor de una nota que ya era oficial exige un motivo en esa nota (`reason`), y deja un
    registro de cada nota cambiada (E7-01). Si falta, responde 400 con el error en la posición de esa
    nota, como los demás errores de la hoja, y no guarda ninguna.
    """
    section = _own_section(request, pk)
    evaluation = _get_or_404(section.evaluations.all(), EVALUATION_NOT_FOUND, pk=evaluation_pk)

    if request.method == 'PUT':
        if not section.is_active:
            return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
        if section.academic_period.grades_closed:
            return Response({'detail': RECORD_CLOSED}, status=status.HTTP_409_CONFLICT)
        serializer = ProfessorGradesSerializer(data=request.data, context={'section': section})
        serializer.is_valid(raise_exception=True)
        try:
            save_official_grades(evaluation, serializer.validated_data['grades'], request.user)
        except ReasonRequired as missing:
            raise ValidationError({'grades': {str(index): {'reason': [REASON_REQUIRED]} for index in missing.indexes}})

    grades = {
        grade.enrollment_id: grade_data(grade)
        for grade in evaluation.grades.select_related('entered_by__profile')
    }
    return Response(_grade_sheet(section, evaluation, grades))


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def pending_grades(request, pk):
    """
    Las notas pendientes de validación de una sección del profesor (E6-09): de qué evaluación y
    alumno son, qué nota se ingresó y quién la ingresó. Una nota deja de aparecer cuando se aprueba o
    se rechaza (E6-10 y E6-11). No cuentan los alumnos que ya no están inscritos.
    """
    section = _own_section(request, pk)
    pending = (
        Grade.objects.filter(evaluation__section=section, enrollment__is_active=True, status=Grade.Status.PENDING)
        .select_related('evaluation', 'enrollment__student__profile', 'entered_by__profile')
        .order_by('evaluation__created_at', 'evaluation_id', 'enrollment__student__email')
    )
    return Response(
        {
            'section': _section_data(section),
            'pending': [
                {
                    **grade_data(grade),
                    'evaluation': {'id': grade.evaluation_id, 'name': grade.evaluation.name},
                    'enrollment': grade.enrollment_id,
                    'student': user_data(grade.enrollment.student),
                    'updated_at': grade.updated_at,
                }
                for grade in pending
            ],
        }
    )


def _review_grade(request, pk, grade_pk, new_status):
    """Aprueba o rechaza una nota pendiente de una sección del profesor y deja constancia de quién la revisó."""
    section = _own_section(request, pk)
    grades = Grade.objects.filter(evaluation__section=section).select_related('entered_by__profile')
    grade = _get_or_404(grades, GRADE_NOT_FOUND, pk=grade_pk)
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if section.academic_period.grades_closed:
        return Response({'detail': RECORD_CLOSED}, status=status.HTTP_409_CONFLICT)

    # Una sola consulta decide si la nota seguía pendiente: dos revisiones a la vez no se pisan.
    updated = Grade.objects.filter(pk=grade.pk, status=Grade.Status.PENDING).update(
        status=new_status, reviewed_by=request.user
    )
    if not updated:
        return Response({'detail': GRADE_NOT_PENDING}, status=status.HTTP_409_CONFLICT)
    grade.refresh_from_db()
    return Response(grade_data(grade))


@api_view(['POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def approve_grade(request, pk, grade_pk):
    """
    Aprueba una nota pendiente (E6-10): pasa a ser oficial, la ve el alumno y entra al promedio. Solo
    se aprueban las pendientes; una nota que ya fue revisada responde 409.
    """
    return _review_grade(request, pk, grade_pk, Grade.Status.OFFICIAL)


@api_view(['POST'])
@permission_classes([HasRole(Role.PROFESSOR)])
def reject_grade(request, pk, grade_pk):
    """
    Rechaza una nota pendiente (E6-11): no se publica ni entra al promedio, deja de estar pendiente y
    queda marcada como rechazada para quien la ingresó, que puede ingresarla de nuevo.
    """
    return _review_grade(request, pk, grade_pk, Grade.Status.REJECTED)


def _support_section(request, pk):
    """
    La sección donde el usuario fue asignado como ayudante o corrector, con ese id. Solo cuenta el
    rol de apoyo que la cuenta todavía tiene; si no, responde 404, igual que una sección ajena.
    """
    user_roles = list(request.user.role_assignments.values_list('role', flat=True))
    assigned = SectionSupportStaffMember.objects.filter(user=request.user, role__in=user_roles).values('section')
    sections = filter_by_university(Section.objects.filter(pk__in=assigned), request.user).select_related(
        'course', 'academic_period__university'
    )
    return _get_or_404(sections, SECTION_NOT_FOUND, pk=pk)


@api_view(['GET'])
@permission_classes([HasRole(Role.TEACHING_ASSISTANT, Role.GRADER)])
def support_grades(request, pk):
    """
    Lo que un ayudante o corrector necesita para ingresar notas en su sección (E6-08): las
    evaluaciones, los alumnos inscritos y las notas que él ingresó, con su estado (pendiente,
    rechazada u oficial), para que sepa si el profesor rechazó alguna. Las notas que ingresó otra
    persona vienen sin valor, con su estado y marcadas como bloqueadas: no se pueden cambiar.
    """
    section = _support_section(request, pk)
    enrollments = section.enrollments.filter(is_active=True).select_related('student__profile')
    grades = Grade.objects.filter(evaluation__section=section).select_related('entered_by__profile')

    sheet = []
    for grade in grades:
        key = {'evaluation': grade.evaluation_id, 'enrollment': grade.enrollment_id}
        if grade.entered_by_id == request.user.pk:
            sheet.append({**key, 'locked': False, **grade_data(grade)})
        else:
            sheet.append({**key, 'locked': True, 'status': grade.status})
    return Response(
        {
            'enabled': section.academic_period.university.uses_support_roles,
            'section': _section_data(section),
            'scale': {'min': str(MIN_GRADE), 'max': str(MAX_GRADE)},
            'evaluations': [evaluation_data(evaluation) for evaluation in section.evaluations.all()],
            'students': [{'enrollment': e.pk, 'student': user_data(e.student)} for e in enrollments],
            'grades': sheet,
        }
    )


@api_view(['PUT'])
@permission_classes([HasRole(Role.TEACHING_ASSISTANT, Role.GRADER)])
def support_evaluation_grades(request, pk, evaluation_pk):
    """
    Un ayudante o corrector ingresa las notas de una evaluación de su sección (E6-08). Quedan
    pendientes de validación: los alumnos no las ven ni entran al promedio. Solo está disponible si la
    universidad usa roles de apoyo (E1-09) y en secciones activas. Puede reemplazar sus notas
    pendientes o rechazadas, pero no una que ya es oficial ni una que ingresó otra persona: en ese
    caso no se guarda nada.
    """
    section = _support_section(request, pk)
    evaluation = _get_or_404(section.evaluations.all(), EVALUATION_NOT_FOUND, pk=evaluation_pk)
    if not section.academic_period.university.uses_support_roles:
        return Response({'detail': SUPPORT_ROLES_DISABLED}, status=status.HTTP_409_CONFLICT)
    if not section.is_active:
        return Response({'detail': SECTION_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if section.academic_period.grades_closed:
        return Response({'detail': RECORD_CLOSED}, status=status.HTTP_409_CONFLICT)

    serializer = GradesSerializer(data=request.data, context={'section': section})
    serializer.is_valid(raise_exception=True)
    entries = serializer.validated_data['grades']

    with transaction.atomic():
        # Se comprueba con las notas ya bloqueadas, así una que el profesor deja oficial en ese
        # momento no se reemplaza por una pendiente.
        existing = (
            evaluation.grades.select_for_update(of=('self',))
            .filter(enrollment__in=[enrollment for enrollment, _ in entries])
            .select_related('enrollment__student__profile')
            .order_by('enrollment__student__email')
        )
        for grade in existing:
            if grade.status == Grade.Status.OFFICIAL:
                message = GRADE_ALREADY_OFFICIAL
            elif grade.entered_by_id != request.user.pk:
                message = GRADE_ENTERED_BY_OTHER
            else:
                continue
            student = grade.enrollment.student.profile.full_name
            return Response({'detail': message.format(student=student)}, status=status.HTTP_409_CONFLICT)
        save_grades(evaluation, entries, request.user, Grade.Status.PENDING)
    return Response(status=status.HTTP_204_NO_CONTENT)


def _average_data(average, evaluated):
    return {'average': None if average is None else str(average), 'evaluated_weight': str(evaluated)}


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR)])
def gradebook(request, pk):
    """
    Libro de notas de una sección del profesor (E6-07): una fila por alumno inscrito, con su nota en
    cada evaluación y su promedio. Las notas pendientes y las rechazadas vienen con su estado para
    que se distingan, pero no son oficiales: no cuentan en el promedio hasta que se aprueban. El promedio
    es ponderado y se calcula sobre lo ya evaluado (ver `compute_average`); es null mientras las
    ponderaciones no sumen 100 % (E6-05). Una sección que el profesor no tiene asignada responde 404.
    """
    section = _own_section(request, pk)
    evaluations = list(section.evaluations.all())
    enrollments = section.enrollments.filter(is_active=True).select_related('student__profile')
    grades = Grade.objects.filter(evaluation__section=section).select_related('entered_by__profile')

    by_enrollment = {}
    for grade in grades:
        by_enrollment.setdefault(grade.enrollment_id, {})[grade.evaluation_id] = grade

    rows = []
    for enrollment in enrollments:
        student_grades = by_enrollment.get(enrollment.pk, {})
        official = {
            evaluation_id: grade.value
            for evaluation_id, grade in student_grades.items()
            if grade.status == Grade.Status.OFFICIAL
        }
        average, evaluated = compute_average(evaluations, official)
        rows.append(
            {
                'enrollment': enrollment.pk,
                'student': user_data(enrollment.student),
                'grades': {str(evaluation_id): grade_data(grade) for evaluation_id, grade in student_grades.items()},
                **_average_data(average, evaluated),
            }
        )
    return Response(
        {
            'section': _section_data(section),
            'scale': {'min': str(MIN_GRADE), 'max': str(MAX_GRADE)},
            'evaluations': [evaluation_data(evaluation) for evaluation in evaluations],
            'weights': weights_summary(evaluations),
            'students': rows,
        }
    )


@api_view(['GET'])
@permission_classes([HasRole(Role.STUDENT)])
def my_grades(request):
    """
    Las notas del alumno en cada sección donde está inscrito (E6-12): sus notas oficiales por
    evaluación y su promedio con las ponderaciones vigentes. Nunca trae notas pendientes ni
    rechazadas, ni siquiera que existan, y solo las del propio alumno: no hay forma de pedir las de otro.
    """
    enrollments = (
        filter_by_university(Enrollment.objects.filter(student=request.user, is_active=True), request.user)
        .select_related('section__course', 'section__academic_period')
        .order_by('-section__academic_period__year', '-section__academic_period__term', 'section__course__code', 'section__number')
    )
    official = {}
    for enrollment_id, evaluation_id, value in Grade.objects.filter(
        enrollment__in=enrollments, status=Grade.Status.OFFICIAL
    ).values_list('enrollment_id', 'evaluation_id', 'value'):
        official.setdefault(enrollment_id, {})[evaluation_id] = value

    sections = []
    for enrollment in enrollments:
        evaluations = list(enrollment.section.evaluations.all())
        values = official.get(enrollment.pk, {})
        average, evaluated = compute_average(evaluations, values)
        sections.append(
            {
                'section': _section_data(enrollment.section),
                'evaluations': [
                    {
                        **evaluation_data(evaluation),
                        'grade': None if evaluation.pk not in values else str(values[evaluation.pk]),
                    }
                    for evaluation in evaluations
                ],
                'weights': weights_summary(evaluations),
                **_average_data(average, evaluated),
            }
        )
    return Response({'scale': {'min': str(MIN_GRADE), 'max': str(MAX_GRADE)}, 'sections': sections})


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def records(request):
    """
    El estado del acta de las secciones de la facultad del Admin de Facultad (E7-04), de la más nueva
    a la más antigua. Solo trae las de su facultad: no hay forma de pedir las de otra. Con el acta
    cerrada (E7-05), las notas de la sección ya no se pueden cambiar.
    """
    sections = _faculty_sections(request).order_by(
        '-academic_period__year', '-academic_period__term', 'course__code', 'number'
    )
    return Response([_record_data(section) for section in sections])


def _faculty_sections(request):
    """Las secciones de la facultad del Admin de Facultad, con lo que muestran las actas y la auditoría."""
    faculty = request.user.role_assignments.get(role=Role.FACULTY_ADMIN).faculty
    return (
        Section.objects.filter(course__program__faculty=faculty)
        .select_related('course__program', 'academic_period', 'professor__profile')
        .annotate(changes_count=Count('evaluations__grades__changes'))
    )


def _record_data(section):
    return {
        **_section_data(section),
        'program': section.course.program.name,
        'grades_deadline': section.academic_period.grades_deadline,
        'professor': section.professor and user_data(section.professor),
        'changes_count': section.changes_count,
    }


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def grade_changes(request, pk):
    """
    El historial de modificaciones de las notas de una sección de la facultad del Admin de Facultad
    (E7-02), en orden cronológico: de qué evaluación y alumno es cada cambio, el valor anterior y el
    nuevo, quién lo hizo, cuándo y el motivo. Una sección de otra facultad responde 404, igual que una
    que no existe.
    """
    section = _get_or_404(_faculty_sections(request), SECTION_NOT_FOUND, pk=pk)
    changes = (
        GradeChange.objects.filter(grade__evaluation__section=section)
        .select_related('grade__evaluation', 'grade__enrollment__student__profile', 'changed_by__profile')
        .order_by('changed_at', 'pk')
    )
    return Response(
        {
            'section': _record_data(section),
            'changes': [
                {
                    'id': change.pk,
                    'evaluation': {'id': change.grade.evaluation_id, 'name': change.grade.evaluation.name},
                    'student': user_data(change.grade.enrollment.student),
                    # Un alumno que se desinscribió después del cambio sigue en el historial, marcado.
                    'enrolled': change.grade.enrollment.is_active,
                    'previous_value': str(change.previous_value),
                    'new_value': str(change.new_value),
                    'changed_by': user_data(change.changed_by),
                    'changed_at': change.changed_at,
                    'reason': change.reason,
                }
                for change in changes
            ],
        }
    )


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def section_audit(request, pk):
    """
    La revisión de una sección de la facultad del Admin de Facultad antes de que se cierre su acta
    (E7-03): el estado del acta, de las notas y de la asistencia (con los alumnos bajo la asistencia
    mínima de la universidad), y las correcciones de asistencia.
    Los cambios de notas están en `grade_changes` (E7-02). Solo consulta: los problemas los detecta
    la pantalla con estos datos. Una sección de otra facultad o de otra universidad responde 404,
    igual que una que no existe.

    Cuentan los alumnos inscritos hoy, como en el libro de notas (E6-07) y en la asistencia
    consolidada (E5-04).
    """
    section = _get_or_404(_faculty_sections(request), SECTION_NOT_FOUND, pk=pk)
    evaluations = list(section.evaluations.all())
    enrollments = list(section.enrollments.filter(is_active=True).select_related('student__profile'))

    # Notas: cuántas hay en cada estado y qué evaluaciones le faltan a cada alumno (sin nota oficial).
    status_counts = dict.fromkeys(Grade.Status.values, 0)
    official = set()
    for enrollment_id, evaluation_id, grade_status in Grade.objects.filter(
        evaluation__section=section, enrollment__in=enrollments
    ).values_list('enrollment_id', 'evaluation_id', 'status'):
        status_counts[grade_status] += 1
        if grade_status == Grade.Status.OFFICIAL:
            official.add((enrollment_id, evaluation_id))
    incomplete = []
    for enrollment in enrollments:
        missing = [evaluation.name for evaluation in evaluations if (enrollment.pk, evaluation.pk) not in official]
        if missing:
            incomplete.append({'student': user_data(enrollment.student), 'missing': missing})

    # Asistencia de la sección: las marcas de todos los inscritos sumadas, con la regla de E5-04, como los
    # reportes (punto 12 del acuerdo de indicadores). Debajo del mínimo de la universidad queda cada alumno
    # con marcas cuyo porcentaje (E5-04) es menor.
    totals = student_totals(section)
    marked = [(enrollment, totals[enrollment.pk]) for enrollment in enrollments if enrollment.pk in totals]
    section_counts = dict.fromkeys(AttendanceStatus.values, 0)
    for _, counts in marked:
        for mark, total in counts.items():
            section_counts[mark] += total
    minimum = section.academic_period.university.min_attendance
    below = []
    for enrollment, counts in marked:
        percentage = attendance_percentage(**counts)
        if percentage < minimum:
            below.append({'student': user_data(enrollment.student), 'percentage': percentage})
    corrections = (
        AttendanceEvent.objects.filter(record__class_session__section=section)
        .select_related('record__class_session', 'record__enrollment__student__profile', 'user__profile')
        .order_by('created_at', 'pk')
    )
    labels = dict(AttendanceStatus.choices)

    return Response(
        {
            'section': {**_record_data(section), 'course_id': section.course_id},
            'students': len(enrollments),
            'grades': {
                'evaluations': [evaluation_data(evaluation) for evaluation in evaluations],
                'weights': weights_summary(evaluations),
                'counts': status_counts,
                'incomplete': incomplete,
            },
            'attendance': {
                'classes': section.class_sessions.count(),
                'average': attendance_percentage(**section_counts),
                'minimum': minimum,
                'below': below,
                'corrections': [
                    {
                        'id': event.pk,
                        'date': event.record.class_session.date,
                        'student': user_data(event.record.enrollment.student),
                        'enrolled': event.record.enrollment.is_active,
                        'previous_status': labels[event.previous_status],
                        'new_status': labels[event.new_status],
                        'changed_by': user_data(event.user),
                        'changed_at': event.created_at,
                    }
                    for event in corrections
                ],
            },
        }
    )
