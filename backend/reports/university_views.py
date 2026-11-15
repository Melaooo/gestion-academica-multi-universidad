from collections import defaultdict

from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from academics.models import AcademicPeriod, Course, Section
from accounts.models import Role
from accounts.permissions import HasRole
from institutions.models import University
from organization.models import Faculty, Program
from organization.views import FACULTY_NOT_FOUND, PROGRAM_NOT_FOUND, UNIVERSITY_NOT_FOUND, _get_or_404

from . import indicators
from .params import int_param
from .periods import default_period

UNIVERSITY_REQUIRED = 'Este campo es obligatorio para el SuperAdmin.'

# Caminos desde una marca de asistencia hasta lo que agrupa cada tabla (ver `indicators.attendance_rates`).
RECORD_TO_FACULTY = 'class_session__section__course__program__faculty_id'
RECORD_TO_PROGRAM = 'class_session__section__course__program_id'
RECORD_TO_COURSE = 'class_session__section__course_id'


def _target_university(request):
    """
    La universidad que se reporta (E10-05). El Admin de Universidad siempre ve la suya, y si envía
    `?university=` se ignora. El SuperAdmin no tiene universidad propia y debe indicar una con
    `?university=<id>`: sin él responde 400, y con una que no existe, 404. Así los reportes nunca
    mezclan universidades.
    """
    user = request.user
    if not user.has_role(Role.SUPERADMIN):
        return user.university
    university_id = int_param(request, 'university')
    if university_id is None:
        raise ValidationError({'university': UNIVERSITY_REQUIRED})
    return _get_or_404(University.objects.all(), UNIVERSITY_NOT_FOUND, pk=university_id)


def _university_periods(university):
    """Los períodos de la universidad, del más reciente al más antiguo (también los desactivados, punto 16)."""
    return AcademicPeriod.objects.filter(university=university).order_by('-year', '-term')


def _resolve_period(request, university):
    """
    El período pedido por `?period=<id>`, validado contra los de la universidad, y si se pidió uno y
    no calzó (para que el reporte no ignore el filtro en silencio, sino que lo trate como «sin
    datos»). `(period, found)`: `found` es True tanto si no se pidió ningún período como si el
    pedido calzó. Sin `?period=` el reporte abarca todos los períodos: el período por defecto
    (punto 17) lo propone `university_periods` y lo envía el frontend.
    """
    period_id = int_param(request, 'period')
    if period_id is None:
        return None, True
    period = _university_periods(university).filter(pk=period_id).first()
    return period, period is not None


def _university_sections(university):
    """
    Las secciones que entran al reporte (E10-05): las de las facultades activas de la universidad.
    Dentro de una facultad activa cuentan también las carreras, cursos, secciones y períodos
    desactivados (punto 16).
    """
    return Section.objects.filter(
        academic_period__university=university,
        course__program__faculty__is_active=True,
    ).select_related('course__program__faculty', 'academic_period').prefetch_related('evaluations')


def _university_programs(university):
    """
    Las carreras que entran al reporte por carrera (E10-06): las activas de las facultades activas
    de la universidad, el mismo criterio de `_university_sections` para las facultades. Sirve tanto
    para listar las filas como para responder 404 al abrir una carrera fuera de ellas.
    """
    return Program.objects.filter(
        faculty__university=university, faculty__is_active=True, is_active=True
    ).select_related('faculty')


def _period_sections(sections, period, found):
    """Acota `sections` al período del reporte: ninguna si el pedido no calzó, ver `_resolve_period`."""
    if not found:
        return sections.none()
    if period is not None:
        return sections.filter(academic_period=period)
    return sections


def _results_by(sections, key):
    """
    Los `EnrollmentAverage` de `sections` agrupados por `key(section)`: la facultad, la carrera o el
    curso de cada sección. Cada inscripción cuenta una vez por sección (punto 14). Las notas y las
    inscripciones de todas las secciones se piden juntas (ver `indicators.enrollment_averages_by_section`),
    para que «Todos los períodos» no haga dos consultas por cada sección de la universidad.
    """
    sections = list(sections)
    results_by_section = indicators.enrollment_averages_by_section(sections)
    grouped = defaultdict(list)
    for section in sections:
        grouped[key(section)].extend(results_by_section[section.pk])
    return grouped


def _summary(results, attendance):
    """
    Los indicadores de una fila de la tabla: los de notas de `indicators.group_summary` (un grupo sin
    inscripciones sale con la razón de cada uno) más `attendance_rate`, el porcentaje de asistencia.
    """
    return {**indicators.group_summary(results), 'attendance_rate': attendance}


def _course_rows(sections):
    """
    Las filas de una tabla por curso: una por cada curso con alguna sección en `sections`, ordenadas
    por sigla, con los mismos indicadores que las filas por facultad o por carrera (ver `_summary`).
    La comparten el reporte de los cursos de una facultad (E10-05) y el de los cursos de una carrera
    (E10-06), para que las dos tablas tengan siempre la misma forma.
    """
    results = _results_by(sections, lambda section: section.course_id)
    attendance = indicators.attendance_rates(sections, RECORD_TO_COURSE)
    no_attendance = indicators.indicator(None, indicators.NO_ATTENDANCE)

    courses = Course.objects.filter(pk__in=sections.values('course_id')).select_related('program').order_by('code')
    return [
        {
            'course': {
                'id': course.pk,
                'code': course.code,
                'name': course.name,
                'program': {'id': course.program_id, 'name': course.program.name},
            },
            'summary': _summary(results.get(course.pk, []), attendance.get(course.pk, no_attendance)),
        }
        for course in courses
    ]


def _university_data(university):
    return {'id': university.pk, 'name': university.name}


def _period_data(period):
    return None if period is None else {'id': period.pk, 'code': period.code}


def _program_data(program):
    """
    Una carrera en la respuesta, con su facultad: dos facultades pueden tener carreras con el mismo
    nombre, y la facultad es la que las distingue en la tabla (E10-06).
    """
    return {
        'id': program.pk,
        'name': program.name,
        'faculty': {'id': program.faculty_id, 'name': program.faculty.name},
    }


@api_view(['GET'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def university_periods(request):
    """
    Períodos de la universidad del Admin de Universidad, para filtrar sus reportes (E10-05). El
    SuperAdmin indica la universidad con `?university=<id>`. `is_default` marca el período que se
    muestra al abrir el reporte (punto 17): el activo más cercano a hoy (ver `periods.default_period`);
    ninguno si no hay períodos activos.
    """
    periods = list(_university_periods(_target_university(request)))
    default = default_period(periods)
    return Response([
        {
            'id': period.pk,
            'code': period.code,
            'is_active': period.is_active,
            'is_default': default is not None and period.pk == default.pk,
        }
        for period in periods
    ])


@api_view(['GET'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def faculty_performance(request):
    """
    Rendimiento por facultad de la universidad del Admin de Universidad (E10-05): una fila por
    facultad activa con los mismos indicadores de notas y asistencia, para compararlas. Una facultad
    sin datos aparece igual, con la razón de cada indicador (punto 19 y 20).

    Se puede acotar a un período con `?period=<id>`: un id que no es un número entero responde 400, y
    uno que no es de la universidad no deja ninguna sección. Un Admin de Universidad nunca ve datos de
    otra universidad; el SuperAdmin indica la suya con `?university=<id>`.
    """
    university = _target_university(request)
    period, found = _resolve_period(request, university)
    sections = _period_sections(_university_sections(university), period, found)

    results = _results_by(sections, lambda section: section.course.program.faculty_id)
    attendance = indicators.attendance_rates(sections, RECORD_TO_FACULTY)
    no_attendance = indicators.indicator(None, indicators.NO_ATTENDANCE)

    faculties = Faculty.objects.filter(university=university, is_active=True).order_by('name')
    return Response({
        'university': _university_data(university),
        'period': _period_data(period),
        'faculties': [
            {
                'faculty': {'id': faculty.pk, 'name': faculty.name},
                'summary': _summary(results.get(faculty.pk, []), attendance.get(faculty.pk, no_attendance)),
            }
            for faculty in faculties
        ],
    })


@api_view(['GET'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def faculty_course_performance(request, pk):
    """
    Rendimiento por curso de una facultad de la universidad del Admin de Universidad (E10-05), con los
    mismos indicadores que `faculty_performance`. Solo salen los cursos con alguna sección en el
    período pedido: uno sin secciones no tiene nada que comparar. Una facultad de otra universidad,
    desactivada o que no existe responde 404. Acepta `?period=` y `?university=` como
    `faculty_performance`.
    """
    university = _target_university(request)
    faculty = _get_or_404(
        Faculty.objects.filter(university=university, is_active=True), FACULTY_NOT_FOUND, pk=pk
    )
    period, found = _resolve_period(request, university)
    sections = _period_sections(
        _university_sections(university).filter(course__program__faculty=faculty), period, found
    )

    return Response({
        'university': _university_data(university),
        'period': _period_data(period),
        'faculty': {'id': faculty.pk, 'name': faculty.name},
        'courses': _course_rows(sections),
    })


@api_view(['GET'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def program_performance(request):
    """
    Rendimiento por carrera de la universidad del Admin de Universidad (E10-06): una fila por carrera
    activa de una facultad activa, con los mismos indicadores de notas y asistencia que el reporte por
    facultad, para compararlas. Una carrera sin datos aparece igual, con la razón de cada indicador
    (puntos 19 y 20). Dentro de una carrera activa cuentan también sus cursos, secciones y períodos
    desactivados (punto 16). Las filas se ordenan por facultad y luego por nombre.

    Acepta `?period=` y `?university=` como `faculty_performance`: un Admin de Universidad nunca ve
    datos de otra universidad, y el SuperAdmin indica la suya.
    """
    university = _target_university(request)
    period, found = _resolve_period(request, university)
    # Las secciones de carreras desactivadas no tienen fila: no vale la pena calcular sus notas.
    sections = _period_sections(
        _university_sections(university).filter(course__program__is_active=True), period, found
    )

    results = _results_by(sections, lambda section: section.course.program_id)
    attendance = indicators.attendance_rates(sections, RECORD_TO_PROGRAM)
    no_attendance = indicators.indicator(None, indicators.NO_ATTENDANCE)

    programs = _university_programs(university).order_by('faculty__name', 'name')
    return Response({
        'university': _university_data(university),
        'period': _period_data(period),
        'programs': [
            {
                'program': _program_data(program),
                'summary': _summary(results.get(program.pk, []), attendance.get(program.pk, no_attendance)),
            }
            for program in programs
        ],
    })


@api_view(['GET'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def program_course_performance(request, pk):
    """
    Rendimiento por curso de una carrera de la universidad del Admin de Universidad (E10-06), con los
    mismos indicadores que `program_performance`. Como en `faculty_course_performance`, solo salen
    los cursos con alguna sección en el período pedido. Una carrera de otra universidad, desactivada,
    de una facultad desactivada o que no existe responde 404. Acepta `?period=` y `?university=` como
    `faculty_performance`.
    """
    university = _target_university(request)
    program = _get_or_404(_university_programs(university), PROGRAM_NOT_FOUND, pk=pk)
    period, found = _resolve_period(request, university)
    sections = _period_sections(
        _university_sections(university).filter(course__program=program), period, found
    )
    return Response({
        'university': _university_data(university),
        'period': _period_data(period),
        'program': _program_data(program),
        'courses': _course_rows(sections),
    })
