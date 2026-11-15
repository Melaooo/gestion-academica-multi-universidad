from datetime import date

from django.test import TestCase

from academics.models import AcademicPeriod, Enrollment, Section
from academics.tests import create_course
from accounts.models import Role, RoleAssignment
from institutions.models import University

from .models import Evaluation
from .testing import GradesApiMixin

BASE = '/api/grades'
PERIODS_URL = '/api/academics/periods/'


def period(university, term, start, deadline, end):
    """Un período de 2026 de la universidad con sus fechas de inicio, cierre de notas y término."""
    return AcademicPeriod.objects.create(
        university=university, year=2026, term=term, start_date=start, grades_deadline=deadline, end_date=end
    )


class AutomaticCloseTests(GradesApiMixin, TestCase):
    """
    El cierre automático es por universidad y período (E7-11): cada período cierra con su propia fecha
    de cierre de notas, sin tocar los demás. Hoy es el 1 de diciembre:

    - Prueba 2026-20 cierra el 15 de diciembre: abierta.
    - Prueba 2026-10 cerró el 10 de julio: cerrada.
    - Otra 2026-20 cerró el 30 de noviembre: cerrada.
    """

    def setUp(self):
        super().setUp()
        self.today.return_value = date(2026, 12, 1)
        self.first_term = period(self.prueba, AcademicPeriod.Term.FIRST, date(2026, 3, 1), date(2026, 7, 10), date(2026, 7, 31))
        self.old_section = Section.objects.create(
            course=self.course, academic_period=self.first_term, number=1, capacity=40, professor=self.profe
        )
        self.otra = University.objects.create(name='Otra', domain='otra.cl')
        otra_period = period(self.otra, AcademicPeriod.Term.SECOND, date(2026, 8, 1), date(2026, 11, 30), date(2026, 12, 31))
        self.otra_profe = self.registered('profe', Role.PROFESSOR, university=self.otra)
        self.otra_section = Section.objects.create(
            course=create_course(self.otra), academic_period=otra_period, number=1, capacity=40, professor=self.otra_profe
        )

    def put_grade(self, section, professor):
        """El profesor ingresa una nota en una evaluación nueva de su sección."""
        student = self.registered(f'alumno{section.pk}', university=section.academic_period.university)
        enrollment = Enrollment.objects.create(section=section, student=student)
        evaluation = Evaluation.objects.create(section=section, name='Control 1')
        self.client.force_login(professor)
        return self.client.put(
            f'{BASE}/my-sections/{section.pk}/evaluations/{evaluation.pk}/grades/',
            {'grades': [{'enrollment': enrollment.pk, 'value': '5.0'}]},
            format='json',
        )

    def test_cada_periodo_de_la_universidad_cierra_con_su_propia_fecha(self):
        self.assertEqual(self.put_grade(self.section, self.profe).status_code, 200)
        self.assertEqual(self.put_grade(self.old_section, self.profe).status_code, 409)

    def test_el_cierre_de_una_universidad_no_afecta_a_otra(self):
        # La otra universidad ya cerró su 2026-20; el de Prueba, con su propia fecha, sigue abierto.
        self.assertEqual(self.put_grade(self.otra_section, self.otra_profe).status_code, 409)
        self.assertEqual(self.put_grade(self.section, self.profe).status_code, 200)

    def test_las_actas_reflejan_el_cierre_de_cada_periodo(self):
        dean = self.registered('decano')
        RoleAssignment.objects.create(user=dean, role=Role.FACULTY_ADMIN, faculty=self.program.faculty)
        self.client.force_login(dean)

        rows = {row['id']: row['record_closed'] for row in self.client.get(f'{BASE}/records/').json()}

        self.assertEqual(rows, {self.section.pk: False, self.old_section.pk: True})

    def test_el_admin_de_universidad_ve_el_estado_de_las_actas_de_cada_periodo(self):
        self.client.force_login(self.registered('rectora', Role.UNIVERSITY_ADMIN))

        periods = {period['id']: period['grades_closed'] for period in self.client.get(PERIODS_URL).json()}

        self.assertEqual(periods, {self.period.pk: False, self.first_term.pk: True})

    def test_al_adelantar_la_fecha_en_el_periodo_las_actas_se_cierran(self):
        self.client.force_login(self.registered('rectora', Role.UNIVERSITY_ADMIN))

        response = self.client.patch(
            f'{PERIODS_URL}{self.period.pk}/', {'grades_deadline': '2026-11-30'}, format='json'
        )

        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()['grades_closed'], True)
        self.assertEqual(self.put_grade(self.section, self.profe).status_code, 409)
