from decimal import Decimal

from django.core.exceptions import ValidationError
from django.test import TestCase

from academics.models import Enrollment, SectionSupportStaffMember
from academics.tests import create_course, create_period, create_program
from accounts.models import Role, RoleAssignment
from institutions.models import University
from organization.models import Faculty

from .models import Evaluation, Grade, GradeChange
from .services import REASON_REQUIRED
from .testing import GradesApiMixin

BASE = '/api/grades'


class GradeChangeScenario(GradesApiMixin):
    """Una sección con dos alumnas y una evaluación. Ana ya tiene un 5,0 oficial."""

    def setUp(self):
        super().setUp()
        self.ana = Enrollment.objects.create(section=self.section, student=self.registered('ana'))
        self.bea = Enrollment.objects.create(section=self.section, student=self.registered('bea'))
        self.control = Evaluation.objects.create(section=self.section, name='Control 1', weight=100)
        self.grade = Grade.objects.create(
            evaluation=self.control, enrollment=self.ana, value='5.0', status=Grade.Status.OFFICIAL, entered_by=self.profe
        )
        self.grades_url = f'{BASE}/my-sections/{self.section.pk}/evaluations/{self.control.pk}/grades/'

    def put(self, *entries, reason=None):
        """
        Guarda las notas `(inscripción, nota)` o `(inscripción, nota, motivo)`. `reason` es el motivo de
        las que no traen uno propio.
        """
        grades = []
        for enrollment, value, *own in entries:
            item = {'enrollment': enrollment.pk, 'value': value}
            item_reason = own[0] if own else reason
            if item_reason is not None:
                item['reason'] = item_reason
            grades.append(item)
        return self.client.put(self.grades_url, {'grades': grades}, format='json')


class ModifyGradeTests(GradeChangeScenario, TestCase):
    """El profesor modifica una nota oficial indicando el motivo (E7-01)."""

    def test_cambiar_una_nota_oficial_registra_el_cambio(self):
        response = self.put((self.ana, '6.0'), reason='Error al transcribir la nota.')

        self.assertEqual(response.status_code, 200)
        self.grade.refresh_from_db()
        self.assertEqual(self.grade.value, Decimal('6.0'))
        change = GradeChange.objects.get()
        self.assertEqual(change.grade, self.grade)
        self.assertEqual(change.previous_value, Decimal('5.0'))
        self.assertEqual(change.new_value, Decimal('6.0'))
        self.assertEqual(change.changed_by, self.profe)
        self.assertEqual(change.reason, 'Error al transcribir la nota.')
        self.assertIsNotNone(change.changed_at)

    def test_sin_motivo_no_guarda_nada(self):
        for reason in (None, '', '   '):
            response = self.put((self.bea, '4.0'), (self.ana, '6.0'), reason=reason)

            self.assertEqual(response.status_code, 400)
            # El error va en la posición de la nota oficial que cambia, como los demás errores de la hoja.
            self.assertEqual(response.data['grades'], {'1': {'reason': [REASON_REQUIRED]}})
        self.grade.refresh_from_db()
        self.assertEqual(self.grade.value, Decimal('5.0'))
        self.assertFalse(GradeChange.objects.exists())
        self.assertFalse(Grade.objects.filter(enrollment=self.bea).exists())

    def test_si_una_nota_cambiada_no_trae_motivo_no_se_guarda_ninguna(self):
        Grade.objects.create(
            evaluation=self.control, enrollment=self.bea, value='3.0', status=Grade.Status.OFFICIAL, entered_by=self.profe
        )

        response = self.put((self.ana, '6.0', 'Error al transcribir.'), (self.bea, '3.5', ''))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['grades'], {'1': {'reason': [REASON_REQUIRED]}})
        self.grade.refresh_from_db()
        self.assertEqual(self.grade.value, Decimal('5.0'))
        self.assertFalse(GradeChange.objects.exists())

    def test_cada_nota_cambiada_queda_con_su_propio_motivo(self):
        Grade.objects.create(
            evaluation=self.control, enrollment=self.bea, value='3.0', status=Grade.Status.OFFICIAL, entered_by=self.profe
        )

        self.put((self.ana, '6.0', 'Error al transcribir.'), (self.bea, '3.5', 'Recorrección de la pregunta 2.'))

        self.assertEqual(
            list(GradeChange.objects.values_list('grade__enrollment', 'new_value', 'reason')),
            [
                (self.ana.pk, Decimal('6.0'), 'Error al transcribir.'),
                (self.bea.pk, Decimal('3.5'), 'Recorrección de la pregunta 2.'),
            ],
        )

    def test_el_motivo_de_una_nota_que_no_cambia_no_se_guarda(self):
        response = self.put((self.ana, '5.0', 'Sin cambios.'), (self.bea, '4.0', 'Nota nueva.'))

        self.assertEqual(response.status_code, 200)
        self.assertFalse(GradeChange.objects.exists())

    def test_ingresar_una_nota_nueva_no_pide_motivo_ni_deja_registro(self):
        response = self.put((self.bea, '4.0'))

        self.assertEqual(response.status_code, 200)
        self.assertFalse(GradeChange.objects.exists())

    def test_guardar_el_mismo_valor_no_cuenta_como_cambio(self):
        response = self.put((self.ana, '5.0'))

        self.assertEqual(response.status_code, 200)
        self.assertFalse(GradeChange.objects.exists())

    def test_reemplazar_una_nota_pendiente_o_rechazada_no_deja_registro(self):
        helper = self.registered('ayudante', Role.TEACHING_ASSISTANT)
        SectionSupportStaffMember.objects.create(
            section=self.section, user=helper, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
        )
        for status in (Grade.Status.PENDING, Grade.Status.REJECTED):
            Grade.objects.filter(pk=self.grade.pk).update(status=status, entered_by=helper)

            self.assertEqual(self.put((self.ana, '6.5')).status_code, 200)
        self.assertFalse(GradeChange.objects.exists())

    def test_con_el_acta_cerrada_no_se_modifica(self):
        self.close_record()

        response = self.put((self.ana, '6.0'), reason='Fuera de plazo.')

        self.assertEqual(response.status_code, 409)
        self.assertFalse(GradeChange.objects.exists())

    def test_el_motivo_tiene_un_largo_maximo(self):
        response = self.put((self.ana, '6.0'), reason='x' * 501)

        self.assertEqual(response.status_code, 400)
        self.assertIn('reason', response.json()['grades']['0'])


class ImmutableGradeChangeTests(GradeChangeScenario, TestCase):
    """El registro de una modificación no se puede editar ni eliminar (E7-01)."""

    def setUp(self):
        super().setUp()
        self.put((self.ana, '6.0'), reason='Error al transcribir.')
        self.change = GradeChange.objects.get()

    def test_no_se_puede_editar(self):
        self.change.new_value = Decimal('7.0')

        with self.assertRaises(ValidationError):
            self.change.save()
        self.change.refresh_from_db()
        self.assertEqual(self.change.new_value, Decimal('6.0'))

    def test_no_se_puede_eliminar(self):
        with self.assertRaises(ValidationError):
            self.change.delete()
        self.assertTrue(GradeChange.objects.exists())

    def test_la_nota_con_registro_no_se_puede_borrar(self):
        from django.db.models import ProtectedError

        with self.assertRaises(ProtectedError):
            self.grade.delete()

    def test_el_admin_de_django_es_de_solo_lectura(self):
        from django.contrib.admin.sites import site

        model_admin = site._registry[GradeChange]
        self.assertFalse(model_admin.has_add_permission(None))
        self.assertFalse(model_admin.has_change_permission(None, self.change))
        self.assertFalse(model_admin.has_delete_permission(None, self.change))


class GradeHistoryTests(GradeChangeScenario, TestCase):
    """El Admin de Facultad consulta el historial de cambios de las notas de su facultad (E7-02)."""

    def setUp(self):
        super().setUp()
        self.put((self.ana, '6.0'), reason='Primero.')
        self.put((self.ana, '6.5'), reason='Segundo.')
        self.dean = self.registered('decano')
        RoleAssignment.objects.create(user=self.dean, role=Role.FACULTY_ADMIN, faculty=self.program.faculty)
        self.client.force_login(self.dean)
        self.url = f'{BASE}/records/{self.section.pk}/changes/'

    def test_muestra_cada_cambio_en_orden_cronologico(self):
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['section']['id'], self.section.pk)
        self.assertEqual(response.data['section']['changes_count'], 2)
        first, second = response.data['changes']
        self.assertEqual((first['previous_value'], first['new_value'], first['reason']), ('5.0', '6.0', 'Primero.'))
        self.assertEqual((second['previous_value'], second['new_value'], second['reason']), ('6.0', '6.5', 'Segundo.'))
        self.assertEqual(first['evaluation']['name'], 'Control 1')
        self.assertEqual(first['student']['full_name'], 'Ana')
        self.assertEqual(first['changed_by']['full_name'], 'Profe')
        self.assertIsNotNone(first['changed_at'])
        self.assertIs(first['enrolled'], True)

    def test_un_alumno_retirado_sigue_en_el_historial_marcado(self):
        self.ana.is_active = False
        self.ana.save()

        response = self.client.get(self.url)

        self.assertEqual(len(response.data['changes']), 2)
        self.assertEqual([change['enrolled'] for change in response.data['changes']], [False, False])
        self.assertEqual(self.client.get(f'{BASE}/records/').data[0]['changes_count'], 2)

    def test_la_lista_de_actas_cuenta_los_cambios(self):
        response = self.client.get(f'{BASE}/records/')

        self.assertEqual(response.data[0]['changes_count'], 2)

    def test_una_seccion_de_otra_facultad_responde_404(self):
        other_program = create_program(self.prueba, name='Derecho', faculty_name='Facultad de Derecho')
        self.course = create_course(self.prueba, program=other_program, code='DER100')
        other = self.new_section(1)

        self.assertEqual(self.client.get(f'{BASE}/records/{other.pk}/changes/').status_code, 404)
        self.assertEqual(self.client.get(f'{BASE}/records/999999/changes/').status_code, 404)

    def test_un_admin_de_facultad_de_otra_universidad_recibe_404(self):
        otra = University.objects.create(name='Otra', domain='otra.cl')
        faculty = Faculty.objects.create(university=otra, name='Facultad de Ingeniería')
        dean = self.registered('decana', university=otra)
        RoleAssignment.objects.create(user=dean, role=Role.FACULTY_ADMIN, faculty=faculty)
        self.client.force_login(dean)

        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_otros_roles_no_pueden_consultar(self):
        for role in (Role.PROFESSOR, Role.STUDENT, Role.UNIVERSITY_ADMIN):
            self.client.force_login(self.registered(f'rol{role}', role))
            self.assertEqual(self.client.get(self.url).status_code, 403, role)
