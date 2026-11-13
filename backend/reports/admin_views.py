from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from academics.models import AcademicPeriod, Course, Section
from academics.serializers import CourseSerializer, user_data
from academics.views import COURSE_NOT_FOUND, SECTION_NOT_FOUND
from accounts.models import Role
from accounts.scoping import filter_by_university
from grades.models import MAX_GRADE, MIN_GRADE
from grades.serializers import evaluation_data
from grades.services import weights_summary
from grades.views import _section_data
from organization.permissions import IsFacultyAdmin
from organization.views import _get_or_404

from . import indicators
from .params import int_param
from .periods import default_period


def _faculty_admin_assignment(user):
    """
    La asignación de Admin de Facultad del usuario, con la facultad que administra. Las vistas de este
    módulo exigen `IsFacultyAdmin` (el rol y una facultad activa), así que aquí siempre existe.
    """
    return user.role_assignments.select_related('faculty').get(role=Role.FACULTY_ADMIN)


def _faculty_admin_sections(user):
    """Las secciones que el Admin de Facultad puede reportar (E10-04): las de los cursos de su facultad."""
    sections = Section.objects.select_related(
        'course__program__faculty__university',
        'academic_period',
    ).filter(course__program__faculty=_faculty_admin_assignment(user).faculty)
    return filter_by_university(sections, user)


def _faculty_admin_courses(user):
    """Los cursos que el Admin de Facultad puede reportar (E10-04): los de las carreras de su facultad."""
    courses = Course.objects.select_related('program__faculty__university').filter(
        program__faculty=_faculty_admin_assignment(user).faculty
    )
    return filter_by_university(courses, user)


def _faculty_admin_periods(user):
    """
    Los períodos que el Admin de Facultad puede elegir para filtrar sus reportes (E10-04): los de su
    universidad, porque un período es de la universidad y no de una facultad.
    """
    return filter_by_university(AcademicPeriod.objects.select_related('university'), user).order_by('-year', '-term')


def _resolve_period(request, user):
    """
    El período pedido por `?period=<id>`, ya validado contra los que el Admin de Facultad puede ver, y si
    se pidió uno y no calzó (para que la vista no ignore el filtro en silencio, sino que lo trate como
    «sin datos»). `(period, found)`: `found` es True tanto si no se pidió ningún período como si el pedido
    calzó. Es la versión del Admin de Facultad de `reports.views._resolve_period`, que acota al Directorio.
    """
    period_id = int_param(request, 'period')
    if period_id is None:
        return None, True
    period = _faculty_admin_periods(user).filter(pk=period_id).first()
    return period, period is not None


def _section_overview(section):
    """
    Lo que se ve de una sección en el reporte de notas (E10-04): sus datos, ponderaciones, resumen
    de notas e indicadores por evaluación. Devuelve ese diccionario y los `EnrollmentAverage` de la
    sección, para que el curso los junte en su propio resumen.
    """
    results = indicators.section_enrollment_averages(section)
    overview = {
        'section': _section_data(section),
        'weights': weights_summary(list(section.evaluations.all())),
        'summary': indicators.group_summary(results),
        'evaluations': indicators.evaluation_indicators(section),
    }
    return overview, results


def _section_students(section, results):
    """
    Una fila por alumno inscrito (E10-04), con su nota oficial en cada evaluación (null si no tiene) y
    su promedio. Solo cuentan las notas oficiales; las pendientes y las rechazadas no aparecen.
    """
    evaluations = list(section.evaluations.all())
    by_enrollment = {result.enrollment_id: result for result in results}
    enrollments = (
        section.enrollments.filter(pk__in=by_enrollment)
        .select_related('student__profile')
        .order_by('student__email')
    )

    students = []
    for enrollment in enrollments:
        result = by_enrollment[enrollment.pk]
        students.append({
            'enrollment': enrollment.pk,
            'student': user_data(enrollment.student),
            'grades': {
                str(evaluation.pk): (
                    str(result.grades[evaluation.pk]) if evaluation.pk in result.grades else None
                )
                for evaluation in evaluations
            },
            'average': None if result.average is None else str(result.average),
            'evaluated_weight': str(result.evaluated),
        })
    return students


def _course_report_data(course):
    """El curso del reporte, con su carrera y su facultad."""
    return {
        'id': course.pk,
        'code': course.code,
        'name': course.name,
        'program': {
            'id': course.program_id,
            'name': course.program.name,
        },
        'faculty': {
            'id': course.program.faculty_id,
            'name': course.program.faculty.name,
        },
    }


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def faculty_periods(request):
    """
    Períodos que el Admin de Facultad puede elegir en sus reportes (E10-04), del más reciente al más
    antiguo: los de su universidad con alguna sección de un curso de su facultad, más el período por
    defecto aunque no tenga ninguna. `is_default` marca ese período, el que se muestra al abrir el
    reporte: el activo más cercano a hoy entre todos los de la universidad (punto 17), la misma regla
    de los reportes del Admin de Universidad (ver `periods.default_period`). Si no hay períodos
    activos, ninguno lo lleva.

    Como todas las vistas de este módulo, exige `IsFacultyAdmin`: no deja pasar al SuperAdmin ni a
    quien tiene la facultad desactivada.
    """
    periods = list(_faculty_admin_periods(request.user))
    default = default_period(periods)
    with_sections = set(
        _faculty_admin_sections(request.user).values_list('academic_period_id', flat=True).distinct()
    )
    return Response([
        {
            'id': period.pk,
            'code': period.code,
            'university_id': period.university_id,
            'is_default': period == default,
        }
        for period in periods
        if period.pk in with_sections or period == default
    ])


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def faculty_courses(request):
    """
    Cursos de la facultad del Admin de Facultad, para elegir cuál reportar (E10-04), ordenados por
    sigla. Con `?period=<id>` quedan solo los que tienen alguna sección en ese período; como en
    `faculty_course_grade_report`, un id que no es un número entero responde 400, y uno que no es de
    la universidad del Admin de Facultad deja la lista vacía. Sin `?period=` salen todos.
    """
    courses = _faculty_admin_courses(request.user)
    period, found = _resolve_period(request, request.user)
    if not found:
        courses = courses.none()
    elif period is not None:
        courses = courses.filter(sections__academic_period=period).distinct()
    return Response(CourseSerializer(courses.order_by('code'), many=True).data)


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def faculty_course_grade_report(request, pk):
    """
    Reporte de notas de un curso de la facultad del Admin de Facultad (E10-04): un reporte por cada
    sección, de la más reciente a la más antigua. Las secciones no se combinan: cada una tiene sus
    propias evaluaciones y ponderaciones. Un curso de otra facultad o universidad responde 404.

    Se puede acotar a un período con `?period=<id>`: un id que no es un número entero responde 400, y
    uno que no es de la universidad del Admin de Facultad no deja ninguna sección.
    """
    course = _get_or_404(_faculty_admin_courses(request.user), COURSE_NOT_FOUND, pk=pk)
    period, found = _resolve_period(request, request.user)

    sections = course.sections.select_related('academic_period').prefetch_related('evaluations').order_by(
        '-academic_period__year', '-academic_period__term', 'number'
    )
    if not found:
        sections = sections.none()
    elif period is not None:
        sections = sections.filter(academic_period=period)

    overviews = [_section_overview(section) for section in sections]
    results = [result for _, section_results in overviews for result in section_results]
    pending = sum(
        item['counts']['pending'] for overview, _ in overviews for item in overview['evaluations']
    )

    return Response({
        'course': _course_report_data(course),
        'summary': indicators.group_summary(results),
        'pending_grades': pending,
        'sections': [overview for overview, _ in overviews],
    })


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def faculty_section_grade_report(request, pk):
    """
    Reporte de notas de una sección de la facultad del Admin de Facultad (E10-04). Una sección de otra
    facultad o de otra universidad responde 404, igual que una que no existe.
    """
    section = _get_or_404(_faculty_admin_sections(request.user), SECTION_NOT_FOUND, pk=pk)
    overview, results = _section_overview(section)
    return Response({
        **overview,
        'scale': {'min': str(MIN_GRADE), 'max': str(MAX_GRADE)},
        'students': _section_students(section, results),
    })
