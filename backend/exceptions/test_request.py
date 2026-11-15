from django.test import TestCase
from django.utils import timezone

from academics.models import Enrollment, Section
from academics.views import SECTION_INACTIVE, SECTION_NOT_FOUND
from accounts.models import Role
from grades.models import Evaluation, Grade
from grades.serializers import GRADE_OUT_OF_SCALE
from grades.views import GRADE_NOT_FOUND
from institutions.models import University

from .models import PENDING_REQUEST_EXISTS, SAME_VALUE, ExceptionRequest, ExceptionStatus
from .serializers import JUSTIFICATION_REQUIRED
from .services import GRADE_NOT_OFFICIAL
from .testing import ExceptionsScenario
from .views import RECORD_OPEN

JUSTIFICATION = 'Hubo un error al digitar la nota del control.'


def grades_url(section):
    return f'/api/exceptions/my-sections/{section.pk}/grades/'


def requests_url(section):
    return f'/api/exceptions/my-sections/{section.pk}/requests/'


class SectionGradesApiTests(ExceptionsScenario, TestCase):
    """Las notas oficiales de la sección, para elegir la que necesita una excepción (E7-06)."""

    def get(self):
        return self.client.get(grades_url(self.section))

    def test_lista_las_notas_oficiales_con_su_evaluacion_y_su_alumno(self):
        body = self.get().json()

        self.assertEqual((body['section']['id'], body['section']['is_active']), (self.section.pk, True))
        self.assertEqual(body['scale'], {'min': '1.0', 'max': '7.0'})
        self.assertEqual(
            body['grades'],
            [
                {
                    'id': self.ana_grade.pk,
                    'value': '5.0',
                    'evaluation': {'id': self.control.pk, 'name': 'Control 1'},
                    'enrollment': self.ana_enrollment.pk,
                    'student': {'id': self.ana.pk, 'email': 'ana@prueba.cl', 'full_name': 'Ana'},
                    'pending_request': None,
                }
            ],
        )

    def test_dice_si_el_acta_de_la_seccion_esta_cerrada(self):
        self.assertIs(self.get().json()['section']['record_closed'], False)

        self.close_record()

        self.assertIs(self.get().json()['section']['record_closed'], True)

    def test_no_trae_notas_que_no_son_oficiales_ni_de_alumnos_que_ya_no_estan_inscritos(self):
        examen = Evaluation.objects.create(section=self.section, name='Examen')
        pendiente = self.official_grade(self.ana_enrollment, '4.0', evaluation=examen)
        Grade.objects.filter(pk=pendiente.pk).update(status=Grade.Status.PENDING)
        beto = Enrollment.objects.create(section=self.section, student=self.registered('beto', Role.STUDENT))
        self.official_grade(beto, '6.0')
        Enrollment.objects.filter(pk=beto.pk).update(is_active=False)

        body = self.get().json()

        self.assertEqual([grade['id'] for grade in body['grades']], [self.ana_grade.pk])

    def test_marca_la_nota_que_tiene_una_solicitud_pendiente_con_la_nota_propuesta(self):
        exception_request = self.exception_request('6.5')

        body = self.get().json()

        self.assertEqual(body['grades'][0]['pending_request'], {'id': exception_request.pk, 'proposed_value': '6.5'})

    def test_una_solicitud_resuelta_ya_no_marca_la_nota(self):
        self.exception_request(status=ExceptionStatus.REJECTED, rejection_reason='La nota está bien ingresada.')

        body = self.get().json()

        self.assertIsNone(body['grades'][0]['pending_request'])

    def test_una_seccion_de_otro_profesor_responde_como_si_no_existiera(self):
        self.client.force_login(self.registered('otro', Role.PROFESSOR))

        response = self.get()

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': SECTION_NOT_FOUND})

    def test_un_profesor_de_otra_universidad_no_llega_a_la_seccion(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(self.registered('intruso', Role.PROFESSOR, university=otra))

        self.assertEqual(self.get().status_code, 404)

    def test_el_superadmin_no_tiene_secciones_propias(self):
        self.login_as_superadmin()

        response = self.get()

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': SECTION_NOT_FOUND})

    def test_solo_un_profesor_consulta_las_notas(self):
        self.client.force_login(self.ana)

        self.assertEqual(self.get().status_code, 403)


class RequestExceptionApiTests(ExceptionsScenario, TestCase):
    """Solicitar una excepción para cambiar una nota oficial, con el acta cerrada (E7-06)."""

    def setUp(self):
        super().setUp()
        self.close_record()

    def post(self, grade=None, proposed_value='6.0', justification=JUSTIFICATION):
        body = {'grade': (grade or self.ana_grade).pk, 'proposed_value': proposed_value, 'justification': justification}
        return self.client.post(requests_url(self.section), body, format='json')

    def test_el_profesor_pide_una_excepcion_para_una_nota_oficial_de_su_seccion(self):
        response = self.post(proposed_value='6.5')

        self.assertEqual(response.status_code, 201)
        exception_request = ExceptionRequest.objects.get()
        self.assertEqual(
            (exception_request.grade, str(exception_request.previous_value), str(exception_request.proposed_value)),
            (self.ana_grade, '5.0', '6.5'),
        )
        self.assertEqual(
            (exception_request.justification, exception_request.status, exception_request.requested_by),
            (JUSTIFICATION, ExceptionStatus.PENDING, self.profe),
        )

    def test_responde_la_solicitud_con_la_nota_el_alumno_y_su_estado(self):
        body = self.post().json()

        self.assertEqual(
            body['grade'],
            {
                'id': self.ana_grade.pk,
                'evaluation': {'id': self.control.pk, 'name': 'Control 1'},
                'enrollment': self.ana_enrollment.pk,
                'student': {'id': self.ana.pk, 'email': 'ana@prueba.cl', 'full_name': 'Ana'},
            },
        )
        self.assertEqual(
            (body['previous_value'], body['proposed_value'], body['justification'], body['status']),
            ('5.0', '6.0', JUSTIFICATION, 'pending'),
        )
        self.assertEqual(body['requested_by']['email'], 'profe@prueba.cl')
        self.assertEqual((body['rejection_reason'], body['reviewed_by'], body['reviewed_at']), ('', None, None))

    def test_la_nota_oficial_no_cambia_mientras_la_solicitud_esta_pendiente(self):
        self.post(proposed_value='6.5')

        self.ana_grade.refresh_from_db()
        self.assertEqual((str(self.ana_grade.value), self.ana_grade.status), ('5.0', Grade.Status.OFFICIAL))

    def test_exige_una_justificacion(self):
        for justification in ['', '   ', None]:
            with self.subTest(justification=justification):
                response = self.post(justification=justification)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'justification': [JUSTIFICATION_REQUIRED]})
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_rechaza_una_nota_propuesta_fuera_de_la_escala(self):
        for value in ['0.9', '7.1', '10']:
            with self.subTest(value=value):
                response = self.post(proposed_value=value)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'proposed_value': [GRADE_OUT_OF_SCALE]})
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_rechaza_una_nota_propuesta_igual_a_la_actual(self):
        response = self.post(proposed_value='5.0')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'proposed_value': [SAME_VALUE]})
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_rechaza_una_nota_de_otra_seccion(self):
        otra = self.new_section(2, self.profe)
        beto = Enrollment.objects.create(section=otra, student=self.registered('beto', Role.STUDENT))
        nota = self.official_grade(beto, '4.0', evaluation=Evaluation.objects.create(section=otra, name='Control 1'))

        response = self.post(grade=nota)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'grade': [GRADE_NOT_FOUND]})

    def test_rechaza_la_nota_de_un_alumno_que_ya_no_esta_inscrito(self):
        Enrollment.objects.filter(pk=self.ana_enrollment.pk).update(is_active=False)

        response = self.post()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'grade': [GRADE_NOT_FOUND]})

    def test_solo_se_pide_para_una_nota_oficial(self):
        for grade_status in [Grade.Status.PENDING, Grade.Status.REJECTED]:
            with self.subTest(status=grade_status):
                Grade.objects.filter(pk=self.ana_grade.pk).update(status=grade_status)

                response = self.post()

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': GRADE_NOT_OFFICIAL})
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_no_se_pide_otra_mientras_la_nota_tenga_una_pendiente(self):
        self.post()

        response = self.post(proposed_value='4.0')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': PENDING_REQUEST_EXISTS})
        self.assertEqual(ExceptionRequest.objects.count(), 1)

    def test_se_pide_otra_cuando_la_anterior_se_resolvio(self):
        self.exception_request(status=ExceptionStatus.REJECTED, rejection_reason='La nota está bien ingresada.')

        response = self.post(proposed_value='4.0')

        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.ana_grade.exception_requests.filter(status=ExceptionStatus.PENDING).count(), 1)

    def test_con_el_acta_abierta_no_se_piden_excepciones(self):
        self.today.return_value = self.period.grades_deadline

        response = self.post()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': RECORD_OPEN})
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_el_acta_abierta_se_avisa_antes_de_revisar_los_datos(self):
        self.today.return_value = self.period.grades_deadline

        response = self.post(proposed_value='9.0', justification='')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': RECORD_OPEN})

    def test_en_una_seccion_desactivada_no_se_piden_excepciones(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.post()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_una_seccion_de_otro_profesor_responde_como_si_no_existiera(self):
        self.client.force_login(self.registered('otro', Role.PROFESSOR))

        response = self.post()

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': SECTION_NOT_FOUND})
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_un_profesor_de_otra_universidad_no_llega_a_la_seccion(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(self.registered('intruso', Role.PROFESSOR, university=otra))

        self.assertEqual(self.post().status_code, 404)
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_el_superadmin_no_tiene_secciones_propias(self):
        self.login_as_superadmin()

        response = self.post()

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': SECTION_NOT_FOUND})
        self.assertFalse(ExceptionRequest.objects.exists())

    def test_solo_un_profesor_pide_excepciones(self):
        self.client.force_login(self.ana)

        self.assertEqual(self.post().status_code, 403)


class SectionRequestsApiTests(ExceptionsScenario, TestCase):
    """El estado de las solicitudes de excepción de la sección (E7-07)."""

    def setUp(self):
        super().setUp()
        self.decana = self.faculty_admin()

    def get(self):
        return self.client.get(requests_url(self.section))

    def resolved(self, status, grade=None, **fields):
        """Una solicitud del profesor que el Admin de Facultad ya resolvió con `status`."""
        return self.exception_request(
            grade=grade, status=status, reviewed_by=self.decana, reviewed_at=timezone.now(), **fields
        )

    def test_lista_las_solicitudes_de_la_mas_reciente_a_la_mas_antigua_con_su_estado(self):
        rechazada = self.resolved(ExceptionStatus.REJECTED, rejection_reason='La nota está bien ingresada.')
        beto = Enrollment.objects.create(section=self.section, student=self.registered('beto', Role.STUDENT))
        aprobada = self.resolved(ExceptionStatus.APPROVED, grade=self.official_grade(beto, '3.0'))
        pendiente = self.exception_request('6.5')

        body = self.get().json()

        self.assertEqual(
            [(item['id'], item['status']) for item in body],
            [(pendiente.pk, 'pending'), (aprobada.pk, 'approved'), (rechazada.pk, 'rejected')],
        )

    def test_trae_la_nota_el_alumno_y_quien_la_pidio(self):
        self.exception_request('6.5')

        [pendiente] = self.get().json()

        self.assertEqual(
            pendiente['grade'],
            {
                'id': self.ana_grade.pk,
                'evaluation': {'id': self.control.pk, 'name': 'Control 1'},
                'enrollment': self.ana_enrollment.pk,
                'student': {'id': self.ana.pk, 'email': 'ana@prueba.cl', 'full_name': 'Ana'},
            },
        )
        self.assertEqual(
            (pendiente['previous_value'], pendiente['proposed_value'], pendiente['justification']),
            ('5.0', '6.5', JUSTIFICATION),
        )
        self.assertEqual(pendiente['requested_by']['email'], 'profe@prueba.cl')
        self.assertEqual(
            (pendiente['rejection_reason'], pendiente['reviewed_by'], pendiente['reviewed_at']), ('', None, None)
        )

    def test_una_solicitud_rechazada_trae_el_motivo_y_quien_la_resolvio(self):
        self.resolved(ExceptionStatus.REJECTED, rejection_reason='La nota está bien ingresada.')

        [rechazada] = self.get().json()

        self.assertEqual(
            (rechazada['status'], rechazada['rejection_reason']), ('rejected', 'La nota está bien ingresada.')
        )
        self.assertEqual(rechazada['reviewed_by']['email'], 'decana@prueba.cl')
        self.assertIsNotNone(rechazada['reviewed_at'])

    def test_una_solicitud_aplicada_al_reabrirse_el_acta_trae_la_fecha_sin_quien_la_resolvio(self):
        self.exception_request(status=ExceptionStatus.APPLIED, reviewed_at=timezone.now())

        [aplicada] = self.get().json()

        self.assertEqual((aplicada['status'], aplicada['reviewed_by']), ('applied', None))
        self.assertIsNotNone(aplicada['reviewed_at'])

    def test_no_trae_las_de_otra_seccion_ni_las_de_alumnos_que_ya_no_estan_inscritos(self):
        otra = self.new_section(2, self.profe)
        carla = Enrollment.objects.create(section=otra, student=self.registered('carla', Role.STUDENT))
        control_otra = Evaluation.objects.create(section=otra, name='Control 1')
        self.exception_request(grade=self.official_grade(carla, '4.0', evaluation=control_otra))
        beto = Enrollment.objects.create(section=self.section, student=self.registered('beto', Role.STUDENT))
        self.exception_request(grade=self.official_grade(beto, '3.0'))
        Enrollment.objects.filter(pk=beto.pk).update(is_active=False)
        de_ana = self.exception_request()

        body = self.get().json()

        self.assertEqual([item['id'] for item in body], [de_ana.pk])

    def test_en_una_seccion_desactivada_se_siguen_consultando(self):
        exception_request = self.exception_request()
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.get()

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item['id'] for item in response.json()], [exception_request.pk])

    def test_despues_de_un_traspaso_las_ve_el_profesor_nuevo_y_ya_no_el_anterior(self):
        exception_request = self.exception_request()
        nueva = self.registered('nueva', Role.PROFESSOR)
        Section.objects.filter(pk=self.section.pk).update(professor=nueva)

        self.assertEqual(self.get().status_code, 404)
        self.client.force_login(nueva)
        self.assertEqual([item['id'] for item in self.get().json()], [exception_request.pk])

    def test_una_seccion_de_otro_profesor_responde_como_si_no_existiera(self):
        self.exception_request()
        self.client.force_login(self.registered('otro', Role.PROFESSOR))

        response = self.get()

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': SECTION_NOT_FOUND})

    def test_un_profesor_de_otra_universidad_no_llega_a_la_seccion(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(self.registered('intruso', Role.PROFESSOR, university=otra))

        self.assertEqual(self.get().status_code, 404)

    def test_el_superadmin_no_tiene_secciones_propias(self):
        self.login_as_superadmin()

        self.assertEqual(self.get().status_code, 404)

    def test_solo_un_profesor_consulta_las_solicitudes(self):
        for user in [self.ana, self.decana]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.get().status_code, 403)
