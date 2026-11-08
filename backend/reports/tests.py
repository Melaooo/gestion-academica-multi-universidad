from datetime import date
from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from academics.models import AcademicPeriod, Course, Enrollment, Section
from accounts.models import Role, RoleAssignment, User
from attendance.models import AttendanceRecord, AttendanceStatus, ClassSession
from grades.models import Evaluation, Grade
from institutions.models import University
from organization.models import Faculty, Program
from user_management.models import UserProfile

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
