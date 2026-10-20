from unittest import mock

from django.db import IntegrityError

from accounts.models import Role, RoleAssignment, User
from syllabus.models import SectionStructure

from .models import Enrollment, Section, SectionSupportStaffMember
from .services import create_sections
from .tests import (
    PASSWORD,
    CourseApiTestCase,
    add_user,
    course_url,
    create_course,
    create_period,
    create_program,
)

SECTIONS_URL = '/api/academics/sections/'


def section_url(section):
    return f'{SECTIONS_URL}{section.pk}/'


class SectionApiTestCase(CourseApiTestCase):
    """
    Base de los tests de editar y agregar secciones (E2-13): un curso de la carrera con
    las secciones 1 a 3, de 40 cupos, y la sesión del Admin de Carrera.
    """

    def setUp(self):
        super().setUp()
        self.course = create_course(self.prueba, program=self.program)
        self.first, self.second, self.third = create_sections(self.course, self.period, 3, 40)
        self.jefe = self.add_program_admin(self.program)
        self.client.force_login(self.jefe)

    def users_without_role(self):
        faculty_admin = User.objects.create_user('decano@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=faculty_admin, role=Role.FACULTY_ADMIN, faculty=self.program.faculty)
        return [faculty_admin] + [
            add_user(self.prueba, role.value, role)
            for role in (Role.UNIVERSITY_ADMIN, Role.PROFESSOR, Role.STUDENT)
        ]

    def sibling_section(self):
        # Una sección de otra carrera de la misma universidad.
        sibling_program = create_program(self.prueba, name='Ingeniería Civil Industrial')
        sibling_course = create_course(self.prueba, code='ICI1000', name='Gestión', program=sibling_program)
        return create_sections(sibling_course, self.period, 1, 30)[0]

    def otra_section(self):
        # Una sección de otra universidad.
        otra_course = create_course(self.otra, code='ECO1000', name='Economía', program=self.otra_program)
        return create_sections(otra_course, self.otra_period, 1, 50)[0]


class EditSectionTests(SectionApiTestCase):
    """Editar una sección (E2-13): solo cambian los cupos, y solo en las secciones de la carrera."""

    def edit(self, section, body):
        return self.client.patch(section_url(section), body, format='json')

    def test_rechaza_sin_sesion(self):
        self.client.logout()

        self.assertEqual(self.edit(self.second, {'capacity': 55}).status_code, 403)

    def test_rechaza_a_usuarios_sin_el_rol(self):
        for user in self.users_without_role():
            self.client.force_login(user)
            with self.subTest(user=user.email):
                self.assertEqual(self.edit(self.second, {'capacity': 55}).status_code, 403)
        self.second.refresh_from_db()
        self.assertEqual(self.second.capacity, 40)

    def test_el_admin_de_carrera_cambia_los_cupos(self):
        response = self.edit(self.second, {'capacity': 55})

        self.assertEqual(response.status_code, 200)
        self.second.refresh_from_db()
        self.assertEqual(self.second.capacity, 55)

    def test_responde_la_seccion_como_el_detalle_del_curso(self):
        data = self.edit(self.second, {'capacity': 55}).json()

        self.assertEqual(
            set(data), {'id', 'number', 'capacity', 'is_active', 'academic_period', 'professor'}
        )
        self.assertEqual(data['id'], self.second.pk)
        self.assertEqual(data['number'], 2)
        self.assertEqual(data['capacity'], 55)
        self.assertEqual(data['academic_period']['code'], '2026-20')
        self.assertIsNone(data['professor'])

    def test_al_volver_a_consultar_el_curso_se_ven_los_cupos_nuevos(self):
        self.edit(self.second, {'capacity': 55})

        sections = self.client.get(course_url(self.course)).json()['sections']

        self.assertEqual([(s['number'], s['capacity']) for s in sections], [(1, 40), (2, 55), (3, 40)])

    def test_no_cambia_las_otras_secciones_del_curso(self):
        self.edit(self.second, {'capacity': 55})

        for section in (self.first, self.third):
            section.refresh_from_db()
            self.assertEqual(section.capacity, 40)

    def test_no_permite_editar_una_seccion_de_otra_carrera(self):
        for section in (self.sibling_section(), self.otra_section()):
            with self.subTest(section=str(section)):
                response = self.edit(section, {'capacity': 99})

                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), {'detail': 'La sección no existe.'})
                capacity = section.capacity
                section.refresh_from_db()
                self.assertEqual(section.capacity, capacity)

    def test_una_seccion_que_no_existe_responde_404(self):
        response = self.client.patch(f'{SECTIONS_URL}999999/', {'capacity': 55}, format='json')

        self.assertEqual(response.status_code, 404)

    def test_el_superadmin_edita_secciones_de_cualquier_carrera(self):
        self.client.force_login(self.superadmin)

        for section in (self.second, self.sibling_section(), self.otra_section()):
            with self.subTest(section=str(section)):
                self.assertEqual(self.edit(section, {'capacity': 77}).status_code, 200)
                section.refresh_from_db()
                self.assertEqual(section.capacity, 77)

    def test_ignora_el_numero_curso_periodo_profesor_y_estado_del_body(self):
        other_course = create_course(self.prueba, code='ICC5000', name='Otro', program=self.program)
        other_period = create_period(self.prueba, year=2027)
        professor = add_user(self.prueba, 'profe', Role.PROFESSOR)

        response = self.edit(
            self.second,
            {
                'capacity': 55,
                'number': 9,
                'course': other_course.pk,
                'academic_period': other_period.pk,
                'professor': professor.pk,
                'is_active': False,
            },
        )

        self.assertEqual(response.status_code, 200)
        self.second.refresh_from_db()
        self.assertEqual(self.second.capacity, 55)
        self.assertEqual(self.second.number, 2)
        self.assertEqual(self.second.course, self.course)
        self.assertEqual(self.second.academic_period, self.period)
        self.assertIsNone(self.second.professor)
        self.assertTrue(self.second.is_active)

    def test_un_body_sin_cupos_no_cambia_nada(self):
        response = self.edit(self.second, {})

        self.assertEqual(response.status_code, 200)
        self.second.refresh_from_db()
        self.assertEqual(self.second.capacity, 40)

    def test_rechaza_cupos_fuera_de_rango_o_no_numericos(self):
        for value in (0, -1, 201, 'muchos', None):
            with self.subTest(capacity=value):
                response = self.edit(self.second, {'capacity': value})

                self.assertEqual(response.status_code, 400)
                self.assertIn('capacity', response.json())
        self.second.refresh_from_db()
        self.assertEqual(self.second.capacity, 40)

    def test_acepta_los_cupos_limite(self):
        for value in (1, 200):
            with self.subTest(capacity=value):
                self.assertEqual(self.edit(self.second, {'capacity': value}).status_code, 200)

    def test_no_baja_los_cupos_bajo_los_alumnos_inscritos_vigentes(self):
        for name in ('ana', 'beto'):
            Enrollment.objects.create(section=self.second, student=add_user(self.prueba, name, Role.STUDENT))
        # Un desinscrito no cuenta.
        Enrollment.objects.create(
            section=self.second, student=add_user(self.prueba, 'caro', Role.STUDENT), is_active=False
        )

        response = self.edit(self.second, {'capacity': 1})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'capacity': ['Los cupos no pueden ser menos que los alumnos inscritos (2).']}
        )
        self.assertEqual(self.edit(self.second, {'capacity': 2}).status_code, 200)

    def test_rechaza_editar_una_seccion_desactivada(self):
        self.second.is_active = False
        self.second.save()

        response = self.edit(self.second, {'capacity': 55})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La sección está desactivada.'})

    def test_rechaza_editar_si_la_carrera_o_la_facultad_estan_desactivadas(self):
        cases = [
            (self.program, 'La carrera está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
        ]
        for model, message in cases:
            with self.subTest(message=message):
                model.is_active = False
                model.save()

                response = self.edit(self.second, {'capacity': 55})

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': message})
                model.is_active = True
                model.save()

    def test_rechaza_editar_si_la_universidad_esta_desactivada(self):
        # La sesión del Admin de Carrera ya se rechaza en ese caso: lo ve el SuperAdmin.
        self.client.force_login(self.superadmin)
        self.prueba.is_active = False
        self.prueba.save()

        response = self.edit(self.second, {'capacity': 55})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})

    def test_permite_editar_si_solo_el_curso_o_el_periodo_estan_desactivados(self):
        for model in (self.course, self.period):
            with self.subTest(model=type(model).__name__):
                model.is_active = False
                model.save()

                self.assertEqual(self.edit(self.second, {'capacity': 55}).status_code, 200)
                model.is_active = True
                model.save()

    def test_no_borra_las_inscripciones_los_ayudantes_ni_la_estructura(self):
        student = add_user(self.prueba, 'ana', Role.STUDENT)
        enrollment = Enrollment.objects.create(section=self.second, student=student)
        assistant = add_user(self.prueba, 'ayudante', Role.TEACHING_ASSISTANT)
        support = SectionSupportStaffMember.objects.create(
            section=self.second, user=assistant, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
        )
        structure = SectionStructure.objects.create(section=self.second)

        self.assertEqual(self.edit(self.second, {'capacity': 55}).status_code, 200)

        self.assertEqual(list(self.second.enrollments.all()), [enrollment])
        enrollment.refresh_from_db()
        self.assertTrue(enrollment.is_active)
        self.assertEqual(list(self.second.support_staff.all()), [support])
        self.assertEqual(list(self.second.structures.all()), [structure])


class AddSectionTests(SectionApiTestCase):
    """Agregar una sección al final de un curso (E2-13): la siguiente al mayor número."""

    def add(self, **body):
        # Por defecto agrega una sección de 35 cupos al curso; None quita el campo.
        values = {'course': self.course.pk, 'capacity': 35}
        values.update(body)
        values = {key: value for key, value in values.items() if value is not None}
        return self.client.post(SECTIONS_URL, values, format='json')

    def test_rechaza_sin_sesion(self):
        self.client.logout()

        self.assertEqual(self.add().status_code, 403)

    def test_rechaza_a_usuarios_sin_el_rol(self):
        for user in self.users_without_role():
            self.client.force_login(user)
            with self.subTest(user=user.email):
                self.assertEqual(self.add().status_code, 403)
        self.assertEqual(self.course.sections.count(), 3)

    def test_agrega_la_seccion_siguiente_en_el_periodo_de_la_seccion_1(self):
        response = self.add()

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data['number'], 4)
        self.assertEqual(data['capacity'], 35)
        self.assertTrue(data['is_active'])
        self.assertIsNone(data['professor'])
        self.assertEqual(data['academic_period']['id'], self.period.pk)
        section = Section.objects.get(pk=data['id'])
        self.assertEqual(section.course, self.course)
        self.assertEqual(section.academic_period, self.period)

    def test_aparece_al_consultar_el_curso(self):
        self.add()

        sections = self.client.get(course_url(self.course)).json()['sections']

        self.assertEqual([(s['number'], s['capacity']) for s in sections], [(1, 40), (2, 40), (3, 40), (4, 35)])

    def test_cuenta_las_secciones_desactivadas_para_el_numero(self):
        self.third.is_active = False
        self.third.save()

        self.assertEqual(self.add().json()['number'], 4)

    def test_no_cambia_las_otras_secciones_del_curso(self):
        self.add()

        for section in (self.first, self.second, self.third):
            section.refresh_from_db()
            self.assertEqual((section.capacity, section.is_active), (40, True))

    def test_ignora_el_numero_periodo_profesor_y_estado_del_body(self):
        other_period = create_period(self.prueba, year=2027)
        professor = add_user(self.prueba, 'profe', Role.PROFESSOR)

        response = self.add(number=9, academic_period=other_period.pk, professor=professor.pk, is_active=False)

        self.assertEqual(response.status_code, 201)
        section = Section.objects.get(pk=response.json()['id'])
        self.assertEqual(section.number, 4)
        self.assertEqual(section.academic_period, self.period)
        self.assertIsNone(section.professor)
        self.assertTrue(section.is_active)

    def test_rechaza_un_curso_de_otra_carrera_o_que_no_existe(self):
        sibling_course = self.sibling_section().course
        otra_course = self.otra_section().course
        for course_id in (sibling_course.pk, otra_course.pk, 999999):
            with self.subTest(course=course_id):
                response = self.add(course=course_id)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'course': ['El curso no existe.']})
        self.assertEqual(sibling_course.sections.count(), 1)
        self.assertEqual(otra_course.sections.count(), 1)

    def test_el_curso_es_obligatorio_y_un_numero_entero(self):
        cases = [
            ({'course': None}, 'Este campo es obligatorio.'),
            ({'course': ''}, 'Este campo es obligatorio.'),
            ({'course': 'abc'}, 'Debe ser un número entero.'),
        ]
        for body, message in cases:
            with self.subTest(body=body):
                response = self.add(**body)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'course': [message]})

    def test_rechaza_cupos_faltantes_fuera_de_rango_o_no_numericos(self):
        for value in (None, 0, 201, 'muchos'):
            with self.subTest(capacity=value):
                response = self.add(capacity=value)

                self.assertEqual(response.status_code, 400)
                self.assertIn('capacity', response.json())
        self.assertEqual(self.course.sections.count(), 3)

    def test_rechaza_agregar_si_algo_esta_desactivado(self):
        cases = [
            (self.course, 'El curso está desactivado.'),
            (self.period, 'El período académico está desactivado.'),
            (self.program, 'La carrera está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
        ]
        for model, message in cases:
            with self.subTest(message=message):
                model.is_active = False
                model.save()

                response = self.add()

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': message})
                model.is_active = True
                model.save()
        self.assertEqual(self.course.sections.count(), 3)

    def test_rechaza_agregar_si_la_universidad_esta_desactivada(self):
        self.client.force_login(self.superadmin)
        self.prueba.is_active = False
        self.prueba.save()

        response = self.add()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})

    def test_rechaza_un_curso_sin_seccion_1(self):
        empty_course = create_course(self.prueba, code='ICC9999', name='Sin secciones', program=self.program)

        response = self.add(course=empty_course.pk)

        self.assertEqual(response.status_code, 409)
        self.assertFalse(empty_course.sections.exists())

    def test_no_pasa_del_maximo_de_secciones(self):
        full_course = create_course(self.prueba, code='ICC2000', name='Lleno', program=self.program)
        create_sections(full_course, self.period, 20, 40)

        response = self.add(course=full_course.pk)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'course': ['El curso ya tiene el máximo de 20 secciones en este período.']}
        )
        self.assertEqual(full_course.sections.count(), 20)

    def test_si_otra_peticion_toma_el_numero_responde_409(self):
        with mock.patch('academics.views.SectionCapacitySerializer.save', side_effect=IntegrityError):
            response = self.add()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Se agregó otra sección al mismo tiempo; vuelve a intentarlo.'})

    def test_el_superadmin_agrega_secciones_en_cualquier_carrera(self):
        self.client.force_login(self.superadmin)
        otra_course = self.otra_section().course

        response = self.add(course=otra_course.pk)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['number'], 2)
        self.assertEqual(response.json()['academic_period']['id'], self.otra_period.pk)
