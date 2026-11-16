from django.test import TestCase

from academics.models import Enrollment, Section, SectionSupportStaffMember
from academics.views import SECTION_INACTIVE
from accounts.models import Role
from user_management.services import SUPPORT_ROLES_DISABLED

from .models import Evaluation, Grade
from .serializers import GRADE_OUT_OF_SCALE
from .views import EVALUATION_HAS_GRADES, GRADE_NOT_PENDING
from .testing import GradesApiMixin


def grades_url(section, evaluation):
    return f'/api/grades/my-sections/{section.pk}/evaluations/{evaluation.pk}/grades/'


def pending_url(section):
    return f'/api/grades/my-sections/{section.pk}/pending-grades/'


def review_url(section, grade, action):
    return f'/api/grades/my-sections/{section.pk}/pending-grades/{grade.pk}/{action}/'


def support_url(section):
    return f'/api/grades/my-support-sections/{section.pk}/grades/'


def support_grades_url(section, evaluation):
    return f'/api/grades/my-support-sections/{section.pk}/evaluations/{evaluation.pk}/grades/'


class GradesScenario(GradesApiMixin):
    """Una sección con dos alumnos inscritos, una evaluación y un ayudante y un corrector asignados."""

    def setUp(self):
        super().setUp()
        self.ana = self.registered('ana', Role.STUDENT)
        self.beto = self.registered('beto', Role.STUDENT)
        self.ana_enrollment = Enrollment.objects.create(section=self.section, student=self.ana)
        self.beto_enrollment = Enrollment.objects.create(section=self.section, student=self.beto)
        self.control = Evaluation.objects.create(section=self.section, name='Control 1')
        self.examen = Evaluation.objects.create(section=self.section, name='Examen')
        self.ayudante = self.registered('ayudante', Role.TEACHING_ASSISTANT)
        self.corrector = self.registered('corrector', Role.GRADER)
        self.assign(self.ayudante, SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT)
        self.assign(self.corrector, SectionSupportStaffMember.SupportRole.GRADER)

    def assign(self, user, role, section=None):
        return SectionSupportStaffMember.objects.create(section=section or self.section, user=user, role=role)

    def grade(self, enrollment, value, status=Grade.Status.OFFICIAL, evaluation=None, by=None):
        return Grade.objects.create(
            evaluation=evaluation or self.control,
            enrollment=enrollment,
            value=value,
            status=status,
            entered_by=by or self.profe,
        )

    def entries(self, **values):
        """`entries(ana=5.5, beto=6.0)` -> cuerpo con la inscripción de cada alumno y su nota."""
        enrollments = {'ana': self.ana_enrollment, 'beto': self.beto_enrollment}
        return {'grades': [{'enrollment': enrollments[name].pk, 'value': value} for name, value in values.items()]}

    def stored(self, evaluation=None):
        grades = Grade.objects.filter(evaluation=evaluation or self.control).order_by('enrollment__student__email')
        return [(g.enrollment.student.email, str(g.value), g.status) for g in grades]


class ProfessorGradesApiTests(GradesScenario, TestCase):
    """Ingresar notas como profesor (E6-06)."""

    def put(self, evaluation=None, **values):
        return self.client.put(grades_url(self.section, evaluation or self.control), self.entries(**values), format='json')

    def test_el_profesor_ingresa_la_nota_de_cada_alumno(self):
        response = self.put(ana=5.5, beto=6.0)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.stored(), [('ana@prueba.cl', '5.5', 'official'), ('beto@prueba.cl', '6.0', 'official')])

    def test_las_notas_del_profesor_quedan_oficiales_y_a_su_nombre(self):
        self.put(ana=5.5)

        grade = Grade.objects.get()
        self.assertEqual((grade.status, grade.entered_by, grade.reviewed_by), ('official', self.profe, None))

    def test_responde_la_hoja_de_notas_con_todos_los_alumnos(self):
        body = self.put(ana=5.5).json()

        self.assertEqual(body['evaluation'], {'id': self.control.pk, 'name': 'Control 1'})
        self.assertEqual(body['scale'], {'min': '1.0', 'max': '7.0'})
        by_email = {row['student']['email']: row for row in body['students']}
        self.assertEqual(by_email['ana@prueba.cl']['grade']['value'], '5.5')
        self.assertEqual(by_email['ana@prueba.cl']['grade']['status'], 'official')
        self.assertIsNone(by_email['beto@prueba.cl']['grade'])

    def test_consulta_la_hoja_sin_notas(self):
        body = self.client.get(grades_url(self.section, self.control)).json()

        self.assertEqual([row['grade'] for row in body['students']], [None, None])

    def test_se_puede_ingresar_la_nota_de_un_solo_alumno(self):
        self.put(beto=4.0)

        self.assertEqual(self.stored(), [('beto@prueba.cl', '4.0', 'official')])

    def test_volver_a_guardar_corrige_la_nota_con_un_motivo(self):
        self.put(ana=5.5)
        # Cambiar una nota oficial exige un motivo (E7-01, ver test_grade_changes).
        self.assertEqual(self.put(ana=6.5).status_code, 400)

        body = self.entries(ana=6.5)
        body['grades'][0]['reason'] = 'Error al transcribir.'
        self.client.put(grades_url(self.section, self.control), body, format='json')

        self.assertEqual(self.stored(), [('ana@prueba.cl', '6.5', 'official')])

    def test_acepta_los_extremos_de_la_escala(self):
        response = self.put(ana=1.0, beto=7.0)

        self.assertEqual(response.status_code, 200)

    def test_rechaza_una_nota_fuera_de_la_escala_y_no_guarda_ninguna(self):
        for value in (0.9, 7.1, 0, 8, -3, 70):
            response = self.put(ana=5.5, beto=value)

            self.assertEqual(response.status_code, 400, value)
            self.assertEqual(response.json()['grades']['1']['value'], [GRADE_OUT_OF_SCALE])
        self.assertFalse(Grade.objects.exists())

    def test_rechaza_notas_con_mas_de_un_decimal(self):
        self.assertEqual(self.put(ana=5.55).status_code, 400)

    def test_rechaza_notas_que_no_son_numeros(self):
        response = self.client.put(
            grades_url(self.section, self.control),
            {'grades': [{'enrollment': self.ana_enrollment.pk, 'value': 'siete'}]},
            format='json',
        )

        self.assertEqual(response.status_code, 400)

    def test_rechaza_una_lista_vacia(self):
        response = self.client.put(grades_url(self.section, self.control), {'grades': []}, format='json')

        self.assertEqual(response.status_code, 400)

    def test_rechaza_un_alumno_que_no_esta_inscrito_en_la_seccion(self):
        otra = self.new_section(2, self.profe)
        ajeno = Enrollment.objects.create(section=otra, student=self.registered('carla', Role.STUDENT))

        response = self.client.put(
            grades_url(self.section, self.control),
            {'grades': [{'enrollment': ajeno.pk, 'value': 5.0}]},
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(Grade.objects.exists())

    def test_rechaza_a_un_alumno_desinscrito(self):
        Enrollment.objects.filter(pk=self.beto_enrollment.pk).update(is_active=False)

        self.assertEqual(self.put(ana=5.0, beto=5.0).status_code, 400)
        self.assertFalse(Grade.objects.exists())

    def test_rechaza_un_alumno_repetido(self):
        body = {'grades': [{'enrollment': self.ana_enrollment.pk, 'value': 5.0}] * 2}

        self.assertEqual(self.client.put(grades_url(self.section, self.control), body, format='json').status_code, 400)

    def test_la_hoja_no_incluye_a_los_desinscritos(self):
        Enrollment.objects.filter(pk=self.beto_enrollment.pk).update(is_active=False)

        body = self.client.get(grades_url(self.section, self.control)).json()

        self.assertEqual([row['student']['email'] for row in body['students']], ['ana@prueba.cl'])

    def test_la_nota_del_profesor_reemplaza_una_pendiente_del_ayudante(self):
        self.grade(self.ana_enrollment, 3.0, Grade.Status.PENDING, by=self.ayudante)

        self.put(ana=5.0)

        grade = Grade.objects.get()
        self.assertEqual((str(grade.value), grade.status, grade.entered_by), ('5.0', 'official', self.profe))

    def test_no_ingresa_notas_en_una_seccion_ajena(self):
        self.client.force_login(self.registered('otro', Role.PROFESSOR))

        self.assertEqual(self.put(ana=5.0).status_code, 404)
        self.assertEqual(self.client.get(grades_url(self.section, self.control)).status_code, 404)
        self.assertFalse(Grade.objects.exists())

    def test_despues_de_un_traspaso_las_notas_siguen_y_las_maneja_el_profesor_nuevo(self):
        # E2-22: las notas son de la sección, no del profesor, así que el traspaso no las toca.
        self.grade(self.ana_enrollment, 5.5)
        nueva = self.registered('nueva', Role.PROFESSOR)
        Section.objects.filter(pk=self.section.pk).update(professor=nueva)

        self.assertEqual(self.client.get(grades_url(self.section, self.control)).status_code, 404)
        self.assertEqual(self.put(beto=4.0).status_code, 404)

        self.client.force_login(nueva)
        students = self.client.get(grades_url(self.section, self.control)).json()['students']
        by_email = {row['student']['email']: row['grade'] for row in students}
        self.assertEqual(by_email['ana@prueba.cl']['value'], '5.5')
        self.assertEqual(self.put(beto=4.0).status_code, 200)

        self.assertEqual(self.stored(), [('ana@prueba.cl', '5.5', 'official'), ('beto@prueba.cl', '4.0', 'official')])
        self.assertEqual(Grade.objects.get(enrollment=self.ana_enrollment).entered_by, self.profe)

    def test_no_ingresa_notas_de_una_evaluacion_de_otra_seccion(self):
        otra = self.new_section(2, self.profe)
        ajena = Evaluation.objects.create(section=otra, name='Otra')

        self.assertEqual(self.put(evaluation=ajena, ana=5.0).status_code, 404)

    def test_no_ingresa_notas_en_una_seccion_desactivada(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        self.assertEqual(self.put(ana=5.0).status_code, 409)
        self.assertEqual(self.client.get(grades_url(self.section, self.control)).status_code, 200)

    def test_el_alumno_y_el_ayudante_no_usan_la_ruta_del_profesor(self):
        for user in (self.ana, self.ayudante):
            self.client.force_login(user)

            self.assertEqual(self.put(ana=5.0).status_code, 403)
        self.assertFalse(Grade.objects.exists())

    def test_una_evaluacion_con_notas_no_se_elimina(self):
        self.grade(self.ana_enrollment, 5.0)

        response = self.client.delete(f'/api/grades/my-sections/{self.section.pk}/evaluations/{self.control.pk}/')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['detail'], EVALUATION_HAS_GRADES)
        self.assertTrue(Evaluation.objects.filter(pk=self.control.pk).exists())

    def test_una_evaluacion_sin_notas_sigue_eliminandose(self):
        self.grade(self.ana_enrollment, 5.0)

        response = self.client.delete(f'/api/grades/my-sections/{self.section.pk}/evaluations/{self.examen.pk}/')

        self.assertEqual(response.status_code, 204)


class SupportGradesApiTests(GradesScenario, TestCase):
    """Ingresar notas como ayudante o corrector (E6-08)."""

    def setUp(self):
        super().setUp()
        self.client.force_login(self.ayudante)

    def put(self, evaluation=None, section=None, **values):
        return self.client.put(
            support_grades_url(section or self.section, evaluation or self.control), self.entries(**values), format='json'
        )

    def test_el_ayudante_ingresa_notas_que_quedan_pendientes(self):
        response = self.put(ana=5.5, beto=6.0)

        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.stored(), [('ana@prueba.cl', '5.5', 'pending'), ('beto@prueba.cl', '6.0', 'pending')])
        self.assertEqual(Grade.objects.first().entered_by, self.ayudante)

    def test_el_corrector_tambien_ingresa_notas_pendientes(self):
        self.client.force_login(self.corrector)

        self.assertEqual(self.put(ana=5.5).status_code, 204)
        self.assertEqual(self.stored(), [('ana@prueba.cl', '5.5', 'pending')])

    def test_las_notas_pendientes_no_las_ve_el_alumno_ni_cuentan_en_el_promedio(self):
        self.put(ana=5.5)

        self.assertEqual(Grade.objects.filter(status=Grade.Status.OFFICIAL).count(), 0)

    def test_solo_en_una_seccion_a_la_que_fue_asignado(self):
        otra = self.new_section(2, self.profe)
        ajena = Evaluation.objects.create(section=otra, name='Otra')

        response = self.put(evaluation=ajena, section=otra, ana=5.0)

        self.assertEqual(response.status_code, 404)
        self.assertFalse(Grade.objects.exists())

    def test_una_vez_quitado_de_la_seccion_ya_no_ingresa_notas(self):
        SectionSupportStaffMember.objects.filter(user=self.ayudante).delete()

        self.assertEqual(self.put(ana=5.0).status_code, 404)
        self.assertEqual(self.client.get(support_url(self.section)).status_code, 404)

    def test_solo_cuenta_el_rol_de_apoyo_que_la_cuenta_todavia_tiene(self):
        from accounts.models import RoleAssignment

        RoleAssignment.objects.filter(user=self.ayudante).delete()
        RoleAssignment.objects.create(user=self.ayudante, role=Role.STUDENT)

        self.assertEqual(self.put(ana=5.0).status_code, 403)

    def test_no_funciona_si_la_universidad_no_usa_roles_de_apoyo(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        response = self.put(ana=5.0)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['detail'], SUPPORT_ROLES_DISABLED)
        self.assertFalse(Grade.objects.exists())

    def test_no_ingresa_notas_en_una_seccion_desactivada(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.put(ana=5.0)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['detail'], SECTION_INACTIVE)

    def test_rechaza_una_nota_fuera_de_la_escala(self):
        self.assertEqual(self.put(ana=7.5).status_code, 400)
        self.assertFalse(Grade.objects.exists())

    def test_puede_corregir_su_nota_pendiente(self):
        self.put(ana=5.0)

        self.put(ana=5.5)

        self.assertEqual(self.stored(), [('ana@prueba.cl', '5.5', 'pending')])

    def test_puede_volver_a_ingresar_una_nota_rechazada_y_queda_pendiente_de_nuevo(self):
        self.put(ana=2.0)
        Grade.objects.update(status=Grade.Status.REJECTED, reviewed_by=self.profe)

        self.put(ana=5.0)

        grade = Grade.objects.get()
        self.assertEqual((str(grade.value), grade.status, grade.reviewed_by), ('5.0', 'pending', None))

    def test_no_puede_cambiar_una_nota_oficial_y_no_guarda_nada(self):
        self.grade(self.ana_enrollment, 6.0)

        response = self.put(ana=2.0, beto=3.0)

        self.assertEqual(response.status_code, 409)
        self.assertIn('Ana', response.json()['detail'])
        self.assertEqual(self.stored(), [('ana@prueba.cl', '6.0', 'official')])

    def test_el_alumno_no_ingresa_notas_por_la_ruta_de_apoyo(self):
        self.client.force_login(self.ana)

        self.assertEqual(self.put(ana=5.0).status_code, 403)

    def test_el_profesor_no_usa_la_ruta_de_apoyo(self):
        self.client.force_login(self.profe)

        self.assertEqual(self.put(ana=5.0).status_code, 403)

    def test_la_hoja_del_ayudante_trae_evaluaciones_alumnos_y_sus_notas(self):
        self.put(ana=2.0)
        Grade.objects.update(status=Grade.Status.REJECTED)

        body = self.client.get(support_url(self.section)).json()

        self.assertTrue(body['enabled'])
        self.assertEqual([e['name'] for e in body['evaluations']], ['Control 1', 'Examen'])
        self.assertEqual([s['student']['email'] for s in body['students']], ['ana@prueba.cl', 'beto@prueba.cl'])
        self.assertEqual(len(body['grades']), 1)
        rejected = body['grades'][0]
        self.assertEqual((rejected['value'], rejected['status'], rejected['locked']), ('2.0', 'rejected', False))
        self.assertEqual(rejected['enrollment'], self.ana_enrollment.pk)

    def test_las_notas_oficiales_de_otros_vienen_bloqueadas_y_sin_valor(self):
        self.grade(self.beto_enrollment, 6.5)

        grades = self.client.get(support_url(self.section)).json()['grades']

        self.assertEqual(
            grades, [{'evaluation': self.control.pk, 'enrollment': self.beto_enrollment.pk, 'locked': True, 'status': 'official'}]
        )

    def test_las_notas_pendientes_o_rechazadas_de_otro_vienen_bloqueadas_y_sin_valor(self):
        self.grade(self.ana_enrollment, 3.0, Grade.Status.PENDING, by=self.corrector)
        self.grade(self.beto_enrollment, 2.0, Grade.Status.REJECTED, by=self.corrector)

        grades = self.client.get(support_url(self.section)).json()['grades']

        self.assertCountEqual(
            grades,
            [
                {'evaluation': self.control.pk, 'enrollment': self.ana_enrollment.pk, 'locked': True, 'status': 'pending'},
                {'evaluation': self.control.pk, 'enrollment': self.beto_enrollment.pk, 'locked': True, 'status': 'rejected'},
            ],
        )

    def test_no_reemplaza_la_nota_pendiente_de_otro_y_no_guarda_nada(self):
        self.grade(self.ana_enrollment, 3.0, Grade.Status.PENDING, by=self.corrector)

        response = self.put(ana=5.0, beto=6.0)

        self.assertEqual(response.status_code, 409)
        self.assertIn('Ana', response.json()['detail'])
        self.assertEqual(self.stored(), [('ana@prueba.cl', '3.0', 'pending')])
        self.assertEqual(Grade.objects.get().entered_by, self.corrector)

    def test_no_reemplaza_la_nota_rechazada_de_otro(self):
        self.grade(self.ana_enrollment, 3.0, Grade.Status.REJECTED, by=self.corrector)

        self.assertEqual(self.put(ana=5.0).status_code, 409)
        self.assertEqual(self.stored(), [('ana@prueba.cl', '3.0', 'rejected')])

    def test_si_ingresa_las_notas_de_otros_alumnos_de_la_misma_evaluacion(self):
        self.grade(self.ana_enrollment, 3.0, Grade.Status.PENDING, by=self.corrector)

        self.assertEqual(self.put(beto=6.0).status_code, 204)
        self.assertEqual(self.stored(), [('ana@prueba.cl', '3.0', 'pending'), ('beto@prueba.cl', '6.0', 'pending')])

    def test_la_hoja_avisa_si_la_universidad_no_usa_roles_de_apoyo(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        self.assertFalse(self.client.get(support_url(self.section)).json()['enabled'])


class PendingGradesApiTests(GradesScenario, TestCase):
    """Consultar (E6-09), aprobar (E6-10) y rechazar (E6-11) las notas pendientes."""

    def setUp(self):
        super().setUp()
        self.pendiente = self.grade(self.ana_enrollment, 5.0, Grade.Status.PENDING, by=self.ayudante)

    def pending(self, section=None):
        return self.client.get(pending_url(section or self.section))

    # E6-09 · Consultar notas pendientes

    def test_lista_las_notas_pendientes_con_evaluacion_alumno_y_quien_la_ingreso(self):
        body = self.pending().json()

        self.assertEqual(len(body['pending']), 1)
        item = body['pending'][0]
        self.assertEqual(item['id'], self.pendiente.pk)
        self.assertEqual(item['evaluation'], {'id': self.control.pk, 'name': 'Control 1'})
        self.assertEqual(item['student'], {'id': self.ana.pk, 'email': 'ana@prueba.cl', 'full_name': 'Ana'})
        self.assertEqual(item['entered_by']['email'], 'ayudante@prueba.cl')
        self.assertEqual((item['value'], item['status']), ('5.0', 'pending'))
        self.assertEqual(item['enrollment'], self.ana_enrollment.pk)

    def test_la_respuesta_trae_los_datos_de_la_seccion(self):
        self.assertEqual(self.pending().json()['section']['id'], self.section.pk)

    def test_solo_lista_las_pendientes(self):
        self.grade(self.beto_enrollment, 6.0, Grade.Status.OFFICIAL)
        self.grade(self.beto_enrollment, 2.0, Grade.Status.REJECTED, evaluation=self.examen)

        self.assertEqual([item['id'] for item in self.pending().json()['pending']], [self.pendiente.pk])

    def test_no_lista_alumnos_desinscritos(self):
        Enrollment.objects.filter(pk=self.ana_enrollment.pk).update(is_active=False)

        self.assertEqual(self.pending().json()['pending'], [])

    def test_ordena_por_evaluacion_y_alumno(self):
        segunda = self.grade(self.beto_enrollment, 4.0, Grade.Status.PENDING, by=self.corrector)
        tercera = self.grade(self.ana_enrollment, 3.0, Grade.Status.PENDING, by=self.corrector, evaluation=self.examen)

        ids = [item['id'] for item in self.pending().json()['pending']]

        self.assertEqual(ids, [self.pendiente.pk, segunda.pk, tercera.pk])

    def test_no_muestra_pendientes_de_secciones_fuera_del_alcance_del_profesor(self):
        otra = self.new_section(2, self.registered('otro', Role.PROFESSOR))
        otra_enrollment = Enrollment.objects.create(section=otra, student=self.beto)
        evaluation = Evaluation.objects.create(section=otra, name='Ajena')
        self.grade(otra_enrollment, 5.0, Grade.Status.PENDING, evaluation=evaluation, by=self.ayudante)

        self.assertEqual(len(self.pending().json()['pending']), 1)
        self.assertEqual(self.pending(otra).status_code, 404)

    def test_el_alumno_y_el_ayudante_no_ven_las_pendientes(self):
        for user in (self.ana, self.ayudante):
            self.client.force_login(user)

            self.assertEqual(self.pending().status_code, 403)

    # E6-10 · Aprobar notas pendientes

    def test_el_profesor_aprueba_una_nota_pendiente(self):
        response = self.client.post(review_url(self.section, self.pendiente, 'approve'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'official')
        self.pendiente.refresh_from_db()
        self.assertEqual((self.pendiente.status, self.pendiente.reviewed_by), ('official', self.profe))

    def test_la_nota_aprobada_deja_de_estar_pendiente(self):
        self.client.post(review_url(self.section, self.pendiente, 'approve'))

        self.assertEqual(self.pending().json()['pending'], [])

    def test_la_nota_aprobada_conserva_quien_la_ingreso(self):
        self.client.post(review_url(self.section, self.pendiente, 'approve'))

        self.pendiente.refresh_from_db()
        self.assertEqual(self.pendiente.entered_by, self.ayudante)

    def test_no_se_aprueba_dos_veces(self):
        self.client.post(review_url(self.section, self.pendiente, 'approve'))

        response = self.client.post(review_url(self.section, self.pendiente, 'approve'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['detail'], GRADE_NOT_PENDING)

    def test_no_se_aprueba_una_nota_rechazada(self):
        self.client.post(review_url(self.section, self.pendiente, 'reject'))

        self.assertEqual(self.client.post(review_url(self.section, self.pendiente, 'approve')).status_code, 409)

    def test_no_aprueba_notas_de_una_seccion_ajena(self):
        self.client.force_login(self.registered('otro', Role.PROFESSOR))

        self.assertEqual(self.client.post(review_url(self.section, self.pendiente, 'approve')).status_code, 404)
        self.pendiente.refresh_from_db()
        self.assertEqual(self.pendiente.status, Grade.Status.PENDING)

    def test_no_aprueba_una_nota_de_otra_seccion_por_la_ruta_de_la_propia(self):
        otra = self.new_section(2, self.profe)

        self.assertEqual(self.client.post(review_url(otra, self.pendiente, 'approve')).status_code, 404)

    def test_no_aprueba_en_una_seccion_desactivada(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        self.assertEqual(self.client.post(review_url(self.section, self.pendiente, 'approve')).status_code, 409)

    def test_el_ayudante_no_aprueba_ni_rechaza_su_propia_nota(self):
        self.client.force_login(self.ayudante)

        for action in ('approve', 'reject'):
            self.assertEqual(self.client.post(review_url(self.section, self.pendiente, action)).status_code, 403)
        self.pendiente.refresh_from_db()
        self.assertEqual(self.pendiente.status, Grade.Status.PENDING)

    def test_aprobar_no_usa_get(self):
        self.assertEqual(self.client.get(review_url(self.section, self.pendiente, 'approve')).status_code, 405)

    # E6-11 · Rechazar notas pendientes

    def test_el_profesor_rechaza_una_nota_pendiente(self):
        response = self.client.post(review_url(self.section, self.pendiente, 'reject'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'rejected')
        self.pendiente.refresh_from_db()
        self.assertEqual((self.pendiente.status, self.pendiente.reviewed_by), ('rejected', self.profe))

    def test_la_nota_rechazada_deja_de_estar_pendiente(self):
        self.client.post(review_url(self.section, self.pendiente, 'reject'))

        self.assertEqual(self.pending().json()['pending'], [])

    def test_quien_ingreso_la_nota_ve_que_fue_rechazada(self):
        self.client.post(review_url(self.section, self.pendiente, 'reject'))
        self.client.force_login(self.ayudante)

        grades = self.client.get(support_url(self.section)).json()['grades']

        self.assertEqual([(g['status'], g['value']) for g in grades], [('rejected', '5.0')])

    def test_no_se_rechaza_dos_veces_ni_una_oficial(self):
        self.client.post(review_url(self.section, self.pendiente, 'reject'))
        oficial = self.grade(self.beto_enrollment, 6.0)

        self.assertEqual(self.client.post(review_url(self.section, self.pendiente, 'reject')).status_code, 409)
        self.assertEqual(self.client.post(review_url(self.section, oficial, 'reject')).status_code, 409)
        oficial.refresh_from_db()
        self.assertEqual(oficial.status, Grade.Status.OFFICIAL)

    def test_no_rechaza_notas_de_una_seccion_ajena(self):
        self.client.force_login(self.registered('otro', Role.PROFESSOR))

        self.assertEqual(self.client.post(review_url(self.section, self.pendiente, 'reject')).status_code, 404)

    def test_una_nota_inexistente_responde_404(self):
        self.pendiente.delete()

        self.assertEqual(self.client.post(review_url(self.section, self.pendiente, 'reject')).status_code, 404)
