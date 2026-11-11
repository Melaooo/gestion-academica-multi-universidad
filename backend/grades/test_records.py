from datetime import timedelta

from django.test import TestCase

from academics.models import Enrollment, Section, SectionSupportStaffMember
from academics.tests import create_course, create_period, create_program
from academics.views import SECTION_INACTIVE
from accounts.models import Role, RoleAssignment
from institutions.models import University

from .models import Evaluation, Grade
from .testing import GradesApiMixin

BASE = '/api/grades'
RECORDS = f'{BASE}/records/'


class RecordClosedTests(GradesApiMixin, TestCase):
    """Con el acta cerrada no se puede cambiar nada, y lo que quedó, queda (E7-05)."""

    def setUp(self):
        super().setUp()
        self.helper = self.registered('ayudante', Role.TEACHING_ASSISTANT)
        SectionSupportStaffMember.objects.create(
            section=self.section, user=self.helper, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
        )
        self.student = self.registered('alumna')
        self.enrollment = Enrollment.objects.create(section=self.section, student=self.student)
        self.evaluation = Evaluation.objects.create(section=self.section, name='Control 1', weight=100)
        self.url = f'{BASE}/my-sections/{self.section.pk}'
        self.grades_url = f'{self.url}/evaluations/{self.evaluation.pk}/grades/'
        self.body = {'grades': [{'enrollment': self.enrollment.pk, 'value': '6.0'}]}

    def pending_grade(self):
        return Grade.objects.create(
            evaluation=self.evaluation,
            enrollment=self.enrollment,
            value='5.0',
            status=Grade.Status.PENDING,
            entered_by=self.helper,
        )

    def assert_closed(self, response):
        self.assertEqual(response.status_code, 409)
        self.assertIn('acta', response.data['detail'])

    def test_el_ultimo_dia_el_acta_sigue_abierta_y_al_dia_siguiente_se_cierra(self):
        self.today.return_value = self.period.grades_deadline
        self.assertEqual(self.client.put(self.grades_url, self.body, format='json').status_code, 200)

        self.today.return_value = self.period.grades_deadline + timedelta(days=1)
        self.assert_closed(self.client.put(self.grades_url, self.body, format='json'))

    def test_atrasar_la_fecha_reabre_el_acta(self):
        self.close_record()
        self.period.grades_deadline += timedelta(days=2)
        self.period.save()

        self.assertEqual(self.client.put(self.grades_url, self.body, format='json').status_code, 200)

    def test_el_profesor_no_ingresa_ni_cambia_notas(self):
        self.close_record()

        self.assert_closed(self.client.put(self.grades_url, self.body, format='json'))
        self.assertFalse(Grade.objects.exists())

    def test_no_se_cambian_evaluaciones_ni_ponderaciones(self):
        self.close_record()
        detail = f'{self.url}/evaluations/{self.evaluation.pk}/'

        self.assert_closed(self.client.post(f'{self.url}/evaluations/', {'name': 'Examen'}, format='json'))
        self.assert_closed(self.client.patch(detail, {'name': 'Otro'}, format='json'))
        self.assert_closed(self.client.delete(detail))
        self.assert_closed(
            self.client.put(
                f'{self.url}/weights/',
                {'weights': [{'evaluation': self.evaluation.pk, 'weight': '100'}]},
                format='json',
            )
        )
        self.evaluation.refresh_from_db()
        self.assertEqual(self.evaluation.name, 'Control 1')

    def test_una_nota_pendiente_queda_pendiente(self):
        grade = self.pending_grade()
        self.close_record()

        self.assert_closed(self.client.post(f'{self.url}/pending-grades/{grade.pk}/approve/'))
        self.assert_closed(self.client.post(f'{self.url}/pending-grades/{grade.pk}/reject/'))
        grade.refresh_from_db()
        self.assertEqual(grade.status, Grade.Status.PENDING)

    def test_el_ayudante_no_ingresa_notas(self):
        self.close_record()
        self.client.force_login(self.helper)
        url = f'{BASE}/my-support-sections/{self.section.pk}/evaluations/{self.evaluation.pk}/grades/'

        self.assert_closed(self.client.put(url, self.body, format='json'))
        self.assertFalse(Grade.objects.exists())

    def test_con_la_seccion_desactivada_y_el_acta_cerrada_gana_el_aviso_de_seccion_desactivada(self):
        self.close_record()
        self.section.is_active = False
        self.section.save()

        response = self.client.put(self.grades_url, self.body, format='json')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['detail'], SECTION_INACTIVE)

    def test_las_consultas_siguen_funcionando_e_indican_el_acta_cerrada(self):
        self.close_record()

        for url in (self.grades_url, f'{self.url}/gradebook/', f'{self.url}/pending-grades/', f'{self.url}/evaluations/'):
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200)
            self.assertIs(response.data['section']['record_closed'], True)


class RecordsTests(GradesApiMixin, TestCase):
    """El Admin de Facultad consulta el estado del acta de las secciones de su facultad (E7-04)."""

    def setUp(self):
        super().setUp()
        self.dean = self.registered('decano')
        RoleAssignment.objects.create(user=self.dean, role=Role.FACULTY_ADMIN, faculty=self.program.faculty)
        self.client.force_login(self.dean)

    def test_muestra_el_estado_de_las_secciones_de_su_facultad(self):
        response = self.client.get(RECORDS)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['id'] for row in response.data], [self.section.pk])
        row = response.data[0]
        self.assertIs(row['record_closed'], False)
        self.assertEqual(row['program'], self.program.name)
        self.assertEqual(row['grades_deadline'], self.period.grades_deadline)
        self.assertEqual(row['professor']['full_name'], 'Profe')

    def test_el_estado_cambia_al_vencer_la_fecha(self):
        self.close_record()

        self.assertIs(self.client.get(RECORDS).data[0]['record_closed'], True)

    def test_una_seccion_sin_profesor_viene_sin_profesor(self):
        self.section.professor = None
        self.section.save()

        self.assertIsNone(self.client.get(RECORDS).data[0]['professor'])

    def test_no_incluye_otras_facultades_de_su_universidad_ni_otras_universidades(self):
        other_program = create_program(self.prueba, name='Derecho', faculty_name='Facultad de Derecho')
        self.course = create_course(self.prueba, program=other_program, code='DER100')
        self.new_section(1)
        otra = University.objects.create(name='Otra', domain='otra.cl')
        Section.objects.create(
            course=create_course(otra),
            academic_period=create_period(otra),
            number=1,
            capacity=40,
        )

        response = self.client.get(RECORDS)

        self.assertEqual([row['id'] for row in response.data], [self.section.pk])

    def test_otros_roles_no_pueden_consultar(self):
        for role in (Role.PROFESSOR, Role.STUDENT, Role.UNIVERSITY_ADMIN):
            user = self.registered(f'rol{role}', role)
            self.client.force_login(user)
            self.assertEqual(self.client.get(RECORDS).status_code, 403, role)
