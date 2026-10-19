from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University
from user_management.models import UserProfile
from user_management.services import SUPPORT_ROLES_DISABLED

from .models import Enrollment, Section, SectionSupportStaffMember
from .serializers import SUPPORT_ALREADY_ASSIGNED, SUPPORT_USER_NOT_ACTIVE
from .tests import PASSWORD, create_course, create_period, create_program
from .views import SECTION_INACTIVE

ASSISTANT = Role.TEACHING_ASSISTANT
GRADER = Role.GRADER


def support_url(section):
    return f'/api/academics/my-sections/{section.pk}/support/'


class SupportTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.course = create_course(self.prueba, program=self.program)
        self.period = create_period(self.prueba)
        self.profe = self.registered('profe', Role.PROFESSOR)
        self.section = self.new_section(1, self.profe)
        self.client.force_login(self.profe)
        self.ayudante = self.registered('ayudante', ASSISTANT, rut='11111111-1')
        self.corrector = self.registered('corrector', GRADER, rut='22222222-2')

    def registered(self, name, role, rut='99999999-9', university=None, **fields):
        # Un usuario como el que deja E1-25 (registrar usuario): con perfil y su rol.
        university = university or self.prueba
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university, **fields)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def new_section(self, number, professor=None, **fields):
        return Section.objects.create(
            course=self.course, academic_period=self.period, number=number, capacity=40, professor=professor, **fields
        )

    def assign(self, user, role, section=None):
        return self.client.post(support_url(section or self.section), {'user': user.pk, 'role': role}, format='json')

    def listing(self, section=None):
        return self.client.get(support_url(section or self.section))


class SectionSupportStaffMemberModelTests(SupportTestCase):
    def test_un_usuario_no_repite_el_mismo_rol_en_la_seccion(self):
        SectionSupportStaffMember.objects.create(section=self.section, user=self.ayudante, role=ASSISTANT)

        with self.assertRaises(IntegrityError), transaction.atomic():
            SectionSupportStaffMember.objects.create(section=self.section, user=self.ayudante, role=ASSISTANT)

    def test_puede_tener_dos_roles_de_apoyo_en_la_misma_seccion(self):
        RoleAssignment.objects.create(user=self.ayudante, role=GRADER)
        SectionSupportStaffMember.objects.create(section=self.section, user=self.ayudante, role=ASSISTANT)

        SectionSupportStaffMember.objects.create(section=self.section, user=self.ayudante, role=GRADER)

        self.assertEqual(self.section.support_staff.count(), 2)

    def test_el_usuario_debe_ser_de_la_misma_universidad_que_la_seccion(self):
        foreign = self.registered('externo', ASSISTANT, rut='33333333-3', university=self.otra)
        member = SectionSupportStaffMember(section=self.section, user=foreign, role=ASSISTANT)

        with self.assertRaises(ValidationError) as error:
            member.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['user'])

    def test_no_se_puede_borrar_una_seccion_ni_un_usuario_con_asignaciones_de_apoyo(self):
        SectionSupportStaffMember.objects.create(section=self.section, user=self.ayudante, role=ASSISTANT)

        with self.assertRaises(ProtectedError):
            self.ayudante.delete()
        with self.assertRaises(ProtectedError):
            self.section.delete()


class AssignSupportApiTests(SupportTestCase):
    """Asignar ayudante o corrector (E2-18)."""

    def test_asigna_un_ayudante_a_la_seccion(self):
        response = self.assign(self.ayudante, ASSISTANT)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.json()['user'], {'id': self.ayudante.pk, 'email': 'ayudante@prueba.cl', 'full_name': 'Ayudante'}
        )
        self.assertEqual(response.json()['role'], ASSISTANT)
        member = SectionSupportStaffMember.objects.get()
        self.assertEqual((member.section, member.user, member.role), (self.section, self.ayudante, ASSISTANT))

    def test_asigna_un_corrector_a_la_seccion(self):
        response = self.assign(self.corrector, GRADER)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(SectionSupportStaffMember.objects.get().role, GRADER)

    def test_queda_vinculado_con_el_rol_que_se_le_asigno(self):
        self.assign(self.ayudante, ASSISTANT)
        self.assign(self.corrector, GRADER)

        roles = {item['user']['email']: item['role'] for item in self.listing().json()['assignments']}

        self.assertEqual(roles, {'ayudante@prueba.cl': ASSISTANT, 'corrector@prueba.cl': GRADER})

    def test_un_usuario_con_ambos_roles_puede_ser_ayudante_y_corrector_de_la_seccion(self):
        RoleAssignment.objects.create(user=self.ayudante, role=GRADER)

        self.assertEqual(self.assign(self.ayudante, ASSISTANT).status_code, 201)
        self.assertEqual(self.assign(self.ayudante, GRADER).status_code, 201)

    def test_no_asigna_dos_veces_el_mismo_rol(self):
        self.assign(self.ayudante, ASSISTANT)

        response = self.assign(self.ayudante, ASSISTANT)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'user': [SUPPORT_ALREADY_ASSIGNED]})
        self.assertEqual(SectionSupportStaffMember.objects.count(), 1)

    def test_no_asigna_con_un_rol_que_el_usuario_no_tiene(self):
        response = self.assign(self.ayudante, GRADER)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'user': [SUPPORT_USER_NOT_ACTIVE[GRADER]]})
        self.assertFalse(SectionSupportStaffMember.objects.exists())

    def test_no_asigna_a_un_alumno_ni_a_un_profesor_como_apoyo(self):
        student = self.registered('ana', Role.STUDENT, rut='44444444-4')

        self.assertEqual(self.assign(student, ASSISTANT).status_code, 400)
        self.assertEqual(self.assign(self.profe, GRADER).status_code, 400)
        self.assertFalse(SectionSupportStaffMember.objects.exists())

    def test_no_asigna_a_un_usuario_desactivado(self):
        self.ayudante.is_active = False
        self.ayudante.save()

        response = self.assign(self.ayudante, ASSISTANT)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'user': [SUPPORT_USER_NOT_ACTIVE[ASSISTANT]]})

    def test_no_asigna_a_un_usuario_de_otra_universidad(self):
        foreign = self.registered('externo', ASSISTANT, rut='33333333-3', university=self.otra)

        response = self.assign(foreign, ASSISTANT)

        self.assertEqual(response.status_code, 400)
        self.assertFalse(SectionSupportStaffMember.objects.exists())

    def test_rechaza_un_rol_que_no_es_de_apoyo(self):
        response = self.assign(self.ayudante, Role.PROFESSOR)

        self.assertEqual(response.status_code, 400)
        self.assertIn('role', response.json())

    def test_exige_el_usuario_y_el_rol(self):
        response = self.client.post(support_url(self.section), {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'user', 'role'})

    def test_no_asigna_si_la_universidad_no_usa_roles_de_apoyo(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        response = self.assign(self.ayudante, ASSISTANT)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SUPPORT_ROLES_DISABLED})
        self.assertFalse(SectionSupportStaffMember.objects.exists())

    def test_no_asigna_en_una_seccion_desactivada(self):
        self.section.is_active = False
        self.section.save()

        response = self.assign(self.ayudante, ASSISTANT)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})

    def test_no_asigna_en_una_seccion_de_otro_profesor(self):
        other = self.new_section(2, self.registered('otro', Role.PROFESSOR, rut='55555555-5'))

        response = self.assign(self.ayudante, ASSISTANT, other)

        self.assertEqual(response.status_code, 404)
        self.assertFalse(SectionSupportStaffMember.objects.exists())

    def test_no_asigna_en_una_seccion_sin_profesor(self):
        self.assertEqual(self.assign(self.ayudante, ASSISTANT, self.new_section(2)).status_code, 404)

    def test_un_alumno_un_ayudante_y_sin_sesion_no_pueden_asignar(self):
        for user in (self.registered('ana', Role.STUDENT, rut='44444444-4'), self.ayudante):
            self.client.force_login(user)
            self.assertEqual(self.assign(self.corrector, GRADER).status_code, 403)
        self.client.logout()
        self.assertIn(self.assign(self.corrector, GRADER).status_code, (401, 403))
        self.assertFalse(SectionSupportStaffMember.objects.exists())


class ListSupportApiTests(SupportTestCase):
    """La consulta de apoyo de la sección: asignados y usuarios que se pueden asignar."""

    def test_lista_vacia_con_los_candidatos_por_rol(self):
        data = self.listing().json()

        self.assertTrue(data['enabled'])
        self.assertEqual(data['assignments'], [])
        self.assertEqual([user['email'] for user in data['candidates'][ASSISTANT]], ['ayudante@prueba.cl'])
        self.assertEqual([user['email'] for user in data['candidates'][GRADER]], ['corrector@prueba.cl'])

    def test_un_asignado_deja_de_ofrecerse_como_candidato_de_ese_rol(self):
        self.assign(self.ayudante, ASSISTANT)

        data = self.listing().json()

        self.assertEqual(data['candidates'][ASSISTANT], [])
        self.assertEqual(len(data['candidates'][GRADER]), 1)

    def test_los_candidatos_son_solo_usuarios_activos_de_la_universidad(self):
        self.registered('inactivo', ASSISTANT, rut='66666666-6', is_active=False)
        self.registered('externo', ASSISTANT, rut='33333333-3', university=self.otra)

        emails = [user['email'] for user in self.listing().json()['candidates'][ASSISTANT]]

        self.assertEqual(emails, ['ayudante@prueba.cl'])

    def test_sin_roles_de_apoyo_no_ofrece_candidatos(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        data = self.listing().json()

        self.assertFalse(data['enabled'])
        self.assertEqual(data['candidates'], {ASSISTANT: [], GRADER: []})

    def test_los_asignados_se_conservan_aunque_la_universidad_deje_de_usar_roles_de_apoyo(self):
        self.assign(self.ayudante, ASSISTANT)
        self.prueba.uses_support_roles = False
        self.prueba.save()

        self.assertEqual(len(self.listing().json()['assignments']), 1)

    def test_no_muestra_el_apoyo_de_otra_seccion(self):
        other = self.new_section(2, self.profe)
        self.assign(self.ayudante, ASSISTANT, other)

        self.assertEqual(self.listing().json()['assignments'], [])

    def test_no_consulta_una_seccion_de_otro_profesor(self):
        other = self.new_section(2, self.registered('otro', Role.PROFESSOR, rut='55555555-5'))

        self.assertEqual(self.listing(other).status_code, 404)


class MySupportSectionsApiTests(SupportTestCase):
    """El ayudante o corrector asignado accede a su sección dentro de su rol (E2-18)."""

    def mine(self, user):
        self.client.force_login(user)
        return self.client.get('/api/academics/my-support-sections/')

    def test_el_ayudante_ve_la_seccion_donde_fue_asignado_con_su_rol_y_profesor(self):
        self.assign(self.ayudante, ASSISTANT)
        Enrollment.objects.create(section=self.section, student=self.registered('ana', Role.STUDENT, rut='44444444-4'))

        response = self.mine(self.ayudante)

        self.assertEqual(response.status_code, 200)
        [item] = response.json()
        self.assertEqual(item['id'], self.section.pk)
        self.assertEqual(item['roles'], [ASSISTANT])
        self.assertEqual(item['professor']['email'], 'profe@prueba.cl')
        self.assertEqual(item['course']['code'], 'ICC4204')
        self.assertEqual(item['student_count'], 1)

    def test_el_corrector_ve_sus_secciones(self):
        self.assign(self.corrector, GRADER)

        self.assertEqual([item['roles'] for item in self.mine(self.corrector).json()], [[GRADER]])

    def test_no_ve_secciones_donde_no_fue_asignado(self):
        self.new_section(2, self.profe)

        self.assertEqual(self.mine(self.ayudante).json(), [])

    def test_con_dos_roles_en_la_misma_seccion_la_ve_una_sola_vez(self):
        RoleAssignment.objects.create(user=self.ayudante, role=GRADER)
        self.assign(self.ayudante, ASSISTANT)
        self.assign(self.ayudante, GRADER)

        [item] = self.mine(self.ayudante).json()

        self.assertEqual(item['roles'], [GRADER, ASSISTANT])

    def test_si_pierde_el_rol_deja_de_ver_la_seccion(self):
        self.assign(self.ayudante, ASSISTANT)
        RoleAssignment.objects.filter(user=self.ayudante, role=ASSISTANT).delete()
        RoleAssignment.objects.create(user=self.ayudante, role=GRADER)

        self.assertEqual(self.mine(self.ayudante).json(), [])

    def test_un_profesor_o_un_alumno_no_pueden_usar_la_vista(self):
        self.assertEqual(self.mine(self.profe).status_code, 403)
        self.assertEqual(self.mine(self.registered('ana', Role.STUDENT, rut='44444444-4')).status_code, 403)
