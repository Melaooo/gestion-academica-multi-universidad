from datetime import date
from unittest import mock

from django.test import TestCase

from academics.models import Enrollment, Section
from academics.tests import create_period
from accounts.models import Role
from grades.models import Evaluation, Grade, GradeChange

from .models import ExceptionStatus
from .testing import ExceptionsScenario


def period_url(period):
    return f'/api/academics/periods/{period.pk}/'


class ReopenRecordTests(ExceptionsScenario, TestCase):
    """
    Si el acta se reabre con solicitudes pendientes, se aplican solas (E7-06). El período cierra notas
    el 15 de diciembre, y en cada prueba hoy es el 16: el acta está cerrada.
    """

    def setUp(self):
        super().setUp()
        self.close_record()
        self.rectora = self.registered('rectora', Role.UNIVERSITY_ADMIN)

    def set_deadline(self, deadline):
        """El Admin de Universidad cambia la fecha de cierre de notas del período (E2-03)."""
        self.client.force_login(self.rectora)
        response = self.client.patch(period_url(self.period), {'grades_deadline': deadline.isoformat()}, format='json')
        self.assertEqual(response.status_code, 200)

    def test_reabrir_el_acta_aplica_la_nota_propuesta_a_nombre_de_quien_la_pidio(self):
        ayudante = self.registered('ayudante', Role.TEACHING_ASSISTANT)
        Grade.objects.filter(pk=self.ana_grade.pk).update(entered_by=ayudante, reviewed_by=self.profe)
        exception_request = self.exception_request('6.5')

        self.set_deadline(date(2026, 12, 20))

        self.ana_grade.refresh_from_db()
        self.assertEqual((str(self.ana_grade.value), self.ana_grade.status), ('6.5', Grade.Status.OFFICIAL))
        self.assertEqual((self.ana_grade.entered_by, self.ana_grade.reviewed_by), (self.profe, None))
        exception_request.refresh_from_db()
        self.assertEqual((exception_request.status, exception_request.reviewed_by), (ExceptionStatus.APPLIED, None))
        self.assertIsNotNone(exception_request.reviewed_at)

    def test_la_nota_aplicada_queda_en_el_historial_con_la_justificacion(self):
        exception_request = self.exception_request('6.5')

        self.set_deadline(date(2026, 12, 20))

        change = GradeChange.objects.get()
        self.assertEqual(change.grade, self.ana_grade)
        self.assertEqual((str(change.previous_value), str(change.new_value)), ('5.0', '6.5'))
        self.assertEqual(change.reason, exception_request.justification)
        self.assertEqual(change.changed_by, exception_request.requested_by)

    def test_atrasar_la_fecha_sin_reabrir_el_acta_no_cambia_nada(self):
        self.today.return_value = date(2026, 12, 18)
        exception_request = self.exception_request('6.5')

        self.set_deadline(date(2026, 12, 16))

        self.ana_grade.refresh_from_db()
        exception_request.refresh_from_db()
        self.assertEqual((str(self.ana_grade.value), exception_request.status), ('5.0', ExceptionStatus.PENDING))

    def test_las_solicitudes_de_otro_periodo_no_se_tocan(self):
        anterior = create_period(self.prueba, year=2025)
        seccion = Section.objects.create(
            course=self.course, academic_period=anterior, number=1, capacity=40, professor=self.profe
        )
        beto = Enrollment.objects.create(section=seccion, student=self.registered('beto', Role.STUDENT))
        nota = self.official_grade(beto, '4.0', evaluation=Evaluation.objects.create(section=seccion, name='Control 1'))
        de_otro_periodo = self.exception_request('4.5', grade=nota)

        self.set_deadline(date(2026, 12, 20))

        nota.refresh_from_db()
        de_otro_periodo.refresh_from_db()
        self.assertEqual((str(nota.value), de_otro_periodo.status), ('4.0', ExceptionStatus.PENDING))

    def test_una_solicitud_ya_resuelta_no_se_vuelve_a_aplicar(self):
        aprobada = self.exception_request('6.0', status=ExceptionStatus.APPROVED)
        rechazada = self.exception_request(
            '6.5', status=ExceptionStatus.REJECTED, rejection_reason='La nota está bien ingresada.'
        )

        self.set_deadline(date(2026, 12, 20))

        aprobada.refresh_from_db()
        rechazada.refresh_from_db()
        self.ana_grade.refresh_from_db()
        self.assertEqual((aprobada.status, rechazada.status), (ExceptionStatus.APPROVED, ExceptionStatus.REJECTED))
        self.assertEqual(str(self.ana_grade.value), '5.0')

    def test_si_aplicar_falla_el_acta_no_se_reabre(self):
        exception_request = self.exception_request('6.5')
        self.client.force_login(self.rectora)

        with mock.patch('exceptions.services.save_official_grades', side_effect=RuntimeError('falla al aplicar')):
            with self.assertRaises(RuntimeError):
                self.client.patch(period_url(self.period), {'grades_deadline': '2026-12-20'}, format='json')

        self.period.refresh_from_db()
        exception_request.refresh_from_db()
        self.assertEqual(self.period.grades_deadline, date(2026, 12, 15))
        self.assertEqual(exception_request.status, ExceptionStatus.PENDING)

    def test_tambien_se_aplica_si_el_periodo_se_guarda_fuera_de_la_api(self):
        exception_request = self.exception_request('6.5')

        self.period.grades_deadline = date(2026, 12, 20)
        self.period.save()

        exception_request.refresh_from_db()
        self.assertEqual(exception_request.status, ExceptionStatus.APPLIED)

    def test_cargar_datos_con_loaddata_no_aplica_nada(self):
        exception_request = self.exception_request('6.5')

        self.period.grades_deadline = date(2026, 12, 20)
        self.period.save_base(raw=True)

        exception_request.refresh_from_db()
        self.assertEqual(exception_request.status, ExceptionStatus.PENDING)
