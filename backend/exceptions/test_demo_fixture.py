from datetime import date
from unittest import mock

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from academics.models import Section
from accounts.models import User

from .models import ExceptionRequest


# Los datos de prueba son del segundo semestre de 2026. Se fija el día de la demo para que el acta
# de 2026-20 siga abierta y la de 2026-10 cerrada, sin importar cuándo corran las pruebas.
DEMO_DAY = date(2026, 11, 17)


def client_for(email):
    client = APIClient()
    client.force_login(User.objects.get(email=email))
    return client


class DemoFixtureTests(TestCase):
    """Datos de prueba de las excepciones (E7-06 a E7-10), en el acta cerrada de 2026-10."""

    def setUp(self):
        patcher = mock.patch('django.utils.timezone.localdate', return_value=DEMO_DAY)
        patcher.start()
        self.addCleanup(patcher.stop)

    def load(self):
        call_command('loaddata', 'demo', verbosity=0)

    def test_el_admin_de_facultad_tiene_una_solicitud_pendiente(self):
        self.load()

        [pending] = client_for('decano@prueba.cl').get('/api/exceptions/my-faculty/requests/').json()

        self.assertEqual(pending['status'], 'pending')
        self.assertEqual((pending['previous_value'], pending['proposed_value']), ('3.8', '4.5'))
        self.assertTrue(pending['section']['record_closed'])

    def test_el_profesor_ve_la_pendiente_y_la_rechazada_con_quien_la_resolvio(self):
        self.load()
        section = Section.objects.get(course__code='ICC1001', academic_period__year=2026, academic_period__term='10')

        response = client_for('profesor@prueba.cl').get(f'/api/exceptions/my-sections/{section.pk}/requests/')

        self.assertEqual(response.status_code, 200)
        by_status = {request['status']: request for request in response.json()}
        self.assertEqual(set(by_status), {'pending', 'rejected'})
        self.assertEqual(by_status['rejected']['reviewed_by']['full_name'], 'Roberto Salinas Campos')
        self.assertTrue(by_status['rejected']['rejection_reason'])

    def test_cada_solicitud_parte_del_valor_actual_de_su_nota(self):
        self.load()

        for exception_request in ExceptionRequest.objects.all():
            self.assertEqual(exception_request.previous_value, exception_request.grade.value)

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(ExceptionRequest.objects.count(), 2)
