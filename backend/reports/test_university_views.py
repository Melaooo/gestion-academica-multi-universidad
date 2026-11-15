from datetime import date
from unittest.mock import patch

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from academics.models import AcademicPeriod, Course, Enrollment, Section
from accounts.models import Role
from attendance.models import AttendanceStatus
from grades.models import Grade
from organization.models import Faculty, Program

from . import indicators
from .tests import ReportsScenario, add_user, create_period, create_section, grade, mark

FACULTIES_URL = '/api/reports/university/faculties/performance/'
COURSES_URL = '/api/reports/university/faculties/{}/courses/performance/'
PERIODS_URL = '/api/reports/university/periods/'
PROGRAMS_URL = '/api/reports/university/programs/performance/'
PROGRAM_COURSES_URL = '/api/reports/university/programs/{}/courses/performance/'

INGENIERIA = 'Facultad de Ingeniería'
MEDICINA = 'Facultad de Medicina'

CIVIL = 'Ingeniería Civil'
INDUSTRIAL = 'Ingeniería Industrial'
MEDICINA_PROGRAM = 'Medicina'


class UniversityScenario(ReportsScenario):
    """
    El escenario de reports (dos universidades) más lo necesario para comparar facultades. En la
    Universidad de Prueba:
    - Ingeniería: ana con 6,0 y beto con 4,0; su asistencia es 1 presente y 1 ausente (50 %).
    - Medicina: carla con 3,0; su asistencia es 1 justificada, 1 presente y 1 ausente (33 %: el justificado cuenta como falta).
    El cliente entra como Admin de Universidad de la Universidad de Prueba.
    """

    def setUp(self):
        super().setUp()
        self.ingenieria = self.section_a.course.program.faculty
        self.medicina = Faculty.objects.create(university=self.prueba, name=MEDICINA)
        program = Program.objects.create(faculty=self.medicina, name='Medicina')
        course = Course.objects.create(program=program, code='MED1001', name='Anatomía')
        self.section_med = Section.objects.create(
            course=course, academic_period=self.period_a, number=1, capacity=30, professor=self.profe_a
        )
        self.carla = add_user(self.prueba, 'carla', Role.STUDENT)
        self.carla_enrollment = Enrollment.objects.create(section=self.section_med, student=self.carla)
        grade(self.carla_enrollment, '3.0', Grade.Status.OFFICIAL, self.profe_a)
        for day, status in (
            (1, AttendanceStatus.EXCUSED),
            (2, AttendanceStatus.PRESENT),
            (3, AttendanceStatus.ABSENT),
        ):
            mark(self.section_med, self.profe_a, date(2026, 4, day), {self.carla_enrollment: status})

        self.rector = add_user(self.prueba, 'rector', Role.UNIVERSITY_ADMIN)
        self.client.force_login(self.rector)

    def rows(self, **params):
        """Las filas del reporte por facultad: `{nombre de la facultad: summary}`."""
        response = self.client.get(FACULTIES_URL, params)
        self.assertEqual(response.status_code, 200)
        return {row['faculty']['name']: row['summary'] for row in response.json()['faculties']}

    def course_rows(self, faculty, **params):
        """Las filas del reporte por curso de `faculty`: `{código del curso: summary}`."""
        response = self.client.get(COURSES_URL.format(faculty.pk), params)
        self.assertEqual(response.status_code, 200)
        return {row['course']['code']: row['summary'] for row in response.json()['courses']}


class FacultyPerformanceTests(UniversityScenario, TestCase):
    """Comparar el rendimiento de las facultades como Admin de Universidad (E10-05)."""

    # Permisos

    def test_sin_sesion_responde_403(self):
        self.client.logout()

        self.assertEqual(self.client.get(FACULTIES_URL).status_code, 403)

    def test_otro_rol_responde_403(self):
        self.client.force_login(self.profe_a)

        self.assertEqual(self.client.get(FACULTIES_URL).status_code, 403)

    # Alcance

    def test_solo_salen_las_facultades_de_su_universidad(self):
        response = self.client.get(FACULTIES_URL)
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body['university'], {'id': self.prueba.pk, 'name': 'Universidad de Prueba'})
        self.assertEqual([row['faculty']['name'] for row in body['faculties']], [INGENIERIA, MEDICINA])
        # La Universidad de Ensayo también tiene una «Facultad de Ingeniería», pero no es la de él.
        self.assertEqual([row['faculty']['id'] for row in body['faculties']][0], self.ingenieria.pk)

    def test_los_datos_de_otra_universidad_no_entran_a_los_indicadores(self):
        lucas = add_user(self.ensayo, 'lucas', Role.STUDENT)
        enrollment = Enrollment.objects.create(section=self.section_b, student=lucas)
        grade(enrollment, '1.0', Grade.Status.OFFICIAL, self.profe_b)
        mark(self.section_b, self.profe_b, date(2026, 4, 1), {enrollment: AttendanceStatus.ABSENT})

        ingenieria = self.rows()[INGENIERIA]

        self.assertEqual(ingenieria['average']['value'], '5.0')
        self.assertEqual(ingenieria['attendance_rate']['value'], '50')
        self.assertEqual(ingenieria['enrollments']['total'], 2)

    def test_el_admin_de_universidad_no_elige_otra_universidad(self):
        response = self.client.get(FACULTIES_URL, {'university': self.ensayo.pk})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['university']['id'], self.prueba.pk)

    def test_superadmin_sin_universidad_responde_400(self):
        self.client.force_login(self.superadmin)

        response = self.client.get(FACULTIES_URL)

        self.assertEqual(response.status_code, 400)
        self.assertIn('university', response.json())

    def test_superadmin_ve_la_universidad_que_indica(self):
        self.client.force_login(self.superadmin)

        response = self.client.get(FACULTIES_URL, {'university': self.ensayo.pk})
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body['university']['name'], 'Universidad de Ensayo')
        self.assertEqual([row['faculty']['name'] for row in body['faculties']], [INGENIERIA])
        self.assertEqual(body['faculties'][0]['summary']['enrollments']['total'], 0)

    def test_superadmin_con_universidad_inexistente_responde_404(self):
        self.client.force_login(self.superadmin)

        self.assertEqual(self.client.get(FACULTIES_URL, {'university': 99999}).status_code, 404)

    # Indicadores

    def test_indicadores_de_notas_de_cada_facultad(self):
        rows = self.rows()

        self.assertEqual(rows[INGENIERIA]['average'], {'value': '5.0', 'reason': None})
        self.assertEqual(rows[INGENIERIA]['passing_rate'], {'value': '100.0', 'reason': None})
        self.assertEqual(rows[INGENIERIA]['min'], {'value': '4.0', 'reason': None})
        self.assertEqual(rows[INGENIERIA]['max'], {'value': '6.0', 'reason': None})
        self.assertEqual(rows[INGENIERIA]['average_progress'], {'value': '100.0', 'reason': None})
        self.assertEqual(
            rows[INGENIERIA]['enrollments'],
            {'total': 2, 'with_average': 2, 'without_average': {'no_grades': 0, 'invalid_weights': 0}},
        )
        self.assertEqual(rows[MEDICINA]['average'], {'value': '3.0', 'reason': None})
        self.assertEqual(rows[MEDICINA]['passing_rate'], {'value': '0.0', 'reason': None})

    def test_el_justificado_cuenta_como_falta_igual_que_en_el_resto_del_proyecto(self):
        rows = self.rows()

        # Ingeniería: 1 presente de 2 marcas. Medicina: 1 presente de 3 marcas, porque el justificado
        # no es asistencia (como en E5-04, E5-06 y el Directorio).
        self.assertEqual(rows[INGENIERIA]['attendance_rate'], {'value': '50', 'reason': None})
        self.assertEqual(rows[MEDICINA]['attendance_rate'], {'value': '33', 'reason': None})

    def test_la_asistencia_coincide_con_la_del_directorio(self):
        medicina = indicators.attendance_rate(Section.objects.filter(pk=self.section_med.pk))

        self.assertEqual(self.rows()[MEDICINA]['attendance_rate']['value'], str(medicina))

    def test_una_inscripcion_desinscrita_no_cuenta_en_notas_ni_en_asistencia(self):
        Enrollment.objects.filter(pk=self.beto_enrollment.pk).update(is_active=False)

        ingenieria = self.rows()[INGENIERIA]

        self.assertEqual(ingenieria['enrollments']['total'], 1)
        self.assertEqual(ingenieria['average']['value'], '6.0')
        self.assertEqual(ingenieria['attendance_rate']['value'], '100')

    def test_una_facultad_sin_datos_aparece_con_la_razon_de_cada_indicador(self):
        Faculty.objects.create(university=self.prueba, name='Facultad de Derecho')

        derecho = self.rows()['Facultad de Derecho']

        self.assertEqual(derecho['average'], {'value': None, 'reason': 'no_grades'})
        self.assertEqual(derecho['passing_rate'], {'value': None, 'reason': 'no_grades'})
        self.assertEqual(derecho['attendance_rate'], {'value': None, 'reason': 'no_attendance'})
        self.assertEqual(derecho['enrollments']['total'], 0)

    def test_una_facultad_desactivada_no_aparece(self):
        Faculty.objects.filter(pk=self.medicina.pk).update(is_active=False)

        self.assertEqual(list(self.rows()), [INGENIERIA])

    # Período

    def test_el_periodo_acota_el_reporte(self):
        old = create_period(self.prueba, year=2025, term=AcademicPeriod.Term.FIRST)
        section = create_section(self.prueba, old, 1, self.profe_a)
        dani = add_user(self.prueba, 'dani', Role.STUDENT)
        grade(Enrollment.objects.create(section=section, student=dani), '2.0', Grade.Status.OFFICIAL, self.profe_a)

        # Sin período entran los tres alumnos (6,0, 4,0 y 2,0); con el período actual, solo ana y beto.
        self.assertEqual(self.rows()[INGENIERIA]['average']['value'], '4.0')
        response = self.client.get(FACULTIES_URL, {'period': self.period_a.pk})
        self.assertEqual(response.json()['period'], {'id': self.period_a.pk, 'code': '2026-20'})
        self.assertEqual(response.json()['faculties'][0]['summary']['average']['value'], '5.0')

    def test_un_periodo_de_otra_universidad_deja_el_reporte_sin_datos(self):
        response = self.client.get(FACULTIES_URL, {'period': self.period_b.pk})
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(body['period'])
        self.assertEqual([row['summary']['enrollments']['total'] for row in body['faculties']], [0, 0])

    def test_un_periodo_que_no_es_entero_responde_400(self):
        self.assertEqual(self.client.get(FACULTIES_URL, {'period': 'abc'}).status_code, 400)


class FacultyCoursePerformanceTests(UniversityScenario, TestCase):
    """Comparar los cursos de una facultad como Admin de Universidad (E10-05)."""

    def test_sin_sesion_responde_403(self):
        self.client.logout()

        self.assertEqual(self.client.get(COURSES_URL.format(self.ingenieria.pk)).status_code, 403)

    def test_otro_rol_responde_403(self):
        self.client.force_login(self.profe_a)

        self.assertEqual(self.client.get(COURSES_URL.format(self.ingenieria.pk)).status_code, 403)

    def test_indicadores_de_cada_curso_de_la_facultad(self):
        response = self.client.get(COURSES_URL.format(self.ingenieria.pk))
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body['faculty'], {'id': self.ingenieria.pk, 'name': INGENIERIA})
        self.assertEqual([row['course']['code'] for row in body['courses']], ['ICC4204'])
        self.assertEqual(body['courses'][0]['course']['program']['name'], 'Ingeniería Civil')
        summary = body['courses'][0]['summary']
        self.assertEqual(summary['average']['value'], '5.0')
        self.assertEqual(summary['attendance_rate']['value'], '50')

    def test_solo_salen_los_cursos_de_esa_facultad(self):
        self.assertEqual(list(self.course_rows(self.medicina)), ['MED1001'])

    def test_un_curso_sin_secciones_en_el_periodo_no_sale(self):
        Course.objects.create(program=self.section_a.course.program, code='ICC9999', name='Sin secciones')

        self.assertEqual(list(self.course_rows(self.ingenieria)), ['ICC4204'])

    def test_el_periodo_acota_los_cursos(self):
        old = create_period(self.prueba, year=2025, term=AcademicPeriod.Term.FIRST)
        other_course = Course.objects.create(
            program=self.section_a.course.program, code='ICC1001', name='Programación'
        )
        Section.objects.create(course=other_course, academic_period=old, number=1, capacity=30)

        self.assertEqual(list(self.course_rows(self.ingenieria)), ['ICC1001', 'ICC4204'])
        self.assertEqual(list(self.course_rows(self.ingenieria, period=self.period_a.pk)), ['ICC4204'])

    def test_un_curso_sin_inscripciones_sale_con_la_razon_de_cada_indicador(self):
        old = create_period(self.prueba, year=2025, term=AcademicPeriod.Term.FIRST)
        create_section(self.prueba, old, 1, self.profe_a)

        summary = self.course_rows(self.ingenieria, period=old.pk)['ICC4204']

        self.assertEqual(summary['average'], {'value': None, 'reason': 'no_grades'})
        self.assertEqual(summary['attendance_rate'], {'value': None, 'reason': 'no_attendance'})

    def test_una_facultad_de_otra_universidad_responde_404(self):
        ajena = self.section_b.course.program.faculty

        self.assertEqual(self.client.get(COURSES_URL.format(ajena.pk)).status_code, 404)

    def test_una_facultad_desactivada_responde_404(self):
        Faculty.objects.filter(pk=self.medicina.pk).update(is_active=False)

        self.assertEqual(self.client.get(COURSES_URL.format(self.medicina.pk)).status_code, 404)

    def test_superadmin_ve_los_cursos_de_la_universidad_que_indica(self):
        self.client.force_login(self.superadmin)
        ajena = self.section_b.course.program.faculty

        response = self.client.get(COURSES_URL.format(ajena.pk), {'university': self.ensayo.pk})

        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['course']['code'] for row in response.json()['courses']], ['ICC4204'])


class UniversityPeriodsTests(UniversityScenario, TestCase):
    """Los períodos del selector y el que se muestra por defecto (E10-05, punto 17)."""

    def codes(self):
        response = self.client.get(PERIODS_URL)
        self.assertEqual(response.status_code, 200)
        return [(period['code'], period['is_default']) for period in response.json()]

    def test_sin_sesion_responde_403(self):
        self.client.logout()

        self.assertEqual(self.client.get(PERIODS_URL).status_code, 403)

    # Se fija «hoy» dentro de 2026-20 (del 1 de marzo al 15 de julio de 2026).
    @patch('reports.periods.timezone.localdate', return_value=date(2026, 5, 1))
    def test_lista_los_periodos_de_su_universidad_y_marca_el_de_por_defecto(self, _):
        create_period(self.prueba, year=2025, term=AcademicPeriod.Term.FIRST)

        # No sale el período de la Universidad de Ensayo.
        self.assertEqual(self.codes(), [('2026-20', True), ('2025-10', False)])

    @patch('reports.periods.timezone.localdate', return_value=date(2026, 5, 1))
    def test_sin_periodos_activos_ninguno_es_el_de_por_defecto(self, _):
        AcademicPeriod.objects.filter(university=self.prueba).update(is_active=False)

        self.assertEqual(self.codes(), [('2026-20', False)])

    def test_superadmin_indica_la_universidad(self):
        self.client.force_login(self.superadmin)

        self.assertEqual(self.client.get(PERIODS_URL).status_code, 400)
        response = self.client.get(PERIODS_URL, {'university': self.ensayo.pk})
        self.assertEqual([period['code'] for period in response.json()], ['2026-20'])


class EnrollmentAveragesBySectionTests(UniversityScenario, TestCase):
    """Los promedios de varias secciones a la vez dan lo mismo que sección por sección (E10-05)."""

    def sections(self):
        return list(Section.objects.filter(academic_period__university=self.prueba).prefetch_related('evaluations'))

    def by_enrollment(self, results):
        return sorted(results, key=lambda result: result.enrollment_id)

    def test_da_lo_mismo_que_section_enrollment_averages_con_los_casos_borde(self):
        # Una sección con ponderaciones que no suman 100 %, una nota pendiente y una inscripción desinscrita.
        invalid = create_section(self.prueba, self.period_a, 2, self.profe_a)
        dani = add_user(self.prueba, 'dani', Role.STUDENT)
        grade(Enrollment.objects.create(section=invalid, student=dani), '5.0', Grade.Status.OFFICIAL, self.profe_a)
        invalid.evaluations.update(weight=30)
        eva = add_user(self.prueba, 'eva', Role.STUDENT)
        grade(Enrollment.objects.create(section=self.section_med, student=eva), '6.0', Grade.Status.PENDING, self.profe_a)
        Enrollment.objects.filter(pk=self.beto_enrollment.pk).update(is_active=False)

        sections = self.sections()
        grouped = indicators.enrollment_averages_by_section(sections)

        for section in sections:
            self.assertEqual(
                self.by_enrollment(grouped[section.pk]),
                self.by_enrollment(indicators.section_enrollment_averages(section)),
            )
        reasons = {result.reason for results in grouped.values() for result in results}
        self.assertEqual(reasons, {None, indicators.NO_GRADES, indicators.INVALID_WEIGHTS})

    def test_una_seccion_sin_inscripciones_sale_con_una_lista_vacia(self):
        vacia = create_section(self.prueba, self.period_a, 3, self.profe_a)

        grouped = indicators.enrollment_averages_by_section(self.sections())

        self.assertEqual(grouped[vacia.pk], [])

    def test_hace_las_mismas_consultas_con_una_seccion_que_con_todas(self):
        sections = self.sections()

        with CaptureQueriesContext(connection) as one:
            indicators.enrollment_averages_by_section(sections[:1])
        with CaptureQueriesContext(connection) as many:
            indicators.enrollment_averages_by_section(sections)

        self.assertGreater(len(sections), 1)
        self.assertEqual(len(one), len(many))


class ProgramScenario(UniversityScenario):
    """
    El escenario de las facultades más una segunda carrera en Ingeniería, para comparar carreras de
    una misma facultad. En la Universidad de Prueba:
    - Ingeniería Civil (Ingeniería): ana con 6,0 y beto con 4,0; 1 presente y 1 ausente (50 %).
    - Ingeniería Industrial (Ingeniería): dani con 2,0; 1 presente (100 %).
    - Medicina (Medicina): carla con 3,0; 1 justificada, 1 presente y 1 ausente (33 %).
    En el reporte por facultad, Ingeniería junta a Civil e Industrial y da 4,0.
    """

    def setUp(self):
        super().setUp()
        self.civil = self.section_a.course.program
        self.medicina_program = self.section_med.course.program
        self.industrial = Program.objects.create(faculty=self.ingenieria, name=INDUSTRIAL)
        course = Course.objects.create(program=self.industrial, code='IND1001', name='Procesos')
        self.section_ind = Section.objects.create(
            course=course, academic_period=self.period_a, number=1, capacity=30, professor=self.profe_a
        )
        self.dani = add_user(self.prueba, 'dani', Role.STUDENT)
        self.dani_enrollment = Enrollment.objects.create(section=self.section_ind, student=self.dani)
        grade(self.dani_enrollment, '2.0', Grade.Status.OFFICIAL, self.profe_a)
        mark(self.section_ind, self.profe_a, date(2026, 4, 1), {self.dani_enrollment: AttendanceStatus.PRESENT})

    def program_rows(self, **params):
        """Las filas del reporte por carrera: `{nombre de la carrera: summary}`."""
        response = self.client.get(PROGRAMS_URL, params)
        self.assertEqual(response.status_code, 200)
        return {row['program']['name']: row['summary'] for row in response.json()['programs']}

    def program_course_rows(self, program, **params):
        """Las filas del reporte por curso de `program`: `{código del curso: summary}`."""
        response = self.client.get(PROGRAM_COURSES_URL.format(program.pk), params)
        self.assertEqual(response.status_code, 200)
        return {row['course']['code']: row['summary'] for row in response.json()['courses']}


class ProgramPerformanceTests(ProgramScenario, TestCase):
    """Comparar el rendimiento de las carreras como Admin de Universidad (E10-06)."""

    # Permisos

    def test_sin_sesion_responde_403(self):
        self.client.logout()

        self.assertEqual(self.client.get(PROGRAMS_URL).status_code, 403)

    def test_otro_rol_responde_403(self):
        self.client.force_login(self.profe_a)

        self.assertEqual(self.client.get(PROGRAMS_URL).status_code, 403)

    # Alcance

    def test_solo_salen_las_carreras_de_su_universidad(self):
        response = self.client.get(PROGRAMS_URL)
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body['university'], {'id': self.prueba.pk, 'name': 'Universidad de Prueba'})
        self.assertEqual([row['program']['name'] for row in body['programs']], [CIVIL, INDUSTRIAL, MEDICINA_PROGRAM])
        # La Universidad de Ensayo también tiene una «Ingeniería Civil», pero no es la de él.
        self.assertEqual(body['programs'][0]['program']['id'], self.civil.pk)

    def test_cada_carrera_trae_su_facultad(self):
        programs = self.client.get(PROGRAMS_URL).json()['programs']

        self.assertEqual(programs[0]['program'], {
            'id': self.civil.pk,
            'name': CIVIL,
            'faculty': {'id': self.ingenieria.pk, 'name': INGENIERIA},
        })
        self.assertEqual(programs[2]['program']['faculty'], {'id': self.medicina.pk, 'name': MEDICINA})

    def test_los_datos_de_otra_universidad_no_entran_a_los_indicadores(self):
        lucas = add_user(self.ensayo, 'lucas', Role.STUDENT)
        enrollment = Enrollment.objects.create(section=self.section_b, student=lucas)
        grade(enrollment, '1.0', Grade.Status.OFFICIAL, self.profe_b)
        mark(self.section_b, self.profe_b, date(2026, 4, 1), {enrollment: AttendanceStatus.ABSENT})

        civil = self.program_rows()[CIVIL]

        self.assertEqual(civil['average']['value'], '5.0')
        self.assertEqual(civil['attendance_rate']['value'], '50')
        self.assertEqual(civil['enrollments']['total'], 2)

    def test_el_admin_de_universidad_no_elige_otra_universidad(self):
        response = self.client.get(PROGRAMS_URL, {'university': self.ensayo.pk})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['university']['id'], self.prueba.pk)

    def test_superadmin_sin_universidad_responde_400(self):
        self.client.force_login(self.superadmin)

        response = self.client.get(PROGRAMS_URL)

        self.assertEqual(response.status_code, 400)
        self.assertIn('university', response.json())

    def test_superadmin_ve_la_universidad_que_indica(self):
        self.client.force_login(self.superadmin)

        response = self.client.get(PROGRAMS_URL, {'university': self.ensayo.pk})
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body['university']['name'], 'Universidad de Ensayo')
        self.assertEqual([row['program']['name'] for row in body['programs']], [CIVIL])
        self.assertEqual(body['programs'][0]['summary']['enrollments']['total'], 0)

    def test_superadmin_con_universidad_inexistente_responde_404(self):
        self.client.force_login(self.superadmin)

        self.assertEqual(self.client.get(PROGRAMS_URL, {'university': 99999}).status_code, 404)

    # Indicadores

    def test_indicadores_de_notas_de_cada_carrera(self):
        rows = self.program_rows()

        self.assertEqual(rows[CIVIL]['average'], {'value': '5.0', 'reason': None})
        self.assertEqual(rows[CIVIL]['passing_rate'], {'value': '100.0', 'reason': None})
        self.assertEqual(rows[CIVIL]['min'], {'value': '4.0', 'reason': None})
        self.assertEqual(rows[CIVIL]['max'], {'value': '6.0', 'reason': None})
        self.assertEqual(rows[CIVIL]['average_progress'], {'value': '100.0', 'reason': None})
        self.assertEqual(
            rows[CIVIL]['enrollments'],
            {'total': 2, 'with_average': 2, 'without_average': {'no_grades': 0, 'invalid_weights': 0}},
        )
        self.assertEqual(rows[INDUSTRIAL]['average'], {'value': '2.0', 'reason': None})
        self.assertEqual(rows[INDUSTRIAL]['passing_rate'], {'value': '0.0', 'reason': None})
        self.assertEqual(rows[MEDICINA_PROGRAM]['average'], {'value': '3.0', 'reason': None})

    def test_las_carreras_de_una_misma_facultad_no_se_mezclan(self):
        # En el reporte por facultad, Ingeniería junta a ana (6,0), beto (4,0) y dani (2,0).
        self.assertEqual(self.rows()[INGENIERIA]['average']['value'], '4.0')

        rows = self.program_rows()

        self.assertEqual(rows[CIVIL]['average']['value'], '5.0')
        self.assertEqual(rows[INDUSTRIAL]['average']['value'], '2.0')

    def test_el_justificado_cuenta_como_falta_igual_que_en_el_resto_del_proyecto(self):
        rows = self.program_rows()

        self.assertEqual(rows[CIVIL]['attendance_rate'], {'value': '50', 'reason': None})
        self.assertEqual(rows[INDUSTRIAL]['attendance_rate'], {'value': '100', 'reason': None})
        # 1 presente de 3 marcas: el justificado no es asistencia.
        self.assertEqual(rows[MEDICINA_PROGRAM]['attendance_rate'], {'value': '33', 'reason': None})

    def test_una_inscripcion_desinscrita_no_cuenta_en_notas_ni_en_asistencia(self):
        Enrollment.objects.filter(pk=self.beto_enrollment.pk).update(is_active=False)

        civil = self.program_rows()[CIVIL]

        self.assertEqual(civil['enrollments']['total'], 1)
        self.assertEqual(civil['average']['value'], '6.0')
        self.assertEqual(civil['attendance_rate']['value'], '100')

    def test_una_carrera_sin_datos_aparece_con_la_razon_de_cada_indicador(self):
        Program.objects.create(faculty=self.ingenieria, name='Ingeniería Comercial')

        rows = self.program_rows()
        comercial = rows['Ingeniería Comercial']

        self.assertEqual(list(rows), [CIVIL, 'Ingeniería Comercial', INDUSTRIAL, MEDICINA_PROGRAM])
        self.assertEqual(comercial['average'], {'value': None, 'reason': 'no_grades'})
        self.assertEqual(comercial['passing_rate'], {'value': None, 'reason': 'no_grades'})
        self.assertEqual(comercial['attendance_rate'], {'value': None, 'reason': 'no_attendance'})
        self.assertEqual(comercial['enrollments']['total'], 0)

    def test_una_carrera_desactivada_no_aparece(self):
        Program.objects.filter(pk=self.industrial.pk).update(is_active=False)

        self.assertEqual(list(self.program_rows()), [CIVIL, MEDICINA_PROGRAM])

    def test_las_carreras_de_una_facultad_desactivada_no_aparecen(self):
        Faculty.objects.filter(pk=self.medicina.pk).update(is_active=False)

        self.assertEqual(list(self.program_rows()), [CIVIL, INDUSTRIAL])

    def test_los_cursos_y_los_periodos_desactivados_siguen_contando(self):
        Course.objects.filter(pk=self.section_a.course_id).update(is_active=False)
        AcademicPeriod.objects.filter(pk=self.period_a.pk).update(is_active=False)

        civil = self.program_rows()[CIVIL]

        self.assertEqual(civil['average']['value'], '5.0')
        self.assertEqual(civil['attendance_rate']['value'], '50')

    # Período

    def test_el_periodo_acota_el_reporte(self):
        old = create_period(self.prueba, year=2025, term=AcademicPeriod.Term.FIRST)
        section = create_section(self.prueba, old, 1, self.profe_a)
        eli = add_user(self.prueba, 'eli', Role.STUDENT)
        grade(Enrollment.objects.create(section=section, student=eli), '2.0', Grade.Status.OFFICIAL, self.profe_a)

        # Sin período entran ana, beto y eli (6,0, 4,0 y 2,0); con el período actual, solo ana y beto.
        self.assertEqual(self.program_rows()[CIVIL]['average']['value'], '4.0')
        response = self.client.get(PROGRAMS_URL, {'period': self.period_a.pk})
        self.assertEqual(response.json()['period'], {'id': self.period_a.pk, 'code': '2026-20'})
        self.assertEqual(self.program_rows(period=self.period_a.pk)[CIVIL]['average']['value'], '5.0')

    def test_un_periodo_de_otra_universidad_deja_el_reporte_sin_datos(self):
        response = self.client.get(PROGRAMS_URL, {'period': self.period_b.pk})
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(body['period'])
        self.assertEqual([row['summary']['enrollments']['total'] for row in body['programs']], [0, 0, 0])

    def test_un_periodo_que_no_es_entero_responde_400(self):
        self.assertEqual(self.client.get(PROGRAMS_URL, {'period': 'abc'}).status_code, 400)

    # Consultas

    def test_las_consultas_no_crecen_con_la_cantidad_de_carreras(self):
        with CaptureQueriesContext(connection) as few:
            self.program_rows()
        for number in range(3):
            program = Program.objects.create(faculty=self.medicina, name=f'Carrera {number}')
            course = Course.objects.create(program=program, code=f'CAR{number}', name=f'Curso {number}')
            section = Section.objects.create(
                course=course, academic_period=self.period_a, number=1, capacity=30, professor=self.profe_a
            )
            student = add_user(self.prueba, f'alumno{number}', Role.STUDENT)
            enrollment = Enrollment.objects.create(section=section, student=student)
            grade(enrollment, '5.0', Grade.Status.OFFICIAL, self.profe_a)
            mark(section, self.profe_a, date(2026, 4, 1), {enrollment: AttendanceStatus.PRESENT})

        with CaptureQueriesContext(connection) as many:
            rows = self.program_rows()

        self.assertEqual(len(rows), 6)
        self.assertEqual(len(few), len(many))


class ProgramCoursePerformanceTests(ProgramScenario, TestCase):
    """Comparar los cursos de una carrera como Admin de Universidad (E10-06)."""

    def test_sin_sesion_responde_403(self):
        self.client.logout()

        self.assertEqual(self.client.get(PROGRAM_COURSES_URL.format(self.civil.pk)).status_code, 403)

    def test_otro_rol_responde_403(self):
        self.client.force_login(self.profe_a)

        self.assertEqual(self.client.get(PROGRAM_COURSES_URL.format(self.civil.pk)).status_code, 403)

    def test_indicadores_de_cada_curso_de_la_carrera(self):
        response = self.client.get(PROGRAM_COURSES_URL.format(self.civil.pk))
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body['program'], {
            'id': self.civil.pk,
            'name': CIVIL,
            'faculty': {'id': self.ingenieria.pk, 'name': INGENIERIA},
        })
        self.assertEqual([row['course']['code'] for row in body['courses']], ['ICC4204'])
        summary = body['courses'][0]['summary']
        self.assertEqual(summary['average']['value'], '5.0')
        self.assertEqual(summary['attendance_rate']['value'], '50')

    def test_solo_salen_los_cursos_de_esa_carrera(self):
        # Industrial es de la misma facultad que Civil, pero sus cursos no se mezclan.
        self.assertEqual(list(self.program_course_rows(self.industrial)), ['IND1001'])

    def test_un_curso_sin_secciones_en_el_periodo_no_sale(self):
        Course.objects.create(program=self.civil, code='ICC9999', name='Sin secciones')

        self.assertEqual(list(self.program_course_rows(self.civil)), ['ICC4204'])

    def test_el_periodo_acota_los_cursos(self):
        old = create_period(self.prueba, year=2025, term=AcademicPeriod.Term.FIRST)
        other_course = Course.objects.create(program=self.civil, code='ICC1001', name='Programación')
        Section.objects.create(course=other_course, academic_period=old, number=1, capacity=30)

        self.assertEqual(list(self.program_course_rows(self.civil)), ['ICC1001', 'ICC4204'])
        self.assertEqual(list(self.program_course_rows(self.civil, period=self.period_a.pk)), ['ICC4204'])

    def test_una_carrera_de_otra_universidad_responde_404(self):
        ajena = self.section_b.course.program

        self.assertEqual(self.client.get(PROGRAM_COURSES_URL.format(ajena.pk)).status_code, 404)

    def test_una_carrera_desactivada_responde_404(self):
        Program.objects.filter(pk=self.industrial.pk).update(is_active=False)

        self.assertEqual(self.client.get(PROGRAM_COURSES_URL.format(self.industrial.pk)).status_code, 404)

    def test_una_carrera_de_una_facultad_desactivada_responde_404(self):
        Faculty.objects.filter(pk=self.medicina.pk).update(is_active=False)

        response = self.client.get(PROGRAM_COURSES_URL.format(self.medicina_program.pk))

        self.assertEqual(response.status_code, 404)

    def test_una_carrera_que_no_existe_responde_404(self):
        self.assertEqual(self.client.get(PROGRAM_COURSES_URL.format(99999)).status_code, 404)

    def test_superadmin_ve_los_cursos_de_la_universidad_que_indica(self):
        self.client.force_login(self.superadmin)
        ajena = self.section_b.course.program

        response = self.client.get(PROGRAM_COURSES_URL.format(ajena.pk), {'university': self.ensayo.pk})

        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['course']['code'] for row in response.json()['courses']], ['ICC4204'])
