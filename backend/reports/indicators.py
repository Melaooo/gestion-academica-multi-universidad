from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal
from typing import NamedTuple

from django.db.models import Count, F, Q

from academics.models import Enrollment, Section
from attendance.models import AttendanceRecord, AttendanceStatus
from attendance.services import attendance_percentage
from grades.models import Grade
from grades.serializers import evaluation_data
from grades.services import compute_average, weights_summary
from organization.models import Faculty, Program

# Nota mínima para aprobar, una sola para todas las universidades (acuerdo común de indicadores, punto 26).
# Se compara con el promedio ya redondeado a un decimal: ver `is_passing`.
PASSING_GRADE = Decimal('4.0')

# Razones por las que una inscripción no tiene promedio (punto 24): sin notas oficiales, o con
# ponderaciones que no suman 100 % en su sección.
NO_GRADES = 'no_grades'
INVALID_WEIGHTS = 'invalid_weights'

# Razón por la que un grupo no tiene porcentaje de asistencia: ninguna marca registrada (punto 24).
NO_ATTENDANCE = 'no_attendance'


def professor_sections(universities, period=None):
    """
    Secciones con profesor asignado (E2-15) de esas universidades, base de los reportes del
    Directorio (E10-01 y E10-07). `period` filtra a un único período académico.
    """
    sections = Section.objects.filter(professor__isnull=False, academic_period__university__in=universities)
    if period is not None:
        sections = sections.filter(academic_period=period)
    return sections


def round_average(value):
    """
    Un promedio redondeado a un decimal, con la mitad hacia arriba (3,95 pasa a 4,0). Las notas
    tienen un decimal, pero el promedio ponderado se calcula con más (4,8 al 40 % y 3,4 al 60 % da
    3,96) y recién ahí se redondea. Es la regla de los indicadores de E10-04 (`group_summary`); no
    cambia lo que calculan el libro de notas ni el resumen del Directorio.
    """
    return value.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)


def quantize_percentage(value):
    """Un porcentaje de 0 a 100 como texto, con un decimal y la mitad hacia arriba (punto 25)."""
    return str(value.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP))


def _rate(count, total):
    """`count` sobre `total` como porcentaje con un decimal, o None si no hay inscripciones (`total` es 0)."""
    if total == 0:
        return None
    return quantize_percentage(Decimal(count * 100) / total)


def _quantize_grade(value):
    return str(value.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP))


def is_passing(average):
    """
    Si un promedio aprueba: se redondea a un decimal, con la mitad hacia arriba, y recién ahí se
    compara con `PASSING_GRADE`. Por eso 3,95 aprueba (queda en 4,0) y 3,94 no (queda en 3,9).
    """
    return round_average(average) >= PASSING_GRADE


class EnrollmentAverage(NamedTuple):
    """
    El resultado de una inscripción activa en el cálculo de promedios: `grades` son sus notas
    OFICIALES por id de evaluación; `average` y `evaluated` salen de `compute_average`; `reason`
    es None si hay promedio, y si no, `INVALID_WEIGHTS` o `NO_GRADES`.
    """

    section: Section
    enrollment_id: int
    grades: dict
    average: Decimal | None
    evaluated: Decimal
    reason: str | None


def section_enrollment_averages(section):
    """
    Una `EnrollmentAverage` por cada inscripción activa de `section` (punto 15), también las que
    no tienen promedio: así quien agrupa puede contarlas aparte y decir por qué (punto 4). Solo
    cuentan las notas oficiales (punto 1) y el promedio es el mismo cálculo que el libro de notas
    y «mis notas» (ver `grades.services.compute_average`): no es el promedio plano de las notas,
    sino el de cada alumno según la ponderación vigente de su sección.

    Si las ponderaciones de la sección no suman 100 %, la razón es `INVALID_WEIGHTS` para todas sus
    inscripciones, aunque tengan notas; si suman 100 % y el alumno aún no tiene ninguna nota
    ponderada, es `NO_GRADES`.
    """
    evaluations = list(section.evaluations.all())
    weights_valid = weights_summary(evaluations)['valid']
    official_by_enrollment = defaultdict(dict)
    grades = Grade.objects.filter(
        status=Grade.Status.OFFICIAL, evaluation__section=section, enrollment__is_active=True
    ).values_list('enrollment_id', 'evaluation_id', 'value')
    for enrollment_id, evaluation_id, value in grades:
        official_by_enrollment[enrollment_id][evaluation_id] = value

    results = []
    for enrollment_id in section.enrollments.filter(is_active=True).values_list('pk', flat=True):
        official = official_by_enrollment.get(enrollment_id, {})
        average, evaluated = compute_average(evaluations, official)
        if average is not None:
            reason = None
        elif not weights_valid:
            reason = INVALID_WEIGHTS
        else:
            reason = NO_GRADES
        results.append(EnrollmentAverage(section, enrollment_id, official, average, evaluated, reason))
    return results


def enrollment_averages_by_section(sections):
    """
    Lo mismo que `section_enrollment_averages`, para varias secciones a la vez: `{id de la sección:
    [EnrollmentAverage, ...]}`. Pide las inscripciones y las notas de todas con una sola consulta
    cada una, en vez de dos por sección, así que sirve a los reportes que recorren todas las
    secciones de una universidad. Da los mismos resultados (hay una prueba que los compara).

    `sections` es una lista de secciones con sus evaluaciones ya cargadas
    (`prefetch_related('evaluations')`). Las inscripciones de cada sección salen en el orden de la
    consulta, no necesariamente el de `section_enrollment_averages`.
    """
    section_ids = [section.pk for section in sections]
    official = defaultdict(lambda: defaultdict(dict))
    grades = Grade.objects.filter(
        status=Grade.Status.OFFICIAL, evaluation__section__in=section_ids, enrollment__is_active=True
    ).values_list('evaluation__section_id', 'enrollment_id', 'evaluation_id', 'value')
    for section_id, enrollment_id, evaluation_id, value in grades:
        official[section_id][enrollment_id][evaluation_id] = value

    enrollment_ids = defaultdict(list)
    enrollments = Enrollment.objects.filter(section__in=section_ids, is_active=True).values_list('section_id', 'pk')
    for section_id, enrollment_id in enrollments:
        enrollment_ids[section_id].append(enrollment_id)

    results = {}
    for section in sections:
        evaluations = list(section.evaluations.all())
        weights_valid = weights_summary(evaluations)['valid']
        results[section.pk] = []
        for enrollment_id in enrollment_ids[section.pk]:
            grades_of_enrollment = official[section.pk].get(enrollment_id, {})
            average, evaluated = compute_average(evaluations, grades_of_enrollment)
            if average is not None:
                reason = None
            elif not weights_valid:
                reason = INVALID_WEIGHTS
            else:
                reason = NO_GRADES
            results[section.pk].append(
                EnrollmentAverage(section, enrollment_id, grades_of_enrollment, average, evaluated, reason)
            )
    return results


def _enrollment_averages(sections):
    """
    Pares `(section, average)` de las inscripciones activas de `sections` que tienen promedio, para
    que quien junte los resultados (en total o por profesor) decida cómo agruparlos. Una inscripción
    sin promedio (ver `section_enrollment_averages`) no aporta ninguno.
    """
    return [
        (section, result.average)
        for section in sections.prefetch_related('evaluations')
        for result in section_enrollment_averages(section)
        if result.average is not None
    ]


def grade_average(sections):
    """
    Nota oficial promedio de `sections`: el promedio de los promedios ponderados de cada
    inscripción activa (ver `_enrollment_averages`), o None si ninguna tiene nota oficial.
    """
    averages = [average for _, average in _enrollment_averages(sections)]
    if not averages:
        return None
    return _quantize_grade(sum(averages) / len(averages))


def indicator(value, reason=None):
    """
    Un indicador como lo devuelven todos los reportes (punto 24): con valor, `reason` es null; sin
    valor, `value` es null y `reason` es el código de por qué falta (`NO_GRADES`, `INVALID_WEIGHTS`).
    """
    return {'value': value, 'reason': None if value is not None else reason}


def _no_average_reason(results):
    """
    La razón de que un grupo no tenga ningún promedio (punto 4), a partir de sus `EnrollmentAverage`:
    `INVALID_WEIGHTS` si todas las inscripciones excluidas lo están por ponderaciones inválidas, y
    `NO_GRADES` en cualquier otro caso, también si el grupo no tiene inscripciones.
    """
    excluded = [result.reason for result in results if result.average is None]
    if excluded and all(reason == INVALID_WEIGHTS for reason in excluded):
        return INVALID_WEIGHTS
    return NO_GRADES


def group_summary(results):
    """
    Resumen de notas de un grupo de inscripciones (puntos 3 a 7 y 14): el de un curso, con las
    inscripciones de todas sus secciones, o el de una sola sección. `results` son las
    `EnrollmentAverage` del grupo (ver `section_enrollment_averages`). Las inscripciones sin
    promedio quedan fuera de todos los indicadores y se informan aparte, por razón (punto 4).

    Devuelve un diccionario con cinco indicadores `{"value", "reason"}` (ver `indicator`):
    - `average`: promedio de los promedios de cada inscripción (punto 3), con dos decimales.
    - `passing_rate`: % de inscripciones con promedio que aprueban sobre las que tienen promedio
      (punto 5), de 0 a 100 con un decimal. Aprueba quien cumple `is_passing`: el promedio se
      redondea a un decimal antes de compararlo con `PASSING_GRADE`. Es «a la fecha»: mide quién
      va aprobando hoy.
    - `min` y `max`: el menor y el mayor de esos promedios (punto 6), con dos decimales.
    - `average_progress`: promedio del `evaluated_weight` de las inscripciones con promedio
      (punto 7), de 0 a 100 con un decimal. Indica qué tan firme es el promedio: con poco avance,
      es un promedio parcial.

    Si ninguna inscripción tiene promedio, los cinco salen con valor null y la razón de
    `_no_average_reason`. Además, `enrollments` cuenta las inscripciones: `total`, `with_average` y
    `without_average`, esta última desglosada en `no_grades` e `invalid_weights`. Todos los
    números viajan como texto (punto 25), salvo los conteos.
    """
    with_average = [result for result in results if result.average is not None]
    without_average = [result for result in results if result.average is None]
    # Cada inscripción cuenta con su promedio oficial: el redondeo a un decimal (ver `round_average`).
    averages = [round_average(result.average) for result in with_average]

    enrollments = {
        'total': len(results),
        'with_average': len(with_average),
        'without_average': {
            NO_GRADES: sum(1 for result in without_average if result.reason == NO_GRADES),
            INVALID_WEIGHTS: sum(1 for result in without_average if result.reason == INVALID_WEIGHTS),
        },
    }

    names = ('average', 'passing_rate', 'min', 'max', 'average_progress')
    if averages:
        count = len(averages)
        passing = sum(1 for average in averages if is_passing(average))
        values = {
            'average': str(round_average(sum(averages) / count)),
            'passing_rate': quantize_percentage(Decimal(passing * 100) / count),
            'min': str(min(averages)),
            'max': str(max(averages)),
            'average_progress': quantize_percentage(sum(result.evaluated for result in with_average) / count),
        }
    else:
        values = dict.fromkeys(names)

    reason = _no_average_reason(results)
    summary = {name: indicator(values[name], reason) for name in names}
    summary['enrollments'] = enrollments
    return summary


def evaluation_indicators(section):
    """
    Indicadores de cada evaluación de `section` (puntos 8 a 10), en el orden de la sección. Cada una
    trae la evaluación (id, nombre, fecha y ponderación) y cinco indicadores `{"value", "reason"}`
    (ver `indicator`):
    - `average`, `min` y `max` de las notas OFICIALES de la evaluación, con un decimal. No dependen
      de las ponderaciones.
    - `official_rate` y `pending_rate`: % de las inscripciones activas de la sección con nota
      oficial y con nota pendiente de validación, por separado (punto 9), de 0 a 100 con un
      decimal. Una nota rechazada no cuenta en ninguno.

    Sin notas oficiales, `average`, `min` y `max` salen con `NO_GRADES`; sin inscripciones activas,
    los dos porcentajes también. `counts` trae los conteos (`enrollments`, `official` y `pending`),
    que sirven para el aviso de notas pendientes (punto 9): se muestra solo por evaluación y por
    curso (punto 10). Solo cuentan las inscripciones activas (punto 15).
    """
    enrollments = section.enrollments.filter(is_active=True).count()
    official = defaultdict(list)
    pending = defaultdict(int)
    grades = Grade.objects.filter(
        evaluation__section=section,
        enrollment__is_active=True,
        status__in=[Grade.Status.OFFICIAL, Grade.Status.PENDING],
    ).values_list('evaluation_id', 'status', 'value')
    for evaluation_id, status, value in grades:
        if status == Grade.Status.OFFICIAL:
            official[evaluation_id].append(value)
        else:
            pending[evaluation_id] += 1

    results = []
    for evaluation in section.evaluations.all():
        values = official[evaluation.pk]
        pending_count = pending[evaluation.pk]
        has_values = bool(values)
        results.append({
            'evaluation': evaluation_data(evaluation),
            'average': indicator(str(round_average(sum(values) / len(values))) if has_values else None, NO_GRADES),
            'min': indicator(str(min(values)) if has_values else None, NO_GRADES),
            'max': indicator(str(max(values)) if has_values else None, NO_GRADES),
            'official_rate': indicator(_rate(len(values), enrollments), NO_GRADES),
            'pending_rate': indicator(_rate(pending_count, enrollments), NO_GRADES),
            'counts': {'enrollments': enrollments, 'official': len(values), 'pending': pending_count},
        })
    return results


def attendance_rate(sections):
    """Porcentaje de asistencia de las clases de `sections` (ver attendance.services.attendance_percentage)."""
    rows = AttendanceRecord.objects.filter(class_session__section__in=sections).values('status').annotate(total=Count('id'))
    counts = {row['status']: row['total'] for row in rows}
    return attendance_percentage(present=counts.get('present', 0), absent=counts.get('absent', 0), excused=counts.get('excused', 0))


def attendance_rates(sections, group_field):
    """
    Porcentaje de asistencia de `sections` agrupado según `group_field`, el camino desde una marca
    de asistencia hasta lo que se agrupa (por ejemplo `class_session__section__course_id`). Usa el
    mismo criterio que el resto del proyecto (`attendance.services.attendance_percentage`: E5-04,
    E5-06 y el Directorio, E10-01 y E10-07): presentes sobre todas las marcas, y Justificado cuenta
    como falta. Así una misma sección muestra el mismo porcentaje en todos los reportes. Se aparta
    del punto 13 del acuerdo de indicadores, que contaba el justificado como asistencia. Se suman
    las marcas de todas las secciones del grupo, sin promediar por alumno ni por sección
    (punto 12), y solo cuentan las marcas de inscripciones activas (punto 15).

    Devuelve un diccionario `{valor del grupo: indicador}` con el porcentaje entero de 0 a 100, como
    texto (ver `indicator`). Un grupo sin ninguna marca no aparece en el diccionario: quien lo
    usa debe completar esos casos con `indicator(None, NO_ATTENDANCE)`. Hace una sola consulta,
    con un `Count` por cada tipo de marca (punto 23).
    """
    rows = (
        AttendanceRecord.objects.filter(class_session__section__in=sections, enrollment__is_active=True)
        .order_by()
        .values(group=F(group_field))
        .annotate(
            present=Count('id', filter=Q(status=AttendanceStatus.PRESENT)),
            excused=Count('id', filter=Q(status=AttendanceStatus.EXCUSED)),
            absent=Count('id', filter=Q(status=AttendanceStatus.ABSENT)),
        )
    )
    rates = {}
    for row in rows:
        percentage = attendance_percentage(present=row['present'], absent=row['absent'], excused=row['excused'])
        rates[row['group']] = indicator(None if percentage is None else str(percentage), NO_ATTENDANCE)
    return rates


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
