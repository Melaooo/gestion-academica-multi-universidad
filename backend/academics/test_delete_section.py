from accounts.models import Role, User
from syllabus.models import SectionStructure

from .models import Course, Enrollment, Section, SectionSupportStaffMember
from .services import create_sections
from .test_edit_section import SECTIONS_URL, SectionApiTestCase, section_url
from .tests import add_user, course_url, create_course, create_professor


def deactivate_url(section):
    return f'{section_url(section)}deactivate/'


def activate_url(section):
    return f'{section_url(section)}activate/'


class SectionAvailabilityTestCase(SectionApiTestCase):
    """Base de los tests de desactivar, reactivar y eliminar secciones (E2-14)."""

    def deactivate(self, section):
        return self.client.post(deactivate_url(section))

    def activate(self, section):
        return self.client.post(activate_url(section))

    def delete(self, section):
        return self.client.delete(section_url(section))

    def set_inactive(self, *sections):
        for section in sections:
            section.is_active = False
            section.save()

    def operations(self, section):
        return {
            'desactivar': lambda: self.deactivate(section),
            'reactivar': lambda: self.activate(section),
            'eliminar': lambda: self.delete(section),
        }


class SectionAvailabilityPermissionTests(SectionAvailabilityTestCase):
    """Las tres operaciones son del Admin de Carrera (y del SuperAdmin), solo en su carrera."""

    def test_rechaza_sin_sesion(self):
        self.set_inactive(self.third)
        self.client.logout()

        for name, operation in self.operations(self.third).items():
            with self.subTest(operation=name):
                self.assertEqual(operation().status_code, 403)
        self.assertTrue(Section.objects.filter(pk=self.third.pk).exists())

    def test_rechaza_a_usuarios_sin_el_rol(self):
        self.set_inactive(self.third)

        for user in self.users_without_role():
            self.client.force_login(user)
            for name, operation in self.operations(self.third).items():
                with self.subTest(user=user.email, operation=name):
                    self.assertEqual(operation().status_code, 403)
        self.third.refresh_from_db()
        self.assertFalse(self.third.is_active)

    def test_una_seccion_de_otra_carrera_responde_404_y_no_cambia(self):
        for section in (self.sibling_section(), self.otra_section()):
            self.set_inactive(section)
            for name, operation in self.operations(section).items():
                with self.subTest(section=str(section), operation=name):
                    response = operation()

                    self.assertEqual(response.status_code, 404)
                    self.assertEqual(response.json(), {'detail': 'La sección no existe.'})
            section.refresh_from_db()
            self.assertFalse(section.is_active)

    def test_una_seccion_que_no_existe_responde_404(self):
        for url in (f'{SECTIONS_URL}999999/deactivate/', f'{SECTIONS_URL}999999/activate/'):
            with self.subTest(url=url):
                self.assertEqual(self.client.post(url).status_code, 404)
        self.assertEqual(self.client.delete(f'{SECTIONS_URL}999999/').status_code, 404)

    def test_el_superadmin_opera_en_cualquier_carrera(self):
        self.client.force_login(self.superadmin)

        for section in (self.third, self.sibling_section(), self.otra_section()):
            with self.subTest(section=str(section)):
                self.assertEqual(self.deactivate(section).status_code, 200)
                self.assertEqual(self.activate(section).status_code, 200)
                self.assertEqual(self.deactivate(section).status_code, 200)
                self.assertEqual(self.delete(section).status_code, 204)
                self.assertFalse(Section.objects.filter(pk=section.pk).exists())


class DeactivateSectionTests(SectionAvailabilityTestCase):
    """Desactivar una sección (E2-14): deja de admitir operaciones y no toca las demás."""

    def test_desactiva_la_seccion(self):
        response = self.deactivate(self.second)

        self.assertEqual(response.status_code, 200)
        self.second.refresh_from_db()
        self.assertFalse(self.second.is_active)

    def test_responde_la_seccion_como_el_detalle_del_curso(self):
        data = self.deactivate(self.second).json()

        self.assertEqual(
            set(data), {'id', 'number', 'capacity', 'is_active', 'academic_period', 'professor'}
        )
        self.assertEqual(data['id'], self.second.pk)
        self.assertEqual(data['number'], 2)
        self.assertFalse(data['is_active'])
        self.assertEqual(data['academic_period']['code'], '2026-20')

    def test_se_puede_desactivar_la_seccion_1(self):
        self.assertEqual(self.deactivate(self.first).status_code, 200)

        self.first.refresh_from_db()
        self.assertFalse(self.first.is_active)

    def test_no_cambia_las_otras_secciones_ni_el_curso(self):
        self.deactivate(self.second)

        for section in (self.first, self.third):
            section.refresh_from_db()
            self.assertEqual((section.is_active, section.capacity), (True, 40))
        self.course.refresh_from_db()
        self.assertTrue(self.course.is_active)

    def test_desactivar_dos_veces_no_cambia_nada(self):
        self.deactivate(self.second)

        self.assertEqual(self.deactivate(self.second).status_code, 200)
        self.second.refresh_from_db()
        self.assertFalse(self.second.is_active)

    def test_la_lista_y_el_detalle_del_curso_la_muestran_desactivada(self):
        self.deactivate(self.second)

        listed = {s['id']: s['is_active'] for s in self.client.get(SECTIONS_URL).json()}
        detail = {s['number']: s['is_active'] for s in self.client.get(course_url(self.course)).json()['sections']}

        self.assertEqual(listed, {self.first.pk: True, self.second.pk: False, self.third.pk: True})
        self.assertEqual(detail, {1: True, 2: False, 3: True})

    def test_se_puede_desactivar_aunque_la_carrera_este_desactivada(self):
        self.program.is_active = False
        self.program.save()

        self.assertEqual(self.deactivate(self.second).status_code, 200)

    def test_una_seccion_desactivada_no_admite_nuevas_operaciones(self):
        professor = create_professor(self.prueba, 'profe', '11111111-1')
        student = add_user(self.prueba, 'ana', Role.STUDENT)
        self.second.professor = professor
        self.second.save()
        self.deactivate(self.second)

        requests = {
            'asignar profesor': lambda: self.client.put(
                f'{section_url(self.second)}professor/', {'professor': professor.pk}, format='json'
            ),
            'traspasar': lambda: self.client.post(
                f'{section_url(self.second)}transfer/', {'professor': professor.pk}, format='json'
            ),
            'inscribir': lambda: self.client.post(
                f'{section_url(self.second)}students/', {'student': student.pk}, format='json'
            ),
            'editar cupos': lambda: self.client.patch(section_url(self.second), {'capacity': 55}, format='json'),
        }
        for name, request in requests.items():
            with self.subTest(operation=name):
                response = request()

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': 'La sección está desactivada.'})
        self.assertFalse(self.second.enrollments.exists())
        self.second.refresh_from_db()
        self.assertEqual(self.second.capacity, 40)


class ActivateSectionTests(SectionAvailabilityTestCase):
    """Reactivar una sección (E2-14): solo si están activas su universidad, facultad y carrera."""

    def setUp(self):
        super().setUp()
        self.set_inactive(self.second)

    def test_reactiva_la_seccion(self):
        response = self.activate(self.second)

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.second.refresh_from_db()
        self.assertTrue(self.second.is_active)

    def test_no_cambia_las_otras_secciones(self):
        self.set_inactive(self.third)

        self.activate(self.second)

        self.first.refresh_from_db()
        self.third.refresh_from_db()
        self.assertTrue(self.first.is_active)
        self.assertFalse(self.third.is_active)

    def test_vuelve_a_admitir_operaciones(self):
        self.activate(self.second)

        response = self.client.patch(section_url(self.second), {'capacity': 55}, format='json')

        self.assertEqual(response.status_code, 200)

    def test_rechaza_reactivar_si_la_carrera_o_la_facultad_estan_desactivadas(self):
        cases = [
            (self.program, 'La carrera está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
        ]
        for model, message in cases:
            with self.subTest(message=message):
                model.is_active = False
                model.save()

                response = self.activate(self.second)

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': message})
                model.is_active = True
                model.save()
        self.second.refresh_from_db()
        self.assertFalse(self.second.is_active)

    def test_rechaza_reactivar_si_la_universidad_esta_desactivada(self):
        # Con la universidad desactivada el Admin de Carrera ya no tiene sesión.
        self.client.force_login(self.superadmin)
        self.prueba.is_active = False
        self.prueba.save()

        response = self.activate(self.second)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})

    def test_permite_reactivar_si_solo_el_curso_o_el_periodo_estan_desactivados(self):
        for model in (self.course, self.period):
            with self.subTest(model=type(model).__name__):
                model.is_active = False
                model.save()

                self.assertEqual(self.activate(self.second).status_code, 200)
                self.set_inactive(self.second)
                model.is_active = True
                model.save()


class DeleteSectionTests(SectionAvailabilityTestCase):
    """
    Eliminar una sección (E2-14): primero desactivada, solo la última del curso y sin
    inscripciones, ayudantes ni estructura.
    """

    def assertNotDeleted(self, response, message):
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': message})

    def test_rechaza_eliminar_una_seccion_activa(self):
        response = self.delete(self.third)

        self.assertNotDeleted(response, 'Primero hay que desactivar la sección.')
        self.assertTrue(Section.objects.filter(pk=self.third.pk).exists())

    def test_rechaza_eliminar_una_seccion_que_no_es_la_ultima(self):
        self.set_inactive(self.second)

        response = self.delete(self.second)

        self.assertNotDeleted(response, 'Solo se puede eliminar la última sección del curso (la 3).')
        self.assertTrue(Section.objects.filter(pk=self.second.pk).exists())

    def test_la_ultima_cuenta_aunque_este_desactivada(self):
        self.set_inactive(self.second, self.third)

        response = self.delete(self.second)

        self.assertNotDeleted(response, 'Solo se puede eliminar la última sección del curso (la 3).')

    def test_rechaza_eliminar_la_seccion_1_si_no_es_la_unica(self):
        self.set_inactive(self.first)

        response = self.delete(self.first)

        self.assertNotDeleted(response, 'Solo se puede eliminar la última sección del curso (la 3).')

    def test_elimina_la_ultima_seccion_desactivada(self):
        self.set_inactive(self.third)

        response = self.delete(self.third)

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Section.objects.filter(pk=self.third.pk).exists())

    def test_no_cambia_las_otras_secciones_del_curso(self):
        self.set_inactive(self.third)

        self.delete(self.third)

        sections = self.client.get(course_url(self.course)).json()['sections']
        self.assertEqual(
            [(s['number'], s['capacity'], s['is_active']) for s in sections], [(1, 40, True), (2, 40, True)]
        )

    def test_despues_se_puede_eliminar_la_nueva_ultima(self):
        self.set_inactive(self.third)
        self.delete(self.third)
        self.set_inactive(self.second)

        self.assertEqual(self.delete(self.second).status_code, 204)
        self.assertEqual(list(self.course.sections.values_list('number', flat=True)), [1])

    def test_elimina_la_seccion_1_cuando_es_la_unica(self):
        course = create_course(self.prueba, code='ICC9000', name='Creado por error', program=self.program)
        (only,) = create_sections(course, self.period, 1, 40)
        self.set_inactive(only)

        self.assertEqual(self.delete(only).status_code, 204)

        self.assertFalse(course.sections.exists())
        self.assertEqual(self.client.get(course_url(course)).json()['sections'], [])
        # Sin sección 1 ya no se le pueden agregar secciones.
        response = self.client.post(SECTIONS_URL, {'course': course.pk, 'capacity': 40}, format='json')
        self.assertEqual(response.status_code, 409)

    def test_sin_secciones_el_curso_se_puede_eliminar(self):
        # El camino para borrar un curso creado por error (E2-08): se desactiva y elimina
        # su única sección, y después se desactiva y elimina el curso.
        course = create_course(self.prueba, code='ICC9000', name='Creado por error', program=self.program)
        (only,) = create_sections(course, self.period, 1, 40)
        self.assertEqual(self.client.post(f'{course_url(course)}deactivate/').status_code, 200)
        self.assertEqual(self.client.delete(course_url(course)).status_code, 409)
        self.set_inactive(only)
        self.assertEqual(self.delete(only).status_code, 204)

        response = self.client.delete(course_url(course))

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Course.objects.filter(pk=course.pk).exists())

    def test_rechaza_eliminar_una_seccion_con_datos_asociados(self):
        self.set_inactive(self.third)
        assistant = add_user(self.prueba, 'ayudante', Role.TEACHING_ASSISTANT)
        cases = {
            'inscripción': lambda: Enrollment.objects.create(
                section=self.third, student=add_user(self.prueba, 'ana', Role.STUDENT)
            ),
            'inscripción desactivada': lambda: Enrollment.objects.create(
                section=self.third, student=add_user(self.prueba, 'beto', Role.STUDENT), is_active=False
            ),
            'ayudante': lambda: SectionSupportStaffMember.objects.create(
                section=self.third, user=assistant, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
            ),
            'estructura': lambda: SectionStructure.objects.create(section=self.third),
        }
        for name, create in cases.items():
            with self.subTest(data=name):
                related = create()

                response = self.delete(self.third)

                self.assertNotDeleted(response, 'La sección tiene datos asociados; no se puede eliminar.')
                self.assertTrue(Section.objects.filter(pk=self.third.pk).exists())
                related.delete()

    def test_un_profesor_asignado_no_impide_eliminar(self):
        professor = create_professor(self.prueba, 'profe', '11111111-1')
        self.third.professor = professor
        self.set_inactive(self.third)

        self.assertEqual(self.delete(self.third).status_code, 204)

        self.assertFalse(Section.objects.filter(pk=self.third.pk).exists())
        self.assertTrue(User.objects.filter(pk=professor.pk).exists())
