from unittest import mock

from django.test import TestCase
from django.utils import timezone

from academics.models import Enrollment, Section
from academics.tests import create_course, create_program
from academics.views import SECTION_INACTIVE
from accounts.models import Role
from grades.models import Evaluation, Grade, GradeChange
from institutions.models import University
from organization.models import Faculty

from .models import ExceptionRequest, ExceptionStatus
from .services import NOT_PENDING, REASON_REQUIRED
from .testing import ExceptionsScenario
from .views import REQUEST_NOT_FOUND

FACULTY_REQUESTS_URL = '/api/exceptions/my-faculty/requests/'
REASON = 'La nota está bien ingresada: coincide con la pauta del control.'


def approve_url(pk):
    return f'{FACULTY_REQUESTS_URL}{pk}/approve/'


def reject_url(pk):
    return f'{FACULTY_REQUESTS_URL}{pk}/reject/'


class FacultyReviewScenario(ExceptionsScenario):
    """
    El Admin de Facultad, con la sesión iniciada, revisa las solicitudes de su facultad. El acta está
    cerrada, que es cuando hay solicitudes pendientes.
    """

    def setUp(self):
        super().setUp()
        self.close_record()
        self.decana = self.faculty_admin()
        self.client.force_login(self.decana)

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


class FacultyRequestsApiTests(FacultyReviewScenario, TestCase):
    """Las solicitudes de excepción pendientes de la facultad, para el Admin de Facultad (E7-08)."""

    def get(self):
        return self.client.get(FACULTY_REQUESTS_URL)

    def listed(self):
        return [item['id'] for item in self.get().json()]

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


class ResolveRequestScenario(FacultyReviewScenario):
    """
    Lo que aprobar (E7-09) y rechazar (E7-10) tienen en común: solo se resuelve una solicitud
    pendiente de la facultad, en una sección activa. Cada clase dice cómo se resuelve con `url` y
    `resolve`.
    """

    def setUp(self):
        super().setUp()
        self.pending = self.exception_request('6.5')

    def assert_still_pending(self, exception_request=None):
        """La solicitud sigue pendiente y su nota, oficial y con el valor que tenía."""
        exception_request = exception_request or self.pending
        exception_request.refresh_from_db()
        self.assertEqual(
            (exception_request.status, exception_request.rejection_reason, exception_request.reviewed_by),
            (ExceptionStatus.PENDING, '', None),
        )
        grade = exception_request.grade
        grade.refresh_from_db()
        self.assertEqual((grade.value, grade.status), (exception_request.previous_value, Grade.Status.OFFICIAL))

    def test_una_solicitud_ya_resuelta_no_se_vuelve_a_resolver(self):
        resolved = {'reviewed_by': self.decana, 'reviewed_at': timezone.now()}
        self.pending.delete()
        resueltas = [
            self.exception_request(status=ExceptionStatus.APPROVED, **resolved),
            self.exception_request(status=ExceptionStatus.REJECTED, rejection_reason='Ya se revisó.', **resolved),
            self.exception_request(status=ExceptionStatus.APPLIED, reviewed_at=timezone.now()),
        ]

        for resuelta in resueltas:
            with self.subTest(status=resuelta.status):
                response = self.resolve(resuelta)

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': NOT_PENDING})
                anterior = (resuelta.status, resuelta.rejection_reason)
                resuelta.refresh_from_db()
                self.assertEqual((resuelta.status, resuelta.rejection_reason), anterior)
                self.ana_grade.refresh_from_db()
                self.assertEqual(str(self.ana_grade.value), '5.0')

    def test_en_una_seccion_desactivada_no_se_resuelve(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.resolve()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})
        self.assert_still_pending()

    def test_una_solicitud_de_otra_facultad_responde_como_si_no_existiera(self):
        de_medicina = self.medicine_request()

        response = self.resolve(de_medicina)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': REQUEST_NOT_FOUND})
        self.assert_still_pending(de_medicina)

    def test_el_admin_de_una_facultad_de_otra_universidad_no_llega_a_la_solicitud(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(self.faculty_admin('intruso', faculty=create_program(otra).faculty))

        self.assertEqual(self.resolve().status_code, 404)
        self.assert_still_pending()

    def test_una_solicitud_que_no_existe_responde_404(self):
        response = self.client.post(self.url(self.pending.pk + 1000), {'reason': REASON}, format='json')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': REQUEST_NOT_FOUND})

    def test_solo_se_resuelve_con_post(self):
        self.assertEqual(self.client.get(self.url(self.pending.pk)).status_code, 405)

    def test_con_la_facultad_desactivada_no_hay_acceso(self):
        Faculty.objects.filter(pk=self.program.faculty_id).update(is_active=False)

        response = self.resolve()

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {'detail': 'Tu facultad está desactivada.'})
        self.assert_still_pending()

    def test_solo_el_admin_de_facultad_resuelve(self):
        for user in [self.profe, self.ana, self.registered('rectora', Role.UNIVERSITY_ADMIN)]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.resolve().status_code, 403)
                self.assert_still_pending()

    def test_el_superadmin_no_tiene_facultad_propia(self):
        self.login_as_superadmin()

        self.assertEqual(self.resolve().status_code, 403)
        self.assert_still_pending()

    def test_la_resuelve_un_admin_de_facultad_sin_perfil(self):
        # Las cuentas de administración se crean sin perfil, así que no tienen nombre.
        self.decana.profile.delete()

        response = self.resolve()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json()['reviewed_by'], {'id': self.decana.pk, 'email': 'decana@prueba.cl', 'full_name': None}
        )
        self.client.force_login(self.profe)
        listed = self.client.get(f'/api/exceptions/my-sections/{self.section.pk}/requests/')
        self.assertEqual(listed.status_code, 200)
        [resuelta] = listed.json()
        self.assertNotEqual(resuelta['status'], 'pending')
        self.assertIsNone(resuelta['reviewed_by']['full_name'])


class ApproveFacultyRequestApiTests(ResolveRequestScenario, TestCase):
    """Aprobar una solicitud de excepción pendiente de la facultad: la nota toma el valor propuesto (E7-09)."""

    url = staticmethod(approve_url)

    def resolve(self, exception_request=None):
        return self.client.post(approve_url((exception_request or self.pending).pk))

    def test_el_admin_de_facultad_aprueba_una_solicitud_pendiente(self):
        response = self.resolve()

        self.assertEqual(response.status_code, 200)
        self.pending.refresh_from_db()
        self.assertEqual(
            (self.pending.status, self.pending.rejection_reason, self.pending.reviewed_by),
            (ExceptionStatus.APPROVED, '', self.decana),
        )
        self.assertIsNotNone(self.pending.reviewed_at)

    def test_la_nota_oficial_toma_el_valor_autorizado(self):
        self.resolve()

        self.ana_grade.refresh_from_db()
        self.assertEqual((str(self.ana_grade.value), self.ana_grade.status), ('6.5', Grade.Status.OFFICIAL))

    def test_la_nota_queda_a_nombre_de_quien_pidio_la_excepcion(self):
        self.resolve()

        self.ana_grade.refresh_from_db()
        self.assertEqual(self.ana_grade.entered_by, self.profe)

    def test_responde_la_solicitud_aprobada_con_quien_la_resolvio(self):
        body = self.resolve().json()

        self.assertEqual((body['id'], body['status'], body['rejection_reason']), (self.pending.pk, 'approved', ''))
        self.assertEqual(
            body['reviewed_by'], {'id': self.decana.pk, 'email': 'decana@prueba.cl', 'full_name': 'Decana'}
        )
        self.assertIsNotNone(body['reviewed_at'])
        self.assertEqual((body['previous_value'], body['proposed_value']), ('5.0', '6.5'))
        self.assertEqual(body['section']['id'], self.section.pk)

    def test_el_profesor_la_ve_aprobada_y_la_nota_ya_cambiada(self):
        self.resolve()
        self.client.force_login(self.profe)

        [aprobada] = self.client.get(f'/api/exceptions/my-sections/{self.section.pk}/requests/').json()
        [nota] = self.client.get(f'/api/exceptions/my-sections/{self.section.pk}/grades/').json()['grades']

        self.assertEqual((aprobada['status'], aprobada['reviewed_by']['email']), ('approved', 'decana@prueba.cl'))
        self.assertEqual((nota['value'], nota['pending_request']), ('6.5', None))

    def test_la_aprobada_deja_de_estar_entre_las_pendientes(self):
        self.resolve()

        self.assertEqual(self.client.get(FACULTY_REQUESTS_URL).json(), [])

    def test_solo_cambia_la_nota_de_la_solicitud(self):
        beto = Enrollment.objects.create(section=self.section, student=self.registered('beto', Role.STUDENT))
        beto_grade = self.official_grade(beto, '3.0')
        otra = self.exception_request('4.0', grade=beto_grade)

        self.resolve()

        self.assert_still_pending(otra)

    def test_despues_de_aprobarla_otra_excepcion_parte_de_la_nota_nueva(self):
        self.resolve()
        self.client.force_login(self.profe)

        response = self.client.post(
            f'/api/exceptions/my-sections/{self.section.pk}/requests/',
            {'grade': self.ana_grade.pk, 'proposed_value': '7.0', 'justification': 'Faltó sumar una pregunta.'},
            format='json',
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual((response.json()['previous_value'], response.json()['proposed_value']), ('6.5', '7.0'))

    def test_tambien_se_aprueba_la_de_un_alumno_que_ya_no_esta_inscrito(self):
        Enrollment.objects.filter(pk=self.ana_enrollment.pk).update(is_active=False)

        response = self.resolve()

        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()['enrollment_active'], False)
        self.pending.refresh_from_db()
        self.ana_grade.refresh_from_db()
        self.assertEqual((self.pending.status, str(self.ana_grade.value)), (ExceptionStatus.APPROVED, '6.5'))

    def test_el_cambio_queda_en_el_historial_con_la_justificacion(self):
        self.resolve()

        change = GradeChange.objects.get()
        self.assertEqual(change.grade, self.ana_grade)
        self.assertEqual((str(change.previous_value), str(change.new_value)), ('5.0', '6.5'))
        self.assertEqual(change.reason, self.pending.justification)
        self.assertEqual(change.changed_by, self.profe)

    def test_si_la_solicitud_no_se_puede_guardar_la_nota_tampoco_cambia(self):
        with mock.patch.object(ExceptionRequest, 'save', side_effect=RuntimeError('falla al guardar')):
            with self.assertRaises(RuntimeError):
                self.resolve()

        self.assert_still_pending()
        self.assertFalse(GradeChange.objects.exists())


class RejectFacultyRequestApiTests(ResolveRequestScenario, TestCase):
    """Rechazar una solicitud de excepción pendiente de la facultad, con un motivo (E7-10)."""

    url = staticmethod(reject_url)

    def resolve(self, exception_request=None, body=None):
        body = {'reason': REASON} if body is None else body
        return self.client.post(reject_url((exception_request or self.pending).pk), body, format='json')

    def test_el_admin_de_facultad_rechaza_una_solicitud_pendiente(self):
        response = self.resolve()

        self.assertEqual(response.status_code, 200)
        self.pending.refresh_from_db()
        self.assertEqual(
            (self.pending.status, self.pending.rejection_reason, self.pending.reviewed_by),
            (ExceptionStatus.REJECTED, REASON, self.decana),
        )
        self.assertIsNotNone(self.pending.reviewed_at)

    def test_la_nota_oficial_no_cambia(self):
        self.resolve()

        self.ana_grade.refresh_from_db()
        self.assertEqual((str(self.ana_grade.value), self.ana_grade.status), ('5.0', Grade.Status.OFFICIAL))

    def test_responde_la_solicitud_rechazada_con_el_motivo_y_quien_la_resolvio(self):
        body = self.resolve().json()

        self.assertEqual(
            (body['id'], body['status'], body['rejection_reason']), (self.pending.pk, 'rejected', REASON)
        )
        self.assertEqual(
            body['reviewed_by'], {'id': self.decana.pk, 'email': 'decana@prueba.cl', 'full_name': 'Decana'}
        )
        self.assertIsNotNone(body['reviewed_at'])
        self.assertEqual((body['previous_value'], body['proposed_value']), ('5.0', '6.5'))
        self.assertEqual(body['section']['id'], self.section.pk)

    def test_el_profesor_ve_el_motivo_en_su_seccion(self):
        self.resolve()
        self.client.force_login(self.profe)

        [rechazada] = self.client.get(f'/api/exceptions/my-sections/{self.section.pk}/requests/').json()

        self.assertEqual((rechazada['status'], rechazada['rejection_reason']), ('rejected', REASON))
        self.assertEqual(rechazada['reviewed_by']['email'], 'decana@prueba.cl')

    def test_la_rechazada_deja_de_estar_entre_las_pendientes(self):
        self.resolve()

        self.assertEqual(self.client.get(FACULTY_REQUESTS_URL).json(), [])

    def test_despues_del_rechazo_el_profesor_puede_pedir_otra_para_la_misma_nota(self):
        self.resolve()
        self.client.force_login(self.profe)

        response = self.client.post(
            f'/api/exceptions/my-sections/{self.section.pk}/requests/',
            {'grade': self.ana_grade.pk, 'proposed_value': '6.0', 'justification': 'Adjunto la pauta corregida.'},
            format='json',
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            sorted(ExceptionRequest.objects.values_list('status', flat=True)),
            [ExceptionStatus.PENDING, ExceptionStatus.REJECTED],
        )

    def test_guarda_el_motivo_sin_los_espacios_de_los_extremos(self):
        self.resolve(body={'reason': f'  {REASON}\n'})

        self.pending.refresh_from_db()
        self.assertEqual(self.pending.rejection_reason, REASON)

    def test_exige_un_motivo(self):
        for body in [{}, {'reason': ''}, {'reason': '   '}, {'reason': None}, {'reason': 7}, {'reason': ['x']}]:
            with self.subTest(body=body):
                response = self.resolve(body=body)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'reason': [REASON_REQUIRED]})
                self.assert_still_pending()

    def test_que_ya_fue_resuelta_se_avisa_antes_de_revisar_el_motivo(self):
        ExceptionRequest.objects.filter(pk=self.pending.pk).update(
            status=ExceptionStatus.APPROVED, reviewed_by=self.decana, reviewed_at=timezone.now()
        )

        response = self.resolve(body={'reason': ''})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': NOT_PENDING})

    def test_tambien_se_rechaza_la_de_un_alumno_que_ya_no_esta_inscrito(self):
        Enrollment.objects.filter(pk=self.ana_enrollment.pk).update(is_active=False)

        response = self.resolve()

        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()['enrollment_active'], False)
        self.pending.refresh_from_db()
        self.assertEqual(
            (self.pending.status, self.pending.rejection_reason), (ExceptionStatus.REJECTED, REASON)
        )
