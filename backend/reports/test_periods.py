from datetime import date

from django.test import TestCase

from academics.models import AcademicPeriod
from institutions.models import University

from .periods import default_period
from .tests import create_period


class DefaultPeriodTests(TestCase):
    """El período que un reporte muestra por defecto: el activo más cercano a hoy (punto 17, E10-05)."""

    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        # `create_period` de reports: del 1 de marzo al 15 de julio de cada año.
        self.period_2024 = create_period(self.prueba, year=2024)
        self.period_2026 = create_period(self.prueba, year=2026)

    def periods(self):
        return AcademicPeriod.objects.filter(university=self.prueba)

    def test_sin_periodos_no_hay_uno_por_defecto(self):
        self.assertIsNone(default_period([]))

    def test_gana_el_periodo_que_contiene_hoy(self):
        self.assertEqual(default_period(self.periods(), today=date(2026, 5, 1)), self.period_2026)

    def test_si_ninguno_contiene_hoy_gana_el_que_empieza_mas_cerca(self):
        # Del 1 de diciembre de 2025 al inicio de 2026-20 hay 90 días; el de 2024 terminó hace más de un año.
        self.assertEqual(default_period(self.periods(), today=date(2025, 12, 1)), self.period_2026)

    def test_gana_el_que_termino_mas_cerca_si_es_el_mas_proximo(self):
        # El 1 de septiembre de 2026 2026-20 terminó hace 48 días y el siguiente empezaría en 2027.
        create_period(self.prueba, year=2027)
        self.assertEqual(default_period(self.periods(), today=date(2026, 9, 1)), self.period_2026)

    def test_ignora_los_periodos_desactivados(self):
        AcademicPeriod.objects.filter(pk=self.period_2026.pk).update(is_active=False)

        self.assertEqual(default_period(self.periods(), today=date(2026, 5, 1)), self.period_2024)

    def test_si_ninguno_esta_activo_no_hay_uno_por_defecto(self):
        self.periods().update(is_active=False)

        self.assertIsNone(default_period(self.periods(), today=date(2026, 5, 1)))

    def test_con_la_misma_distancia_gana_el_mas_reciente(self):
        # El mismo año, los dos semestres tienen las mismas fechas en estos datos de prueba.
        second = AcademicPeriod.objects.get(university=self.prueba, year=2026, term=AcademicPeriod.Term.SECOND)
        first = create_period(self.prueba, year=2026, term=AcademicPeriod.Term.FIRST)

        self.assertEqual(default_period([first, second], today=date(2026, 5, 1)), second)
