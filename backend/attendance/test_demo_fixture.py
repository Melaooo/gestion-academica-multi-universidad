from datetime import date
from unittest import mock

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from academics.models import Section
from accounts.models import User

from .models import AttendanceEvent, AttendanceRecord, ClassSession


# Los datos de prueba son del segundo semestre de 2026. Se fija el día de la demo para que el acta
# de 2026-20 siga abierta y la de 2026-10 cerrada, sin importar cuándo corran las pruebas.
DEMO_DAY = date(2026, 11, 17)


class DemoFixtureTests(TestCase):
    """Datos de prueba de la Épica 5: clases registradas, una marca corregida y un alumno bajo el mínimo."""

    def setUp(self):
        patcher = mock.patch('django.utils.timezone.localdate', return_value=DEMO_DAY)
        patcher.start()
        self.addCleanup(patcher.stop)

    def load(self):
        call_command('loaddata', 'demo', verbosity=0)

    def test_el_resumen_deja_a_un_solo_alumno_bajo_el_70_por_ciento(self):
        self.load()
        client = APIClient()
        client.force_login(User.objects.get(email='profesor@prueba.cl'))
        section = Section.objects.get(course__code='ICC1001', academic_period__year=2026, academic_period__term='20')

        summary = client.get(f'/api/attendance/sections/{section.pk}/summary/').json()

        self.assertEqual(summary['classes'], 6)
        self.assertEqual(
            {row['student']['email']: row['percentage'] for row in summary['students']},
            {'alumno@prueba.cl': 83, 'alumno2@prueba.cl': 83, 'alumno3@prueba.cl': 33},
        )

    def test_trae_una_marca_corregida_con_su_marca_anterior(self):
        self.load()

        [event] = AttendanceEvent.objects.all()
        self.assertEqual((event.previous_status, event.new_status), ('absent', 'excused'))
        self.assertEqual(event.record.status, 'excused')
        self.assertEqual(event.record.enrollment.student.email, 'alumno2@prueba.cl')

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(ClassSession.objects.count(), 17)
        self.assertEqual(AttendanceRecord.objects.count(), 36)
        self.assertEqual(AttendanceEvent.objects.count(), 1)
