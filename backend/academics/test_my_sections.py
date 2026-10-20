from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University
from user_management.models import UserProfile

from .models import Enrollment, Section
from .tests import PASSWORD, create_course, create_period, create_program

MY_SECTIONS_URL = '/api/academics/my-sections/'


class MySectionsApiTests(TestCase):
    """Ver mis secciones (E2-20): el profesor ve solo las secciones que tiene asignadas."""

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.period = create_period(self.prueba)
        self.course = create_course(self.prueba, program=self.program)
        self.profe = self.registered('profe', Role.PROFESSOR)
        self.client.force_login(self.profe)

    def registered(self, name, role, rut='99999999-9'):
        user = User.objects.create_user(f'{name}@{self.prueba.domain}', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def section(self, number=1, professor=None, course=None, **fields):
        return Section.objects.create(
            course=course or self.course,
            academic_period=self.period,
            number=number,
            capacity=40,
            professor=professor,
            **fields,
        )

    def listed(self):
        return self.client.get(MY_SECTIONS_URL)

    def test_el_profesor_ve_las_secciones_que_tiene_asignadas(self):
        mine = self.section(1, self.profe)
        other = self.section(2, self.registered('otro', Role.PROFESSOR, rut='11111111-1'))
        self.section(3)

        response = self.listed()

        self.assertEqual(response.status_code, 200)
        ids = [item['id'] for item in response.json()]
        self.assertEqual(ids, [mine.pk])
        self.assertNotIn(other.pk, ids)

    def test_cada_seccion_muestra_su_curso_periodo_carrera_y_universidad(self):
        section = self.section(2, self.profe)

        item = self.listed().json()[0]

        self.assertEqual(item['id'], section.pk)
        self.assertEqual(item['number'], 2)
        self.assertEqual(item['course'], {'id': self.course.pk, 'code': 'ICC4204', 'name': self.course.name})
        self.assertEqual(item['period'], {'id': self.period.pk, 'code': '2026-20'})
        self.assertEqual(item['program'], {'id': self.program.pk, 'name': 'Ingeniería Civil'})
        self.assertEqual(item['faculty']['name'], 'Facultad de Ingeniería')
        self.assertEqual(item['university'], {'id': self.prueba.pk, 'name': 'Universidad de Prueba'})

    def test_cuenta_solo_los_alumnos_inscritos_vigentes(self):
        section = self.section(1, self.profe)
        Enrollment.objects.create(section=section, student=self.registered('ana', Role.STUDENT, rut='22222222-2'))
        Enrollment.objects.create(
            section=section, student=self.registered('beto', Role.STUDENT, rut='33333333-3'), is_active=False
        )

        self.assertEqual(self.listed().json()[0]['student_count'], 1)

    def test_una_seccion_desactivada_se_lista_marcada(self):
        self.section(1, self.profe, is_active=False)

        self.assertFalse(self.listed().json()[0]['is_active'])

    def test_sin_secciones_asignadas_la_lista_esta_vacia(self):
        self.assertEqual(self.listed().json(), [])

    def test_las_secciones_de_otras_carreras_de_la_misma_universidad_muestran_su_propia_carrera(self):
        other_program = create_program(self.prueba, name='Ingeniería Comercial')
        self.section(1, self.profe)
        self.section(1, self.profe, course=create_course(self.prueba, code='ECO101', program=other_program))

        programs = sorted(item['program']['name'] for item in self.listed().json())

        self.assertEqual(programs, ['Ingeniería Civil', 'Ingeniería Comercial'])

    def test_un_alumno_no_puede_usar_la_lista(self):
        self.client.force_login(self.registered('ana', Role.STUDENT, rut='22222222-2'))

        self.assertEqual(self.listed().status_code, 403)

    def test_sin_sesion_responde_403(self):
        self.client.logout()

        self.assertIn(self.listed().status_code, (401, 403))
