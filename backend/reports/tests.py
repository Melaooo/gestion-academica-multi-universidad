from datetime import date
from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from academics.models import AcademicPeriod, Course, Enrollment, Section
from accounts.models import Role, RoleAssignment, User
from attendance.models import AttendanceRecord, AttendanceStatus, ClassSession
from grades.models import Evaluation, Grade
from grades.services import PASSING_GRADE
from institutions.models import University
from organization.models import Faculty, Program
from user_management.models import UserProfile

from . import indicators

PROFESSORS_URL = '/api/reports/professors/'
UNIVERSITIES_URL = '/api/reports/universities/'
PERIODS_URL = '/api/reports/periods/'
SUMMARY_URL = '/api/reports/summary/'


def add_user(university, name, role):
    user = User.objects.create_user(f'{name}@{university.domain}', university=university)
    RoleAssignment.objects.create(user=user, role=role)
    return user


def add_directorio(name, universities):
    user = User.objects.create_user(f'{name}@example.com')
    RoleAssignment.objects.create(user=user, role=Role.DIRECTORIO)
    user.directorio_universities.set(universities)
    return user


def create_period(university, year=2026, term=AcademicPeriod.Term.SECOND):
    return AcademicPeriod.objects.create(
        university=university, year=year, term=term,
        start_date=date(year, 3, 1), grades_deadline=date(year, 7, 1), end_date=date(year, 7, 15),
    )


def create_section(university, period, number, professor):
    faculty, _ = Faculty.objects.get_or_create(university=university, name='Facultad de Ingeniería')
    program, _ = Program.objects.get_or_create(faculty=faculty, name='Ingeniería Civil')
    course, _ = Course.objects.get_or_create(program=program, code='ICC4204', defaults={'name': 'Software'})
    return Section.objects.create(course=course, academic_period=period, number=number, capacity=30, professor=professor)


def grade(enrollment, value, status, by):
    # Con ponderación 100: una sola evaluación por sección es válida (suma 100 %) sin pedirla aparte.
    evaluation, _ = Evaluation.objects.get_or_create(
        section=enrollment.section, name='Control 1', defaults={'weight': Decimal('100.00')}
    )
    return Grade.objects.create(evaluation=evaluation, enrollment=enrollment, value=value, status=status, entered_by=by)


def mark(section, user, day, marks):
    class_session = ClassSession.objects.create(section=section, date=day, recorded_by=user)
    for enrollment, status in marks.items():
        AttendanceRecord.objects.create(class_session=class_session, enrollment=enrollment, status=status)
    return class_session


class ReportsScenario:
    """
    Dos universidades, cada una con su propio profesor, sección, alumnos, notas y asistencia.
    El Directorio de prueba solo tiene acceso a la primera (Universidad de Prueba).
    """

    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')

        self.period_a = create_period(self.prueba)
        self.profe_a = add_user(self.prueba, 'profea', Role.PROFESSOR)
        self.section_a = create_section(self.prueba, self.period_a, 1, self.profe_a)
        self.ana = add_user(self.prueba, 'ana', Role.STUDENT)
        self.beto = add_user(self.prueba, 'beto', Role.STUDENT)
        self.ana_enrollment = Enrollment.objects.create(section=self.section_a, student=self.ana)
        self.beto_enrollment = Enrollment.objects.create(section=self.section_a, student=self.beto)
        grade(self.ana_enrollment, '6.0', Grade.Status.OFFICIAL, self.profe_a)
        grade(self.beto_enrollment, '4.0', Grade.Status.OFFICIAL, self.profe_a)
        mark(self.section_a, self.profe_a, date(2026, 4, 1), {
            self.ana_enrollment: AttendanceStatus.PRESENT,
            self.beto_enrollment: AttendanceStatus.ABSENT,
        })

        self.period_b = create_period(self.ensayo)
        self.profe_b = add_user(self.ensayo, 'profeb', Role.PROFESSOR)
        self.section_b = create_section(self.ensayo, self.period_b, 1, self.profe_b)

        self.directorio = add_directorio('directorio', [self.prueba])
        self.superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=self.superadmin, role=Role.SUPERADMIN)
        self.client = APIClient()


class ProfessorReportTests(ReportsScenario, TestCase):
    # Permisos

    def test_sin_sesion_responde_403(self):
        response = self.client.get(PROFESSORS_URL)
        self.assertEqual(response.status_code, 403)

    def test_otro_rol_responde_403(self):
        self.client.force_login(self.profe_a)
        response = self.client.get(PROFESSORS_URL)
        self.assertEqual(response.status_code, 403)

    def test_directorio_sin_universidades_no_ve_nada(self):
        solo = add_directorio('solo', [])
        self.client.force_login(solo)
        response = self.client.get(PROFESSORS_URL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    def test_superadmin_entra(self):
        self.client.force_login(self.superadmin)
        response = self.client.get(PROFESSORS_URL)
        self.assertEqual(response.status_code, 200)

    # Alcance

    def test_directorio_solo_ve_su_universidad(self):
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL)
        emails = [row['professor']['email'] for row in response.data]
        self.assertEqual(emails, [self.profe_a.email])

    def test_superadmin_ve_todas(self):
        self.client.force_login(self.superadmin)
        response = self.client.get(PROFESSORS_URL)
        emails = sorted(row['professor']['email'] for row in response.data)
        self.assertEqual(emails, sorted([self.profe_a.email, self.profe_b.email]))

    def test_filtro_por_universidad_fuera_de_alcance_queda_vacio(self):
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL, {'university': self.ensayo.pk})
        self.assertEqual(response.data, [])

    def test_filtro_por_periodo_fuera_de_alcance_queda_vacio(self):
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL, {'period': self.period_b.pk})
        self.assertEqual(response.data, [])

    def test_filtro_no_entero_responde_400(self):
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL, {'university': 'abc'})
        self.assertEqual(response.status_code, 400)

    # Indicadores

    def test_calcula_promedio_de_notas_oficiales(self):
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL)
        row = response.data[0]
        self.assertEqual(row['average_grade'], '5.0')
        self.assertEqual(row['sections_count'], 1)

    def test_el_promedio_pondera_por_evaluacion(self):
        # Control 1 (6,0 de Ana y 4,0 de Beto) pasa a pesar 30 %; el examen, 70 %.
        control = Evaluation.objects.get(section=self.section_a, name='Control 1')
        control.weight = Decimal('30.00')
        control.save()
        examen = Evaluation.objects.create(section=self.section_a, name='Examen', weight=Decimal('70.00'))
        Grade.objects.create(evaluation=examen, enrollment=self.ana_enrollment, value='7.0', status=Grade.Status.OFFICIAL, entered_by=self.profe_a)
        Grade.objects.create(evaluation=examen, enrollment=self.beto_enrollment, value='1.0', status=Grade.Status.OFFICIAL, entered_by=self.profe_a)
        self.client.force_login(self.directorio)

        response = self.client.get(PROFESSORS_URL)

        # Ana: 30 %×6,0 + 70 %×7,0 = 6,70; Beto: 30 %×4,0 + 70 %×1,0 = 1,90; promedio del grupo = 4,30.
        # El promedio plano de las 4 notas (6, 4, 7, 1) daría 4,50: distinto, porque no pondera.
        self.assertEqual(response.data[0]['average_grade'], '4.3')

    def test_calcula_porcentaje_de_asistencia(self):
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL)
        self.assertEqual(response.data[0]['attendance_percentage'], 50)

    def test_usa_el_nombre_completo_del_perfil(self):
        UserProfile.objects.create(
            user=self.profe_a, university=self.prueba, full_name='Ana Rojas', nationality='Chilena',
            rut='11111111-1', address='Calle 1',
        )
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL)
        self.assertEqual(response.data[0]['professor']['full_name'], 'Ana Rojas')

    def test_usa_el_correo_si_no_tiene_perfil(self):
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL)
        self.assertEqual(response.data[0]['professor']['full_name'], self.profe_a.email)

    def test_profesor_sin_notas_ni_asistencia_queda_en_none(self):
        otro_periodo = create_period(self.prueba, year=2027, term=AcademicPeriod.Term.FIRST)
        profe_sin_datos = add_user(self.prueba, 'profec', Role.PROFESSOR)
        create_section(self.prueba, otro_periodo, 1, profe_sin_datos)
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL)
        row = next(r for r in response.data if r['professor']['email'] == profe_sin_datos.email)
        self.assertIsNone(row['average_grade'])
        self.assertIsNone(row['attendance_percentage'])

    def test_nota_pendiente_no_entra_al_promedio(self):
        carla = add_user(self.prueba, 'carla', Role.STUDENT)
        enrollment = Enrollment.objects.create(section=self.section_a, student=carla)
        grade(enrollment, '1.0', Grade.Status.PENDING, self.profe_a)
        self.client.force_login(self.directorio)
        response = self.client.get(PROFESSORS_URL)
        row = response.data[0]
        self.assertEqual(row['average_grade'], '5.0')

    # Universidades y períodos del filtro

    def test_universidades_del_directorio(self):
        self.client.force_login(self.directorio)
        response = self.client.get(UNIVERSITIES_URL)
        self.assertEqual([u['id'] for u in response.data], [self.prueba.pk])

    def test_periodos_del_directorio(self):
        self.client.force_login(self.directorio)
        response = self.client.get(PERIODS_URL)
        self.assertEqual([p['id'] for p in response.data], [self.period_a.pk])


class SummaryTests(ReportsScenario, TestCase):
    """Resumen consolidado (E10-01), con sus filtros de universidad (E10-02) y período (E10-03)."""

    # Permisos

    def test_sin_sesion_responde_403(self):
        response = self.client.get(SUMMARY_URL)
        self.assertEqual(response.status_code, 403)

    def test_otro_rol_responde_403(self):
        self.client.force_login(self.profe_a)
        response = self.client.get(SUMMARY_URL)
        self.assertEqual(response.status_code, 403)

    def test_directorio_sin_universidades_queda_en_cero(self):
        solo = add_directorio('solo', [])
        self.client.force_login(solo)
        response = self.client.get(SUMMARY_URL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {
            'universities_count': 0, 'faculties_count': 0, 'programs_count': 0,
            'sections_count': 0, 'professors_count': 0, 'students_count': 0,
            'average_grade': None, 'attendance_percentage': None,
        })

    # Indicadores, dentro del alcance del Directorio (solo la Universidad de Prueba)

    def test_resumen_del_directorio(self):
        self.client.force_login(self.directorio)
        response = self.client.get(SUMMARY_URL)
        self.assertEqual(response.data, {
            'universities_count': 1, 'faculties_count': 1, 'programs_count': 1,
            'sections_count': 1, 'professors_count': 1, 'students_count': 2,
            'average_grade': '5.0', 'attendance_percentage': 50,
        })

    def test_el_promedio_pondera_por_evaluacion(self):
        # Mismo escenario que ProfessorReportTests.test_el_promedio_pondera_por_evaluacion.
        control = Evaluation.objects.get(section=self.section_a, name='Control 1')
        control.weight = Decimal('30.00')
        control.save()
        examen = Evaluation.objects.create(section=self.section_a, name='Examen', weight=Decimal('70.00'))
        Grade.objects.create(evaluation=examen, enrollment=self.ana_enrollment, value='7.0', status=Grade.Status.OFFICIAL, entered_by=self.profe_a)
        Grade.objects.create(evaluation=examen, enrollment=self.beto_enrollment, value='1.0', status=Grade.Status.OFFICIAL, entered_by=self.profe_a)
        self.client.force_login(self.directorio)

        response = self.client.get(SUMMARY_URL)

        self.assertEqual(response.data['average_grade'], '4.3')

    def test_resumen_del_superadmin_incluye_todas_las_universidades(self):
        self.client.force_login(self.superadmin)
        response = self.client.get(SUMMARY_URL)
        self.assertEqual(response.data, {
            'universities_count': 2, 'faculties_count': 2, 'programs_count': 2,
            'sections_count': 2, 'professors_count': 2, 'students_count': 2,
            'average_grade': '5.0', 'attendance_percentage': 50,
        })

    # Filtro de universidad (E10-02)

    def test_filtro_por_universidad_recalcula(self):
        self.client.force_login(self.superadmin)
        response = self.client.get(SUMMARY_URL, {'university': self.ensayo.pk})
        self.assertEqual(response.data, {
            'universities_count': 1, 'faculties_count': 1, 'programs_count': 1,
            'sections_count': 1, 'professors_count': 1, 'students_count': 0,
            'average_grade': None, 'attendance_percentage': None,
        })

    def test_filtro_por_universidad_fuera_de_alcance_queda_en_cero(self):
        self.client.force_login(self.directorio)
        response = self.client.get(SUMMARY_URL, {'university': self.ensayo.pk})
        self.assertEqual(response.data['universities_count'], 0)
        self.assertEqual(response.data['sections_count'], 0)

    # Filtro de período (E10-03): no cambia la estructura institucional, solo lo académico

    def test_filtro_por_periodo_no_afecta_la_estructura_institucional(self):
        otro_periodo = create_period(self.prueba, year=2027, term=AcademicPeriod.Term.FIRST)
        self.client.force_login(self.directorio)
        response = self.client.get(SUMMARY_URL, {'period': otro_periodo.pk})
        self.assertEqual(response.data['universities_count'], 1)
        self.assertEqual(response.data['faculties_count'], 1)
        self.assertEqual(response.data['programs_count'], 1)
        # No hay secciones en ese período todavía.
        self.assertEqual(response.data['sections_count'], 0)
        self.assertIsNone(response.data['average_grade'])

    def test_filtro_por_periodo_fuera_de_alcance_deja_lo_academico_en_cero(self):
        self.client.force_login(self.directorio)
        response = self.client.get(SUMMARY_URL, {'period': self.period_b.pk})
        # La universidad sigue siendo la del Directorio: el período inválido no la vacía.
        self.assertEqual(response.data['universities_count'], 1)
        self.assertEqual(response.data['faculties_count'], 1)
        self.assertEqual(response.data['sections_count'], 0)
        self.assertEqual(response.data['professors_count'], 0)
        self.assertIsNone(response.data['average_grade'])
        self.assertIsNone(response.data['attendance_percentage'])

    def test_filtro_no_entero_responde_400(self):
        self.client.force_login(self.directorio)
        response = self.client.get(SUMMARY_URL, {'period': 'abc'})
        self.assertEqual(response.status_code, 400)


class SectionEnrollmentAveragesTests(ReportsScenario, TestCase):
    """El promedio por inscripción que comparten todos los reportes (acuerdo común de indicadores)."""

    def results(self, section=None):
        results = indicators.section_enrollment_averages(section or self.section_a)
        return {result.enrollment_id: result for result in results}

    def add_enrollment(self, name, section=None):
        student = add_user(self.prueba, name, Role.STUDENT)
        return Enrollment.objects.create(section=section or self.section_a, student=student)

    def test_una_inscripcion_con_notas_oficiales_tiene_promedio_y_evaluado(self):
        ana = self.results()[self.ana_enrollment.pk]

        self.assertEqual(ana.average, Decimal('6.00'))
        self.assertEqual(ana.evaluated, Decimal('100.00'))
        self.assertIsNone(ana.reason)
        evaluation = Evaluation.objects.get(section=self.section_a)
        self.assertEqual(ana.grades, {evaluation.pk: Decimal('6.0')})
        self.assertEqual(ana.section, self.section_a)

    def test_incluye_las_inscripciones_sin_notas_con_la_razon_no_grades(self):
        cata = self.add_enrollment('cata')

        result = self.results()[cata.pk]

        self.assertIsNone(result.average)
        self.assertEqual(result.evaluated, Decimal(0))
        self.assertEqual(result.reason, indicators.NO_GRADES)
        self.assertEqual(result.grades, {})

    def test_una_nota_pendiente_o_rechazada_no_cuenta(self):
        cata = self.add_enrollment('cata')
        dani = self.add_enrollment('dani')
        grade(cata, '7.0', Grade.Status.PENDING, self.profe_a)
        grade(dani, '7.0', Grade.Status.REJECTED, self.profe_a)

        results = self.results()

        for enrollment in (cata, dani):
            self.assertIsNone(results[enrollment.pk].average)
            self.assertEqual(results[enrollment.pk].reason, indicators.NO_GRADES)
            self.assertEqual(results[enrollment.pk].grades, {})

    def test_con_ponderaciones_invalidas_ninguna_inscripcion_tiene_promedio(self):
        Evaluation.objects.filter(section=self.section_a).update(weight=Decimal('40.00'))
        cata = self.add_enrollment('cata')

        results = self.results()

        # Aunque Ana y Beto tengan notas, y Cata no, la razón es la de la sección.
        for enrollment in (self.ana_enrollment, self.beto_enrollment, cata):
            self.assertIsNone(results[enrollment.pk].average)
            self.assertEqual(results[enrollment.pk].reason, indicators.INVALID_WEIGHTS)

    def test_una_seccion_sin_evaluaciones_tiene_ponderaciones_invalidas(self):
        enrollment = self.add_enrollment('cata', section=self.section_b)

        result = self.results(self.section_b)[enrollment.pk]

        self.assertIsNone(result.average)
        self.assertEqual(result.reason, indicators.INVALID_WEIGHTS)

    def test_solo_cuentan_las_inscripciones_activas(self):
        Enrollment.objects.filter(pk=self.beto_enrollment.pk).update(is_active=False)

        results = self.results()

        self.assertEqual(set(results), {self.ana_enrollment.pk})

    def test_el_promedio_de_un_grupo_agrupa_los_promedios_de_las_inscripciones(self):
        # Ana (6,00) y Beto (4,00); Cata no tiene notas y queda fuera del promedio.
        self.add_enrollment('cata')

        self.assertEqual(indicators.grade_average(Section.objects.filter(pk=self.section_a.pk)), '5.0')


class RoundAverageTests(TestCase):
    def test_redondea_a_un_decimal_hacia_arriba_en_la_mitad(self):
        self.assertEqual(indicators.round_average(Decimal('3.95')), Decimal('4.0'))
        self.assertEqual(indicators.round_average(Decimal('3.94')), Decimal('3.9'))

    def test_siempre_lleva_un_decimal(self):
        self.assertEqual(str(indicators.round_average(Decimal('5'))), '5.0')
        self.assertEqual(str(indicators.round_average(Decimal('5.60'))), '5.6')

    def test_la_nota_minima_para_aprobar_es_cuatro(self):
        self.assertEqual(PASSING_GRADE, Decimal('4.0'))


def result(average=None, reason=None, evaluated=Decimal(0)):
    """Una `EnrollmentAverage` mínima, sin base de datos, para probar cómo se agrupan."""
    return indicators.EnrollmentAverage(None, 1, {}, average, evaluated, reason)


class IndicatorTests(TestCase):
    """El formato {"value", "reason"} de todos los indicadores (punto 24) y la razón de «sin promedio»."""

    def test_con_valor_la_razon_es_null_aunque_se_pase_una(self):
        self.assertEqual(
            indicators.indicator(Decimal('5.00'), indicators.NO_GRADES),
            {'value': Decimal('5.00'), 'reason': None}
        )

    def test_sin_valor_lleva_la_razon(self):
        self.assertEqual(
            indicators.indicator(None, indicators.NO_GRADES),
            {'value': None, 'reason': indicators.NO_GRADES}
        )

    def test_un_cero_es_un_valor_y_no_lleva_razon(self):
        self.assertEqual(indicators.indicator(Decimal(0), indicators.NO_GRADES), {'value': Decimal(0), 'reason': None})

    def test_sin_promedio_por_ponderaciones_si_todas_las_excluidas_las_tienen_invalidas(self):
        results = [result(reason=indicators.INVALID_WEIGHTS), result(reason=indicators.INVALID_WEIGHTS)]

        self.assertEqual(indicators._no_average_reason(results), indicators.INVALID_WEIGHTS)

    def test_sin_promedio_por_notas_si_las_razones_estan_mezcladas(self):
        results = [result(reason=indicators.INVALID_WEIGHTS), result(reason=indicators.NO_GRADES)]

        self.assertEqual(indicators._no_average_reason(results), indicators.NO_GRADES)

    def test_sin_promedio_por_notas_si_ninguna_inscripcion_tiene_ponderaciones_invalidas(self):
        self.assertEqual(indicators._no_average_reason([result(reason=indicators.NO_GRADES)]), indicators.NO_GRADES)

    def test_un_grupo_sin_inscripciones_queda_sin_promedio_por_notas(self):
        self.assertEqual(indicators._no_average_reason([]), indicators.NO_GRADES)


class GroupSummaryTests(TestCase):
    """El resumen de notas de un grupo de inscripciones (puntos 3 a 7)."""

    def test_resume_un_grupo_con_promedios(self):
        results = [
            result(Decimal('6.0'), evaluated=Decimal('100.00')),
            result(Decimal('4.0'), evaluated=Decimal('100.00')),
            result(Decimal('3.0'), evaluated=Decimal('40.00')),
        ]

        summary = indicators.group_summary(results)

        # Promedio de promedios: (6 + 4 + 3) / 3 = 4,33, que se muestra como 4,3. Aprueban 2 de 3.
        # Avance: (100 + 100 + 40) / 3 = 80.
        self.assertEqual(summary['average'], {'value': '4.3', 'reason': None})
        self.assertEqual(summary['passing_rate'], {'value': '66.7', 'reason': None})
        self.assertEqual(summary['min'], {'value': '3.0', 'reason': None})
        self.assertEqual(summary['max'], {'value': '6.0', 'reason': None})
        self.assertEqual(summary['average_progress'], {'value': '80.0', 'reason': None})
        self.assertEqual(
            summary['enrollments'],
            {'total': 3, 'with_average': 3, 'without_average': {'no_grades': 0, 'invalid_weights': 0}},
        )

    def test_aprueba_con_el_promedio_redondeado_a_un_decimal(self):
        # 3,95 queda en 4,0 y aprueba; 3,94 queda en 3,9 y no. Aprueban 3 de 4.
        results = [result(Decimal('3.94')), result(Decimal('3.95')), result(Decimal('3.99')), result(Decimal('4.00'))]

        self.assertEqual(indicators.group_summary(results)['passing_rate']['value'], '75.0')

    def test_el_promedio_redondea_la_mitad_hacia_arriba(self):
        results = [result(Decimal('4.0')), result(Decimal('4.1'))]

        # (4,0 + 4,1) / 2 = 4,05 exacto.
        self.assertEqual(indicators.group_summary(results)['average']['value'], '4.1')

    def test_las_inscripciones_sin_promedio_quedan_fuera_y_se_cuentan_por_razon(self):
        results = [
            result(Decimal('5.0'), evaluated=Decimal('100.00')),
            result(reason=indicators.NO_GRADES),
            result(reason=indicators.NO_GRADES),
            result(reason=indicators.INVALID_WEIGHTS),
        ]

        summary = indicators.group_summary(results)

        self.assertEqual(summary['average']['value'], '5.0')
        self.assertEqual(summary['average_progress']['value'], '100.0')
        self.assertEqual(
            summary['enrollments'],
            {'total': 4, 'with_average': 1, 'without_average': {'no_grades': 2, 'invalid_weights': 1}}
        )

    def test_sin_ningun_promedio_los_indicadores_llevan_la_razon(self):
        results = [result(reason=indicators.INVALID_WEIGHTS), result(reason=indicators.INVALID_WEIGHTS)]

        summary = indicators.group_summary(results)

        for name in ('average', 'passing_rate', 'min', 'max', 'average_progress'):
            self.assertEqual(summary[name], {'value': None, 'reason': indicators.INVALID_WEIGHTS})
        self.assertEqual(
            summary['enrollments'],
            {'total': 2, 'with_average': 0, 'without_average': {'no_grades': 0, 'invalid_weights': 2}}
        )

    def test_un_grupo_sin_inscripciones_queda_sin_notas(self):
        summary = indicators.group_summary([])

        for name in ('average', 'passing_rate', 'min', 'max', 'average_progress'):
            self.assertEqual(summary[name], {'value': None, 'reason': indicators.NO_GRADES})
        self.assertEqual(
            summary['enrollments'],
            {'total': 0, 'with_average': 0, 'without_average': {'no_grades': 0, 'invalid_weights': 0}}
        )


class IsPassingTests(TestCase):
    def test_aprueba_desde_3_95_porque_se_redondea_a_un_decimal(self):
        for average in ('3.95', '3.99', '4.00', '6.50'):
            self.assertTrue(indicators.is_passing(Decimal(average)), average)

    def test_no_aprueba_bajo_3_95(self):
        for average in ('3.94', '3.90', '1.00'):
            self.assertFalse(indicators.is_passing(Decimal(average)), average)

    def test_la_mitad_se_redondea_hacia_arriba_incluso_con_mas_decimales(self):
        self.assertFalse(indicators.is_passing(Decimal('3.949')))
        self.assertTrue(indicators.is_passing(Decimal('3.951')))


class QuantizePercentageTests(TestCase):
    def test_siempre_lleva_un_decimal(self):
        self.assertEqual(indicators.quantize_percentage(Decimal(80)), '80.0')
        self.assertEqual(indicators.quantize_percentage(Decimal('100')), '100.0')

    def test_redondea_la_mitad_hacia_arriba(self):
        self.assertEqual(indicators.quantize_percentage(Decimal('66.65')), '66.7')
        self.assertEqual(indicators.quantize_percentage(Decimal('66.64')), '66.6')


class EvaluationIndicatorsTests(ReportsScenario, TestCase):
    """Los indicadores de cada evaluación de una sección (puntos 8 a 10)."""

    def by_name(self, section=None):
        items = indicators.evaluation_indicators(section or self.section_a)
        return {item['evaluation']['name']: item for item in items}

    def add_evaluation(self, name='Examen', section=None):
        return Evaluation.objects.create(section=section or self.section_a, name=name)

    def add_grade(self, evaluation, enrollment, value, status=Grade.Status.OFFICIAL):
        return Grade.objects.create(
            evaluation=evaluation, enrollment=enrollment, value=value, status=status, entered_by=self.profe_a
        )

    def test_resume_una_evaluacion_con_notas_oficiales(self):
        control = self.by_name()['Control 1']

        self.assertEqual(control['evaluation']['weight'], '100.00')
        self.assertIsNone(control['evaluation']['date'])
        self.assertEqual(control['average'], {'value': '5.0', 'reason': None})
        self.assertEqual(control['min'], {'value': '4.0', 'reason': None})
        self.assertEqual(control['max'], {'value': '6.0', 'reason': None})
        self.assertEqual(control['official_rate'], {'value': '100.0', 'reason': None})
        self.assertEqual(control['pending_rate'], {'value': '0.0', 'reason': None})
        self.assertEqual(control['counts'], {'enrollments': 2, 'official': 2, 'pending': 0})

    def test_el_promedio_de_la_evaluacion_se_redondea_a_un_decimal(self):
        quiz = self.add_evaluation('Quiz')
        self.add_grade(quiz, self.ana_enrollment, '4.0')
        self.add_grade(quiz, self.beto_enrollment, '4.5')

        # (4,0 + 4,5) / 2 = 4,25, que pasa a 4,3.
        self.assertEqual(self.by_name()['Quiz']['average']['value'], '4.3')

    def test_las_pendientes_se_cuentan_aparte_y_no_entran_a_las_notas(self):
        examen = self.add_evaluation()
        self.add_grade(examen, self.ana_enrollment, '7.0')
        self.add_grade(examen, self.beto_enrollment, '2.0', Grade.Status.PENDING)

        item = self.by_name()['Examen']

        self.assertEqual(item['average']['value'], '7.0')
        self.assertEqual(item['min']['value'], '7.0')
        self.assertEqual(item['max']['value'], '7.0')
        self.assertEqual(item['official_rate']['value'], '50.0')
        self.assertEqual(item['pending_rate']['value'], '50.0')
    def test_una_nota_rechazada_no_cuenta_en_ninguno(self):
        examen = self.add_evaluation()
        self.add_grade(examen, self.ana_enrollment, '7.0')
        self.add_grade(examen, self.beto_enrollment, '2.0', Grade.Status.REJECTED)

        item = self.by_name()['Examen']

        self.assertEqual(item['official_rate']['value'], '50.0')
        self.assertEqual(item['pending_rate']['value'], '0.0')
        self.assertEqual(item['counts'], {'enrollments': 2, 'official': 1, 'pending': 0})

    def test_una_evaluacion_sin_notas_lleva_la_razon_y_un_cero_por_ciento(self):
        self.add_evaluation()
        item = self.by_name()['Examen']

        for name in ('average', 'min', 'max'):
            self.assertEqual(item[name], {'value': None, 'reason': indicators.NO_GRADES})
        # Hay inscripciones y ninguna rindió: 0 % es un valor, no una falta de dato.
        self.assertEqual(item['official_rate'], {'value': '0.0', 'reason': None})
        self.assertEqual(item['pending_rate'], {'value': '0.0', 'reason': None})

    def test_solo_cuentan_las_inscripciones_activas(self):
        Enrollment.objects.filter(pk=self.beto_enrollment.pk).update(is_active=False)

        control = self.by_name()['Control 1']

        self.assertEqual(control['average']['value'], '6.0')
        self.assertEqual(control['official_rate']['value'], '100.0')
        self.assertEqual(control['counts'], {'enrollments': 1, 'official': 1, 'pending': 0})

    def test_sin_inscripciones_los_porcentajes_llevan_la_razon(self):
        self.add_evaluation('Control 1', section=self.section_b)

        item = self.by_name(self.section_b)['Control 1']

        self.assertEqual(item['official_rate'], {'value': None, 'reason': indicators.NO_GRADES})
        self.assertEqual(item['pending_rate'], {'value': None, 'reason': indicators.NO_GRADES})
        self.assertEqual(item['counts'], {'enrollments': 0, 'official': 0, 'pending': 0})

    def test_una_seccion_sin_evaluaciones_no_devuelve_nada(self):
        self.assertEqual(indicators.evaluation_indicators(self.section_b), [])
