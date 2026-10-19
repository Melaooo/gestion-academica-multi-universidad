from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University
from user_management.models import UserProfile

from .models import Enrollment, Section
from .tests import PASSWORD, create_course, create_period, create_program


def students_url(section):
    return f'/api/academics/my-sections/{section.pk}/students/'


class MySectionStudentsApiTests(TestCase):
    """Ver alumnos de la sección (E2-21): el profesor consulta los inscritos de sus secciones."""

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.course = create_course(self.prueba, program=self.program)
        self.period = create_period(self.prueba)
        self.profe = self.registered('profe', Role.PROFESSOR)
        self.section = self.new_section(1, self.profe)
        self.client.force_login(self.profe)

    def registered(self, name, role=Role.STUDENT, rut='99999999-9'):
        user = User.objects.create_user(f'{name}@{self.prueba.domain}', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def new_section(self, number, professor=None, **fields):
        return Section.objects.create(
            course=self.course, academic_period=self.period, number=number, capacity=40, professor=professor, **fields
        )

    def students(self, section=None):
        return self.client.get(students_url(section or self.section))

    def emails(self, section=None):
        return [item['student']['email'] for item in self.students(section).json()['students']]

    def test_lista_los_alumnos_inscritos_en_la_seccion(self):
        ana = self.registered('ana', rut='11111111-1')
        beto = self.registered('beto', rut='22222222-2')
        Enrollment.objects.create(section=self.section, student=ana)
        Enrollment.objects.create(section=self.section, student=beto)

        response = self.students()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.emails(), ['ana@prueba.cl', 'beto@prueba.cl'])
        self.assertEqual(
            response.json()['students'][0]['student'], {'id': ana.pk, 'email': 'ana@prueba.cl', 'full_name': 'Ana'}
        )

    def test_incluye_los_datos_de_la_seccion_para_titular_la_pantalla(self):
        self.assertEqual(
            self.students().json()['section'],
            {
                'id': self.section.pk,
                'number': 1,
                'is_active': True,
                'course': {'code': 'ICC4204', 'name': self.course.name},
                'period': {'code': '2026-20'},
            },
        )

    def test_una_seccion_sin_alumnos_responde_una_lista_vacia(self):
        self.assertEqual(self.students().json()['students'], [])

    def test_los_desinscritos_dejan_de_aparecer_en_la_lista_activa(self):
        ana = self.registered('ana', rut='11111111-1')
        beto = self.registered('beto', rut='22222222-2')
        Enrollment.objects.create(section=self.section, student=ana)
        Enrollment.objects.create(section=self.section, student=beto, is_active=False)

        self.assertEqual(self.emails(), ['ana@prueba.cl'])

    def test_la_lista_refleja_una_desinscripcion_hecha_despues(self):
        ana = self.registered('ana', rut='11111111-1')
        enrollment = Enrollment.objects.create(section=self.section, student=ana)
        self.assertEqual(self.emails(), ['ana@prueba.cl'])

        enrollment.is_active = False
        enrollment.save()

        self.assertEqual(self.emails(), [])

    def test_no_muestra_los_alumnos_de_otra_seccion_del_mismo_profesor(self):
        other = self.new_section(2, self.profe)
        Enrollment.objects.create(section=other, student=self.registered('ana', rut='11111111-1'))

        self.assertEqual(self.emails(), [])
        self.assertEqual(self.emails(other), ['ana@prueba.cl'])

    def test_no_puede_ver_los_alumnos_de_una_seccion_que_no_tiene_asignada(self):
        other_professor = self.registered('otro', Role.PROFESSOR, rut='33333333-3')
        other = self.new_section(2, other_professor)
        Enrollment.objects.create(section=other, student=self.registered('ana', rut='11111111-1'))

        response = self.students(other)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La sección no existe.'})

    def test_una_seccion_sin_profesor_responde_404(self):
        self.assertEqual(self.students(self.new_section(2)).status_code, 404)

    def test_una_seccion_inexistente_responde_404(self):
        self.assertEqual(self.client.get('/api/academics/my-sections/9999/students/').status_code, 404)

    def test_una_seccion_desactivada_sigue_siendo_consultable(self):
        self.section.is_active = False
        self.section.save()

        response = self.students()

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['section']['is_active'])

    def test_un_alumno_no_puede_usar_la_vista(self):
        ana = self.registered('ana', rut='11111111-1')
        Enrollment.objects.create(section=self.section, student=ana)
        self.client.force_login(ana)

        self.assertEqual(self.students().status_code, 403)

    def test_sin_sesion_no_puede_usar_la_vista(self):
        self.client.logout()

        self.assertIn(self.students().status_code, (401, 403))
