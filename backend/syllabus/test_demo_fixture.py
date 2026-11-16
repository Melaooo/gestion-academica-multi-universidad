from datetime import date
from unittest import mock

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User

from .models import CourseSyllabus, ProposalStatus, ScheduleEntry, SectionStructure, StructureUnit


# Los datos de prueba son del segundo semestre de 2026. Se fija el día de la demo para que el acta
# de 2026-20 siga abierta y la de 2026-10 cerrada, sin importar cuándo corran las pruebas.
DEMO_DAY = date(2026, 11, 17)


class DemoFixtureTests(TestCase):
    """Datos de prueba de la Épica 3: syllabus y estructuras vigentes y por aprobar."""

    def setUp(self):
        patcher = mock.patch('django.utils.timezone.localdate', return_value=DEMO_DAY)
        patcher.start()
        self.addCleanup(patcher.stop)

    def load(self):
        call_command('loaddata', 'demo', verbosity=0)

    def test_carga_un_syllabus_vigente_redactado_y_otro_en_pdf(self):
        self.load()

        written = CourseSyllabus.objects.get(course__code='ICC1001', status=ProposalStatus.APPROVED)
        self.assertIn('## Objetivos', written.content)
        self.assertIsNone(written.pdf_size)
        in_pdf = CourseSyllabus.objects.get(course__code='ICC2002', status=ProposalStatus.APPROVED)
        self.assertEqual(in_pdf.content, '')
        self.assertTrue(bytes(in_pdf.pdf).startswith(b'%PDF-'))
        self.assertEqual(in_pdf.pdf_size, len(bytes(in_pdf.pdf)))

    def test_el_admin_de_carrera_tiene_un_syllabus_y_una_estructura_por_aprobar(self):
        self.load()
        client = APIClient()
        client.force_login(User.objects.get(email='jefe@prueba.cl'))

        syllabi = client.get('/api/syllabus/syllabi/').json()
        structures = client.get('/api/syllabus/structures/').json()

        self.assertEqual([s['course']['code'] for s in syllabi if s['status'] == 'in_review'], ['ICC3003'])
        self.assertEqual([s['section']['course']['code'] for s in structures if s['status'] == 'in_review'], ['ICC3003'])

    def test_la_estructura_vigente_tiene_unidades_y_cronograma(self):
        self.load()

        structure = SectionStructure.objects.get(section__course__code='ICC1001', status=ProposalStatus.APPROVED)
        self.assertEqual(structure.units.count(), 3)
        self.assertEqual(structure.schedule.count(), 5)

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(CourseSyllabus.objects.count(), 4)
        self.assertEqual(SectionStructure.objects.count(), 2)
        self.assertEqual(StructureUnit.objects.count(), 5)
        self.assertEqual(ScheduleEntry.objects.count(), 8)
