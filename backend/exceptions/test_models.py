from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase

from accounts.models import Role
from accounts.scoping import filter_by_university
from grades.models import Evaluation
from institutions.models import University

from .models import PENDING_REQUEST_EXISTS, SAME_VALUE, ExceptionRequest, ExceptionStatus
from .testing import ExceptionsScenario


class ExceptionRequestTests(ExceptionsScenario, TestCase):
    """La solicitud de excepción de una nota (E7-06) y las reglas que la base de datos asegura siempre."""

    def test_se_muestra_con_el_alumno_la_evaluacion_y_el_cambio(self):
        exception_request = self.exception_request('6.5')

        self.assertEqual(
            str(exception_request),
            'ana@prueba.cl · Control 1 · ICC4204 · 2026-20 · sección 1 · 5.0 → 6.5 · Pendiente',
        )

    def test_queda_pendiente_y_sin_resolver_al_pedirla(self):
        exception_request = self.exception_request()

        self.assertEqual(exception_request.status, ExceptionStatus.PENDING)
        self.assertIsNotNone(exception_request.requested_at)
        self.assertEqual(
            (exception_request.reviewed_by, exception_request.reviewed_at, exception_request.rejection_reason),
            (None, None, ''),
        )

    def test_la_base_de_datos_rechaza_dos_solicitudes_pendientes_para_la_misma_nota(self):
        self.exception_request()

        with self.assertRaises(IntegrityError), transaction.atomic():
            self.exception_request('4.0')

    def test_full_clean_informa_que_la_nota_ya_tiene_una_solicitud_pendiente(self):
        self.exception_request()

        with self.assertRaises(ValidationError) as error:
            self.exception_request('4.0', save=False).full_clean()

        self.assertIn(PENDING_REQUEST_EXISTS, error.exception.messages)

    def test_la_nota_puede_tener_otra_solicitud_cuando_las_anteriores_se_resolvieron(self):
        self.exception_request(status=ExceptionStatus.REJECTED, rejection_reason='La nota está bien ingresada.')
        self.exception_request(status=ExceptionStatus.APPROVED)

        self.exception_request('4.0')

        self.assertEqual(self.ana_grade.exception_requests.count(), 3)

    def test_otra_nota_puede_tener_su_propia_solicitud_pendiente(self):
        examen = Evaluation.objects.create(section=self.section, name='Examen')
        self.exception_request()

        self.exception_request(grade=self.official_grade(self.ana_enrollment, '4.0', evaluation=examen))

        self.assertEqual(ExceptionRequest.objects.filter(status=ExceptionStatus.PENDING).count(), 2)

    def test_la_base_de_datos_rechaza_una_nota_propuesta_fuera_de_la_escala(self):
        for value in ['0.9', '7.1']:
            with self.subTest(value=value), self.assertRaises(IntegrityError), transaction.atomic():
                self.exception_request(value)

    def test_full_clean_rechaza_una_nota_propuesta_fuera_de_la_escala(self):
        with self.assertRaises(ValidationError) as error:
            self.exception_request('7.5', save=False).full_clean()

        self.assertIn('proposed_value', error.exception.message_dict)

    def test_la_base_de_datos_rechaza_una_nota_propuesta_igual_a_la_actual(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.exception_request('5.0')

    def test_full_clean_informa_que_la_nota_propuesta_es_igual_a_la_actual(self):
        with self.assertRaises(ValidationError) as error:
            self.exception_request('5.0', save=False).full_clean()

        self.assertIn(SAME_VALUE, error.exception.messages)

    def test_la_base_de_datos_rechaza_una_solicitud_sin_justificacion(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.exception_request(justification='')

    def test_la_base_de_datos_rechaza_una_solicitud_rechazada_sin_motivo(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.exception_request(status=ExceptionStatus.REJECTED)

    def test_no_se_puede_borrar_una_nota_con_solicitudes(self):
        self.exception_request()

        with self.assertRaises(ProtectedError):
            self.ana_grade.delete()

    def test_solo_la_ve_alguien_de_la_universidad_de_la_nota(self):
        exception_request = self.exception_request()
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        intruso = self.registered('intruso', Role.PROFESSOR, university=otra)

        self.assertEqual(list(filter_by_university(ExceptionRequest.objects.all(), self.profe)), [exception_request])
        self.assertEqual(list(filter_by_university(ExceptionRequest.objects.all(), intruso)), [])
