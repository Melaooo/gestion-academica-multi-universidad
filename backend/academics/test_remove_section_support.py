from accounts.models import Role, RoleAssignment, User

from .models import Section, SectionSupportStaffMember
from .test_section_support import ASSISTANT, GRADER, SupportTestCase
from .views import SUPPORT_MEMBER_NOT_FOUND


class RemoveSupportApiTests(SupportTestCase):
    """Quitar ayudante o corrector (E2-19)."""

    def setUp(self):
        super().setUp()
        self.member = SectionSupportStaffMember.objects.create(
            section=self.section, user=self.ayudante, role=ASSISTANT
        )

    def remove(self, member=None, section=None):
        member = member or self.member
        return self.client.delete(f'/api/academics/my-sections/{(section or self.section).pk}/support/{member.pk}/')

    def test_el_profesor_quita_a_un_ayudante_de_su_seccion(self):
        response = self.remove()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(SectionSupportStaffMember.objects.filter(pk=self.member.pk).exists())

    def test_la_lista_de_asignaciones_se_muestra_actualizada(self):
        other = SectionSupportStaffMember.objects.create(section=self.section, user=self.corrector, role=GRADER)

        self.remove()

        assignments = self.listing().json()['assignments']
        self.assertEqual([item['id'] for item in assignments], [other.pk])

    def test_el_usuario_quitado_vuelve_a_ser_candidato(self):
        self.remove()

        emails = [user['email'] for user in self.listing().json()['candidates'][ASSISTANT]]

        self.assertEqual(emails, ['ayudante@prueba.cl'])

    def test_no_elimina_la_cuenta_ni_sus_roles(self):
        self.remove()

        self.ayudante.refresh_from_db()
        self.assertTrue(User.objects.filter(pk=self.ayudante.pk, is_active=True).exists())
        self.assertTrue(RoleAssignment.objects.filter(user=self.ayudante, role=ASSISTANT).exists())

    def test_el_usuario_quitado_deja_de_ver_la_seccion(self):
        self.client.force_login(self.ayudante)
        self.assertEqual(len(self.client.get('/api/academics/my-support-sections/').json()), 1)

        self.client.force_login(self.profe)
        self.remove()

        self.client.force_login(self.ayudante)
        self.assertEqual(self.client.get('/api/academics/my-support-sections/').json(), [])

    def test_quitar_un_rol_no_quita_el_otro_rol_del_mismo_usuario(self):
        RoleAssignment.objects.create(user=self.ayudante, role=GRADER)
        grader = SectionSupportStaffMember.objects.create(section=self.section, user=self.ayudante, role=GRADER)

        self.remove(grader)

        remaining = self.section.support_staff.values_list('role', flat=True)
        self.assertEqual(list(remaining), [ASSISTANT])

    def test_no_toca_las_asignaciones_de_apoyo_de_otras_secciones(self):
        other_section = self.new_section(2, self.profe)
        kept = SectionSupportStaffMember.objects.create(section=other_section, user=self.ayudante, role=ASSISTANT)

        self.remove()

        self.assertTrue(SectionSupportStaffMember.objects.filter(pk=kept.pk).exists())

    def test_se_puede_quitar_aunque_la_universidad_ya_no_use_roles_de_apoyo(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        self.assertEqual(self.remove().status_code, 204)

    def test_se_puede_quitar_en_una_seccion_desactivada(self):
        self.section.is_active = False
        self.section.save()

        self.assertEqual(self.remove().status_code, 204)

    def test_quitar_dos_veces_responde_404(self):
        self.remove()

        response = self.remove()

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': SUPPORT_MEMBER_NOT_FOUND})

    def test_no_quita_una_asignacion_que_pertenece_a_otra_seccion(self):
        other_section = self.new_section(2, self.profe)

        response = self.remove(self.member, other_section)

        self.assertEqual(response.status_code, 404)
        self.assertTrue(SectionSupportStaffMember.objects.filter(pk=self.member.pk).exists())

    def test_no_quita_a_alguien_de_la_seccion_de_otro_profesor(self):
        other_professor = self.registered('otro', Role.PROFESSOR, rut='55555555-5')
        self.client.force_login(other_professor)

        response = self.remove()

        self.assertEqual(response.status_code, 404)
        self.assertTrue(SectionSupportStaffMember.objects.filter(pk=self.member.pk).exists())

    def test_una_asignacion_inexistente_responde_404(self):
        self.assertEqual(self.client.delete(f'/api/academics/my-sections/{self.section.pk}/support/9999/').status_code, 404)

    def test_ni_el_ayudante_ni_un_alumno_ni_sin_sesion_pueden_quitar(self):
        for user in (self.ayudante, self.registered('ana', Role.STUDENT, rut='44444444-4')):
            self.client.force_login(user)
            self.assertEqual(self.remove().status_code, 403)
        self.client.logout()
        self.assertIn(self.remove().status_code, (401, 403))
        self.assertTrue(SectionSupportStaffMember.objects.filter(pk=self.member.pk).exists())

    def test_se_puede_volver_a_asignar_a_quien_fue_quitado(self):
        self.remove()

        response = self.assign(self.ayudante, ASSISTANT)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(Section.objects.get(pk=self.section.pk).support_staff.count(), 1)
