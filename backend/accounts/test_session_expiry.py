from datetime import timedelta
from unittest import mock

from django.conf import settings
from django.utils import timezone

from .tests import InstitutionalSessionTestCase

CHANGE_PASSWORD_URL = '/api/accounts/password/'


class SessionExpiryTests(InstitutionalSessionTestCase):
    """Entrega 3, sección 4.2: la sesión vence tras 15 minutos sin actividad."""

    def setUp(self):
        super().setUp()
        self.start = timezone.now()
        with self.at(0):
            self.assertEqual(self.login().status_code, 200)

    def at(self, minutes):
        # Adelanta el reloj de Django, que es el que usan las sesiones para vencer.
        return mock.patch('django.utils.timezone.now', return_value=self.start + timedelta(minutes=minutes))

    def test_la_cookie_de_sesion_dura_15_minutos(self):
        response = self.client.get('/api/accounts/session/')

        self.assertEqual(int(response.cookies[settings.SESSION_COOKIE_NAME]['max-age']), 15 * 60)

    def test_vence_despues_de_15_minutos_sin_actividad(self):
        with self.at(16):
            self.assertFalse(self.session()['authenticated'])
            response = self.client.post(CHANGE_PASSWORD_URL, {}, format='json', **self.csrf_header())

        self.assertEqual(response.status_code, 403)

    def test_cada_solicitud_vuelve_a_contar_los_15_minutos(self):
        with self.at(10):
            self.assertTrue(self.session()['authenticated'])
        # Sin la solicitud anterior, habría vencido en el minuto 15.
        with self.at(20):
            self.assertTrue(self.session()['authenticated'])
        with self.at(36):
            self.assertFalse(self.session()['authenticated'])
