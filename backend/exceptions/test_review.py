from django.test import TestCase
from django.utils import timezone

from academics.models import Enrollment, Section
from academics.tests import create_course, create_program
from accounts.models import Role
from grades.models import Evaluation
from institutions.models import University
from organization.models import Faculty

from .models import ExceptionStatus
from .testing import ExceptionsScenario

FACULTY_REQUESTS_URL = '/api/exceptions/my-faculty/requests/'


class FacultyRequestsApiTests(ExceptionsScenario, TestCase):
    """
    Las solicitudes de excepción pendientes de la facultad, para el Admin de Facultad (E7-08). El acta
    está cerrada, que es cuando hay solicitudes pendientes.
    """

    def setUp(self):
        super().setUp()
        self.close_record()
        self.decana = self.faculty_admin()
        self.client.force_login(self.decana)

    def get(self):
        return self.client.get(FACULTY_REQUESTS_URL)

    def listed(self):
        return [item['id'] for item in self.get().json()]

    def medicine_request(self):
        """Una solicitud pendiente en una sección de la Facultad de Medicina, de la misma universidad."""
        program = create_program(self.prueba, name='Medicina', faculty_name='Facultad de Medicina')
        section = Section.objects.create(
            course=create_course(self.prueba, code='MED101', name='Anatomía', program=program),
            academic_period=self.period,
            number=1,
            capacity=40,
            professor=self.profe,
        )
        enrollment = Enrollment.objects.create(section=section, student=self.registered('beto', Role.STUDENT))
        evaluation = Evaluation.objects.create(section=section, name='Control 1')
        return self.exception_request(grade=self.official_grade(enrollment, '4.0', evaluation=evaluation))

    def test_lista_las_pendientes_de_la_facultad_de_la_mas_antigua_a_la_mas_nueva(self):
        primera = self.exception_request('6.5')
        beto = Enrollment.objects.create(section=self.section, student=self.registered('beto', Role.STUDENT))
        segunda = self.exception_request(grade=self.official_grade(beto, '3.0'))

        self.assertEqual(self.listed(), [primera.pk, segunda.pk])

    def test_cada_solicitud_trae_la_seccion_el_alumno_la_nota_el_profesor_y_la_justificacion(self):
        self.exception_request('6.5')

        [solicitud] = self.get().json()

        self.assertEqual(
            solicitud['section'],
            {
                'id': self.section.pk,
                'number': 1,
                'is_active': True,
                'record_closed': True,
                'course': {'code': self.course.code, 'name': self.course.name},
                'period': {'code': self.period.code},
            },
        )
        self.assertEqual(
            solicitud['grade'],
            {
                'id': self.ana_grade.pk,
                'evaluation': {'id': self.control.pk, 'name': 'Control 1'},
                'enrollment': self.ana_enrollment.pk,
                'student': {'id': self.ana.pk, 'email': 'ana@prueba.cl', 'full_name': 'Ana'},
            },
        )
        self.assertIs(solicitud['enrollment_active'], True)
        self.assertEqual(
            (solicitud['previous_value'], solicitud['proposed_value'], solicitud['status']), ('5.0', '6.5', 'pending')
        )
        self.assertEqual(
            solicitud['requested_by'], {'id': self.profe.pk, 'email': 'profe@prueba.cl', 'full_name': 'Profe'}
        )
        self.assertEqual(solicitud['justification'], 'Hubo un error al digitar la nota del control.')

    def test_las_resueltas_dejan_de_aparecer(self):
        resolved = {'reviewed_by': self.decana, 'reviewed_at': timezone.now()}
        self.exception_request(status=ExceptionStatus.APPROVED, **resolved)
        self.exception_request(
            status=ExceptionStatus.REJECTED, rejection_reason='La nota está bien ingresada.', **resolved
        )
        self.exception_request(status=ExceptionStatus.APPLIED, reviewed_at=timezone.now())
        pendiente = self.exception_request('6.5')

        self.assertEqual(self.listed(), [pendiente.pk])

    def test_no_trae_las_de_otra_facultad(self):
        self.medicine_request()
        propia = self.exception_request()

        self.assertEqual(self.listed(), [propia.pk])

    def test_el_admin_de_otra_facultad_ve_solo_las_suyas(self):
        self.exception_request()
        de_medicina = self.medicine_request()
        self.client.force_login(self.faculty_admin('decano', faculty=Faculty.objects.get(name='Facultad de Medicina')))

        self.assertEqual(self.listed(), [de_medicina.pk])

    def test_el_admin_de_una_facultad_de_otra_universidad_no_las_ve(self):
        self.exception_request()
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(self.faculty_admin('intruso', faculty=create_program(otra).faculty))

        self.assertEqual(self.get().json(), [])

    def test_la_de_un_alumno_que_ya_no_esta_inscrito_sigue_en_la_lista_marcada(self):
        exception_request = self.exception_request()
        Enrollment.objects.filter(pk=self.ana_enrollment.pk).update(is_active=False)

        [solicitud] = self.get().json()

        self.assertEqual((solicitud['id'], solicitud['enrollment_active']), (exception_request.pk, False))
        self.assertEqual(solicitud['grade']['student']['email'], 'ana@prueba.cl')

    def test_una_seccion_desactivada_sigue_en_la_lista_marcada(self):
        exception_request = self.exception_request()
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        [solicitud] = self.get().json()

        self.assertEqual((solicitud['id'], solicitud['section']['is_active']), (exception_request.pk, False))

    def test_con_la_facultad_desactivada_no_hay_acceso(self):
        Faculty.objects.filter(pk=self.program.faculty_id).update(is_active=False)

        response = self.get()

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {'detail': 'Tu facultad está desactivada.'})

    def test_solo_el_admin_de_facultad_consulta_las_pendientes(self):
        for user in [self.profe, self.ana, self.registered('rectora', Role.UNIVERSITY_ADMIN)]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.get().status_code, 403)

    def test_el_superadmin_no_tiene_facultad_propia(self):
        self.login_as_superadmin()

        self.assertEqual(self.get().status_code, 403)
