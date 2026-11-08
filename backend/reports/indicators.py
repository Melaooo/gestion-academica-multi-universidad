from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Count

from academics.models import Enrollment, Section
from attendance.models import AttendanceRecord
from attendance.services import attendance_percentage
from grades.models import Grade
from grades.services import compute_average
from organization.models import Faculty, Program


def professor_sections(universities, period=None):
    """
    Secciones con profesor asignado (E2-15) de esas universidades, base de los reportes del
    Directorio (E10-01 y E10-07). `period` filtra a un único período académico.
    """
    sections = Section.objects.filter(professor__isnull=False, academic_period__university__in=universities)
    if period is not None:
        sections = sections.filter(academic_period=period)
    return sections


def _quantize_grade(value):
    return str(value.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP))


def _enrollment_averages(sections):
    """
    Promedio ponderado de cada inscripción activa de `sections`, el mismo cálculo que el libro
    de notas y «mis notas» (ver `grades.services.compute_average`): no es el promedio plano de
    las notas, sino el promedio de cada alumno según la ponderación vigente de su sección.

    Devuelve pares `(section, average)`, para que quien junte los resultados (en total o por
    profesor) decida cómo agruparlos. Una inscripción sin ninguna nota oficial, o de una sección
    cuyas ponderaciones no suman 100 %, no aporta ningún promedio.
    """
    averages = []
    for section in sections.prefetch_related('evaluations'):
        evaluations = list(section.evaluations.all())
        if not evaluations:
            continue
        official_by_enrollment = defaultdict(dict)
        grades = Grade.objects.filter(
            status=Grade.Status.OFFICIAL, evaluation__section=section, enrollment__is_active=True
        ).values('enrollment_id', 'evaluation_id', 'value')
        for row in grades:
            official_by_enrollment[row['enrollment_id']][row['evaluation_id']] = row['value']
        for official in official_by_enrollment.values():
            average, _ = compute_average(evaluations, official)
            if average is not None:
                averages.append((section, average))
    return averages


def grade_average(sections):
    """
    Nota oficial promedio de `sections`: el promedio de los promedios ponderados de cada
    inscripción activa (ver `_enrollment_averages`), o None si ninguna tiene nota oficial.
    """
    averages = [average for _, average in _enrollment_averages(sections)]
    if not averages:
        return None
    return _quantize_grade(sum(averages) / len(averages))


def attendance_rate(sections):
    """Porcentaje de asistencia de las clases de `sections` (ver attendance.services.attendance_percentage)."""
    rows = AttendanceRecord.objects.filter(class_session__section__in=sections).values('status').annotate(total=Count('id'))
    counts = {row['status']: row['total'] for row in rows}
    return attendance_percentage(present=counts.get('present', 0), absent=counts.get('absent', 0), excused=counts.get('excused', 0))


def professor_report(sections):
    """
    Indicadores académicos por profesor (E10-07): secciones a cargo, nota oficial promedio y
    porcentaje de asistencia, calculados sobre `sections` (ya filtradas por universidad y
    período). No incorpora evaluaciones docentes de alumnos, que no existen en la plataforma.
    """
    by_professor = {
        row['professor_id']: {
            'professor': {
                'id': row['professor_id'],
                'email': row['professor__email'],
                # Sin UserProfile (cuenta de prueba sin datos de perfil), se usa el correo.
                'full_name': row['professor__profile__full_name'] or row['professor__email'],
            },
            'university': {
                'id': row['academic_period__university_id'],
                'name': row['academic_period__university__name'],
            },
            'sections_count': row['sections_count'],
            'average_grade': None,
            'attendance_percentage': None,
        }
        for row in (
            sections.values(
                'professor_id',
                'professor__email',
                'professor__profile__full_name',
                'academic_period__university_id',
                'academic_period__university__name',
            ).annotate(sections_count=Count('id'))
        )
    }

    averages_by_professor = defaultdict(list)
    for section, average in _enrollment_averages(sections):
        averages_by_professor[section.professor_id].append(average)
    for professor_id, averages in averages_by_professor.items():
        entry = by_professor.get(professor_id)
        if entry is not None:
            entry['average_grade'] = _quantize_grade(sum(averages) / len(averages))

    attendance_counts = {}
    rows = (
        AttendanceRecord.objects.filter(class_session__section__in=sections)
        .values('class_session__section__professor_id', 'status')
        .annotate(total=Count('id'))
    )
    for row in rows:
        counts = attendance_counts.setdefault(row['class_session__section__professor_id'], {})
        counts[row['status']] = row['total']
    for professor_id, counts in attendance_counts.items():
        entry = by_professor.get(professor_id)
        if entry is not None:
            entry['attendance_percentage'] = attendance_percentage(
                present=counts.get('present', 0),
                absent=counts.get('absent', 0),
                excused=counts.get('excused', 0),
            )

    return sorted(by_professor.values(), key=lambda entry: entry['professor']['email'])


def summary(universities, sections):
    """
    Resumen consolidado del Directorio (E10-01 a E10-03): estructura institucional (universidades,
    facultades, carreras) e indicadores académicos en total, no por profesor como professor_report().

    `sections` ya viene filtrada por universidad y período (ver reports.views._resolve_period):
    los conteos institucionales no tienen período, así que se calculan aparte, sobre `universities`.
    """
    return {
        'universities_count': universities.count(),
        'faculties_count': Faculty.objects.filter(university__in=universities).count(),
        'programs_count': Program.objects.filter(faculty__university__in=universities).count(),
        'sections_count': sections.count(),
        'professors_count': sections.values('professor_id').distinct().count(),
        'students_count': Enrollment.objects.filter(is_active=True, section__in=sections).values('student_id').distinct().count(),
        'average_grade': grade_average(sections),
        'attendance_percentage': attendance_rate(sections),
    }
