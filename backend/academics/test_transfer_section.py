from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University
from syllabus.models import ProposalStatus, SectionStructure
from user_management.models import UserProfile

from .models import Enrollment, Section, TeachingStaffMember
from .serializers import NOT_AN_ACTIVE_PROFESSOR, PROFESSOR_NOT_IN_STAFF
from .tests import PASSWORD, create_course, create_period, create_program
from .views import SAME_PROFESSOR, SECTION_INACTIVE, SECTION_NOT_FOUND, SECTION_WITHOUT_PROFESSOR


def transfer_url(section):
    return f'/api/academics/sections/{section.pk}/transfer/'


class TransferSectionApiTests(TestCase):
    """
    Traspasar una sección a otro profesor (E2-22): el Admin de Carrera cambia al responsable
    de una sección de su carrera por otro de la planta docente, sin perder lo registrado.
    """

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.other_program = create_program(self.prueba, name='Ingeniería Comercial')
        self.period = create_period(self.prueba)
        self.jefe = User.objects.create_user('jefe@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=self.jefe, role=Role.PROGRAM_ADMIN, program=self.program)
        self.client.force_login(self.jefe)
        self.ana = self.in_staff('ana', rut='11111111-1')
        self.beto = self.in_staff('beto', rut='22222222-2')
        self.section = self.new_section(1, self.ana)

    def registered(self, name, role=Role.PROFESSOR, rut='99999999-9', **fields):
        # Un usuario como el que deja E1-25 (registrar usuario): con perfil y su rol.
        user = User.objects.create_user(f'{name}@prueba.cl', PASSWORD, university=self.prueba, **fields)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def in_staff(self, name, program=None, **fields):
        professor = self.registered(name, **fields)
        TeachingStaffMember.objects.create(program=program or self.program, professor=professor)
        return professor

    def new_section(self, number, professor=None, program=None, **fields):
        course = create_course(self.prueba, code=f'ICC{4200 + number}', program=program or self.program)
        return Section.objects.create(
            course=course, academic_period=self.period, number=number, capacity=45, professor=professor, **fields
        )

    def transfer(self, professor, section=None):
        return self.client.post(transfer_url(section or self.section), {'professor': professor.pk}, format='json')

    def test_traspasa_la_seccion_a_otro_profesor_de_la_planta(self):
        response = self.transfer(self.beto)

        self.assertEqual(response.status_code, 200)
        self.section.refresh_from_db()
        self.assertEqual(self.section.professor, self.beto)
        self.assertEqual(response.json()['professor']['email'], 'beto@prueba.cl')
        self.assertEqual(response.json()['previous_professor']['email'], 'ana@prueba.cl')

    def test_el_nuevo_profesor_ve_la_seccion_y_el_anterior_deja_de_verla(self):
        self.transfer(self.beto)

        self.client.force_login(self.beto)
        self.assertEqual([item['id'] for item in self.client.get('/api/syllabus/my-sections/').json()], [self.section.pk])
        self.client.force_login(self.ana)
        self.assertEqual(self.client.get('/api/syllabus/my-sections/').json(), [])

    def test_el_nuevo_profesor_conserva_la_estructura_vigente_y_el_anterior_pierde_el_acceso(self):
        structure = SectionStructure.objects.create(section=self.section, status=ProposalStatus.APPROVED)
        url = f'/api/syllabus/sections/{self.section.pk}/current-structure/'
        self.client.force_login(self.ana)
        self.assertEqual(self.client.get(url).status_code, 200)

        self.client.force_login(self.jefe)
        self.transfer(self.beto)

        self.client.force_login(self.beto)
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], structure.pk)
        self.client.force_login(self.ana)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_el_anterior_profesor_no_puede_modificar_la_estructura_de_la_seccion(self):
        structure = SectionStructure.objects.create(section=self.section, status=ProposalStatus.DRAFT)
        url = f'/api/syllabus/structures/{structure.pk}/'
        self.transfer(self.beto)

        self.client.force_login(self.ana)
        response = self.client.put(url, {'units': [], 'schedule': []}, format='json')

        self.assertEqual(response.status_code, 404)
        self.client.force_login(self.beto)
        self.assertEqual(self.client.get(url).status_code, 200)

    def test_no_borra_ni_modifica_la_informacion_de_la_seccion(self):
        alumno = self.registered('alumno', Role.STUDENT, rut='33333333-3')
        enrollment = Enrollment.objects.create(section=self.section, student=alumno)
        structure = SectionStructure.objects.create(section=self.section, status=ProposalStatus.APPROVED)

        self.transfer(self.beto)

        self.section.refresh_from_db()
        self.assertEqual((self.section.number, self.section.capacity, self.section.is_active), (1, 45, True))
        self.assertEqual((self.section.course_id, self.section.academic_period_id), (self.section.course.pk, self.period.pk))
        self.assertTrue(Enrollment.objects.filter(pk=enrollment.pk, is_active=True).exists())
        self.assertTrue(SectionStructure.objects.filter(pk=structure.pk, status=ProposalStatus.APPROVED).exists())

    def test_traspasa_aunque_el_profesor_anterior_ya_no_este_en_la_planta(self):
        TeachingStaffMember.objects.filter(professor=self.ana).delete()

        self.assertEqual(self.transfer(self.beto).status_code, 200)

    def test_el_detalle_del_curso_muestra_el_profesor_de_cada_seccion(self):
        self.transfer(self.beto)

        sections = self.client.get(f'/api/academics/courses/{self.section.course_id}/').json()['sections']

        self.assertEqual(sections[0]['professor']['email'], 'beto@prueba.cl')

    def test_no_traspasa_a_un_profesor_fuera_de_la_planta_de_la_carrera(self):
        carla = self.in_staff('carla', program=self.other_program, rut='55555555-5')

        response = self.transfer(carla)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'professor': [PROFESSOR_NOT_IN_STAFF]})
        self.section.refresh_from_db()
        self.assertEqual(self.section.professor, self.ana)

    def test_no_traspasa_a_un_profesor_desactivado(self):
        self.beto.is_active = False
        self.beto.save()

        response = self.transfer(self.beto)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'professor': [NOT_AN_ACTIVE_PROFESSOR]})

    def test_no_traspasa_a_alguien_que_no_es_profesor(self):
        alumno = self.registered('alumno', Role.STUDENT, rut='33333333-3')
        TeachingStaffMember.objects.create(program=self.program, professor=alumno)

        self.assertEqual(self.transfer(alumno).status_code, 400)
        self.section.refresh_from_db()
        self.assertEqual(self.section.professor, self.ana)

    def test_no_traspasa_al_mismo_profesor(self):
        response = self.transfer(self.ana)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'professor': [SAME_PROFESSOR]})

    def test_una_seccion_sin_profesor_se_asigna_no_se_traspasa(self):
        section = self.new_section(2)

        response = self.transfer(self.beto, section)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_WITHOUT_PROFESSOR})
        section.refresh_from_db()
        self.assertIsNone(section.professor)

    def test_no_traspasa_una_seccion_desactivada(self):
        self.section.is_active = False
        self.section.save()

        response = self.transfer(self.beto)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})

    def test_no_traspasa_una_seccion_de_otra_carrera(self):
        other = self.new_section(2, self.ana, program=self.other_program)

        response = self.transfer(self.beto, other)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': SECTION_NOT_FOUND})
        other.refresh_from_db()
        self.assertEqual(other.professor, self.ana)

    def test_exige_el_profesor(self):
        response = self.client.post(transfer_url(self.section), {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertIn('professor', response.json())

    def test_solo_el_admin_de_carrera_puede_traspasar(self):
        for user in (self.ana, self.registered('alumno', Role.STUDENT, rut='33333333-3')):
            self.client.force_login(user)
            self.assertEqual(self.transfer(self.beto).status_code, 403)
        self.client.logout()
        self.assertIn(self.transfer(self.beto).status_code, (401, 403))
        self.section.refresh_from_db()
        self.assertEqual(self.section.professor, self.ana)
