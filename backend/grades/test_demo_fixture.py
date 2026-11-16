from datetime import date
from unittest import mock

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from academics.models import Section
from accounts.models import User

from .models import Evaluation, Grade, GradeChange


# Los datos de prueba son del segundo semestre de 2026. Se fija el día de la demo para que el acta
# de 2026-20 siga abierta y la de 2026-10 cerrada, sin importar cuándo corran las pruebas.
DEMO_DAY = date(2026, 11, 17)


def client_for(email):
    client = APIClient()
    client.force_login(User.objects.get(email=email))
    return client


class DemoFixtureTests(TestCase):
    """
    Datos de prueba de la Épica 6 y del historial de cambios (E7-01): notas oficiales, pendientes y
    rechazadas en 2026-20, el acta cerrada de 2026-10 con su nota final, y lo que usan los reportes.
    """

    def setUp(self):
        patcher = mock.patch('django.utils.timezone.localdate', return_value=DEMO_DAY)
        patcher.start()
        self.addCleanup(patcher.stop)

    def load(self):
        call_command('loaddata', 'demo', verbosity=0)

    def section(self, term='20'):
        return Section.objects.get(course__code='ICC1001', academic_period__year=2026, academic_period__term=term)

    def test_las_ponderaciones_de_cada_seccion_suman_100(self):
        self.load()

        for section in Section.objects.filter(evaluations__isnull=False).distinct():
            self.assertEqual(sum(evaluation.weight for evaluation in section.evaluations.all()), 100, section)

    def test_el_alumno_ve_su_promedio_a_la_fecha(self):
        self.load()

        sections = client_for('alumno@prueba.cl').get('/api/grades/my-grades/').json()['sections']
        icc1001 = next(s for s in sections if s['section']['id'] == self.section().pk)

        self.assertEqual((icc1001['average'], icc1001['evaluated_weight']), ('6.17', '60.00'))

    def test_el_profesor_tiene_una_nota_del_ayudante_por_validar(self):
        self.load()

        pending = client_for('profesor@prueba.cl').get(f'/api/grades/my-sections/{self.section().pk}/pending-grades/')

        [grade] = pending.json()['pending']
        self.assertEqual((grade['entered_by']['email'], grade['value']), ('ayudante@prueba.cl', '3.9'))
        self.assertTrue(Grade.objects.filter(status=Grade.Status.REJECTED, entered_by__email='corrector@prueba.cl').exists())

    def test_el_historial_trae_la_nota_final_del_acta_cerrada(self):
        self.load()

        [period] = client_for('alumno@prueba.cl').get('/api/academics/my-history/').json()
        [section] = period['sections']

        self.assertEqual(period['period']['code'], '2026-10')
        self.assertEqual((section['final_average'], section['passed']), ('4.37', True))

    def test_el_admin_de_facultad_ve_el_cambio_de_una_nota_oficial_con_su_motivo(self):
        self.load()

        changes = client_for('decano@prueba.cl').get(f'/api/grades/records/{self.section().pk}/changes/').json()['changes']

        [change] = changes
        self.assertEqual((change['previous_value'], change['new_value']), ('4.8', '5.1'))
        self.assertTrue(change['reason'])

    def test_los_reportes_comparan_dos_facultades_y_tres_profesores(self):
        self.load()

        faculties = client_for('admin@prueba.cl').get('/api/reports/university/faculties/performance/').json()['faculties']
        professors = client_for('directorio@example.com').get('/api/reports/professors/').json()

        self.assertEqual(
            {row['faculty']['name'] for row in faculties}, {'Facultad de Ingeniería', 'Facultad de Ciencias Sociales'}
        )
        self.assertTrue(all(row['summary']['average']['value'] for row in faculties))
        self.assertEqual(
            {row['professor']['email'] for row in professors if row['university']['name'] == 'Universidad de Prueba'},
            {'profesor@prueba.cl', 'profesor2@prueba.cl', 'profesor3@prueba.cl'},
        )

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(Evaluation.objects.count(), 18)
        self.assertEqual(Grade.objects.count(), 27)
        self.assertEqual(GradeChange.objects.count(), 1)
