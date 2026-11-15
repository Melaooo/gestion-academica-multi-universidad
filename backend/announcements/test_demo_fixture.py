from datetime import date
from unittest import mock

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User

from .models import Announcement


# Los datos de prueba son del segundo semestre de 2026. Se fija el día de la demo para que el acta
# de 2026-20 siga abierta y la de 2026-10 cerrada, sin importar cuándo corran las pruebas.
DEMO_DAY = date(2026, 11, 17)


class DemoFixtureTests(TestCase):
    """Datos de prueba de la Épica 8: anuncios de las secciones de 2026-20, uno de ellos editado."""

    def setUp(self):
        patcher = mock.patch('django.utils.timezone.localdate', return_value=DEMO_DAY)
        patcher.start()
        self.addCleanup(patcher.stop)

    def load(self):
        call_command('loaddata', 'demo', verbosity=0)

    def test_el_alumno_ve_los_anuncios_de_sus_secciones_del_mas_nuevo_al_mas_antiguo(self):
        self.load()
        client = APIClient()
        client.force_login(User.objects.get(email='alumno@prueba.cl'))

        announcements = client.get('/api/announcements/my-announcements/').json()

        self.assertEqual(
            [announcement['title'] for announcement in announcements],
            ['Entrega del proyecto final', 'Cambio de sala para el Control 2', 'Bienvenida al curso'],
        )

    def test_uno_de_los_anuncios_esta_editado(self):
        self.load()

        self.assertEqual(
            list(Announcement.objects.filter(updated_at__isnull=False).values_list('title', flat=True)),
            ['Cambio de sala para el Control 2'],
        )

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(Announcement.objects.count(), 3)
