from datetime import date
from unittest import mock

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from academics.models import Section
from accounts.models import User

from .models import Material, MaterialEvent


# Los datos de prueba son del segundo semestre de 2026. Se fija el día de la demo para que el acta
# de 2026-20 siga abierta y la de 2026-10 cerrada, sin importar cuándo corran las pruebas.
DEMO_DAY = date(2026, 11, 17)


class DemoFixtureTests(TestCase):
    """Datos de prueba de la Épica 4: material publicado, también en una sección anterior (E9-05)."""

    def setUp(self):
        patcher = mock.patch('django.utils.timezone.localdate', return_value=DEMO_DAY)
        patcher.start()
        self.addCleanup(patcher.stop)

    def load(self):
        call_command('loaddata', 'demo', verbosity=0)

    def student_client(self):
        client = APIClient()
        client.force_login(User.objects.get(email='alumno@prueba.cl'))
        return client

    def section(self, term):
        return Section.objects.get(course__code='ICC1001', academic_period__year=2026, academic_period__term=term)

    def test_el_alumno_ve_y_descarga_el_material_de_su_seccion(self):
        self.load()
        client = self.student_client()

        materials = client.get(f'/api/materials/sections/{self.section("20").pk}/').json()['materials']
        self.assertEqual(
            [material['name'] for material in materials],
            ['Guía de ejercicios 1.pdf', 'Clase 1 - Introducción a Python.pdf'],
        )
        response = client.get(materials[0]['url'])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertTrue(b''.join(response.streaming_content if response.streaming else [response.content]).startswith(b'%PDF-'))

    def test_el_alumno_ve_el_material_de_una_seccion_anterior(self):
        self.load()

        materials = self.student_client().get(f'/api/materials/sections/{self.section("10").pk}/').json()['materials']

        self.assertEqual([material['name'] for material in materials], ['Apuntes del semestre.pdf'])

    def test_cada_material_tiene_su_evento_de_publicacion_con_el_tamano_del_archivo(self):
        self.load()

        for material in Material.objects.all():
            self.assertEqual(material.size, len(bytes(material.content)))
            self.assertTrue(material.events.filter(action='uploaded', size=material.size).exists())

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(Material.objects.count(), 4)
        self.assertEqual(MaterialEvent.objects.count(), 4)
