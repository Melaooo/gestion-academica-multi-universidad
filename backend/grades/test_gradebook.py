from decimal import Decimal

from django.test import SimpleTestCase, TestCase

from academics.models import Enrollment, Section
from accounts.models import Role

from .models import Evaluation, Grade
from .services import compute_average
from .test_grades import GradesScenario

GRADEBOOK_URL = '/api/grades/my-sections/{}/gradebook/'
MY_GRADES_URL = '/api/grades/my-grades/'


class ComputeAverageTests(SimpleTestCase):
    """El promedio es ponderado y se calcula sobre lo ya evaluado."""

    def evaluations(self, *weights):
        return [Evaluation(pk=i + 1, name=f'E{i + 1}', weight=weight) for i, weight in enumerate(weights)]

    def test_promedia_con_las_ponderaciones(self):
        evaluations = self.evaluations(Decimal(30), Decimal(70))

        average, evaluated = compute_average(evaluations, {1: Decimal('4.0'), 2: Decimal('6.0')})

        self.assertEqual((average, evaluated), (Decimal('5.40'), Decimal(100)))

    def test_con_notas_a_medias_promedia_sobre_lo_evaluado(self):
        evaluations = self.evaluations(Decimal(30), Decimal(70))

        average, evaluated = compute_average(evaluations, {1: Decimal('4.0')})

        self.assertEqual((average, evaluated), (Decimal('4.00'), Decimal(30)))

    def test_redondea_a_dos_decimales_hacia_arriba(self):
        evaluations = self.evaluations(Decimal(50), Decimal(50))

        average, _ = compute_average(evaluations, {1: Decimal('5.0'), 2: Decimal('5.1')})

        self.assertEqual(average, Decimal('5.05'))

    def test_sin_notas_no_hay_promedio(self):
        self.assertEqual(compute_average(self.evaluations(Decimal(100)), {}), (None, Decimal(0)))

    def test_ponderaciones_que_no_suman_cien_no_dan_promedio(self):
        evaluations = self.evaluations(Decimal(30), Decimal(50))

        average, evaluated = compute_average(evaluations, {1: Decimal('4.0'), 2: Decimal('6.0')})

        self.assertEqual((average, evaluated), (None, Decimal(80)))

    def test_solo_notas_con_ponderacion_cero_no_dan_promedio(self):
        evaluations = self.evaluations(Decimal(0), Decimal(100))

        self.assertEqual(compute_average(evaluations, {1: Decimal('5.0')}), (None, Decimal(0)))

    def test_una_evaluacion_sin_ponderacion_no_entra(self):
        evaluations = self.evaluations(Decimal(100), None)

        average, evaluated = compute_average(evaluations, {1: Decimal('5.0'), 2: Decimal('1.0')})

        self.assertEqual((average, evaluated), (Decimal('5.00'), Decimal(100)))


class WeightedScenario(GradesScenario):
    """La escena de notas con las dos evaluaciones ponderadas 40 % y 60 %."""

    def setUp(self):
        super().setUp()
        Evaluation.objects.filter(pk=self.control.pk).update(weight=40)
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=60)


class GradebookApiTests(WeightedScenario, TestCase):
    """Consultar el libro de notas (E6-07)."""

    def book(self, section=None):
        return self.client.get(GRADEBOOK_URL.format((section or self.section).pk))

    def row(self, email, section=None):
        return next(row for row in self.book(section).json()['students'] if row['student']['email'] == email)

    def test_muestra_alumnos_evaluaciones_notas_oficiales_y_promedios(self):
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(self.ana_enrollment, 6.0, evaluation=self.examen)

        body = self.book().json()

        self.assertEqual([e['name'] for e in body['evaluations']], ['Control 1', 'Examen'])
        self.assertEqual(body['weights'], {'total': '100.00', 'valid': True})
        self.assertEqual([s['student']['email'] for s in body['students']], ['ana@prueba.cl', 'beto@prueba.cl'])
        ana = self.row('ana@prueba.cl')
        self.assertEqual(ana['grades'][str(self.control.pk)]['value'], '5.0')
        self.assertEqual(ana['grades'][str(self.examen.pk)]['status'], 'official')
        self.assertEqual((ana['average'], ana['evaluated_weight']), ('5.60', '100.00'))

    def test_un_alumno_sin_notas_aparece_sin_promedio(self):
        beto = self.row('beto@prueba.cl')

        self.assertEqual((beto['grades'], beto['average'], beto['evaluated_weight']), ({}, None, '0'))

    def test_distingue_las_notas_pendientes_y_no_las_cuenta_en_el_promedio(self):
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(self.ana_enrollment, 2.0, Grade.Status.PENDING, evaluation=self.examen, by=self.ayudante)

        ana = self.row('ana@prueba.cl')

        self.assertEqual(ana['grades'][str(self.examen.pk)]['status'], 'pending')
        self.assertEqual(ana['grades'][str(self.examen.pk)]['value'], '2.0')
        self.assertEqual((ana['average'], ana['evaluated_weight']), ('5.00', '40.00'))

    def test_las_pendientes_cuentan_una_vez_aprobadas(self):
        pendiente = self.grade(self.ana_enrollment, 2.0, Grade.Status.PENDING, by=self.ayudante)
        self.assertIsNone(self.row('ana@prueba.cl')['average'])

        self.client.post(f'/api/grades/my-sections/{self.section.pk}/pending-grades/{pendiente.pk}/approve/')

        self.assertEqual(self.row('ana@prueba.cl')['average'], '2.00')

    def test_las_rechazadas_se_distinguen_y_no_cuentan(self):
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(self.ana_enrollment, 1.0, Grade.Status.REJECTED, evaluation=self.examen, by=self.ayudante)

        ana = self.row('ana@prueba.cl')

        self.assertEqual(ana['grades'][str(self.examen.pk)]['status'], 'rejected')
        self.assertEqual(ana['average'], '5.00')

    def test_sin_ponderaciones_validas_no_hay_promedio(self):
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=None)
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)

        body = self.book().json()

        self.assertEqual(body['weights'], {'total': '40.00', 'valid': False})
        self.assertIsNone(self.row('ana@prueba.cl')['average'])

    def test_al_cambiar_una_ponderacion_cambian_los_promedios(self):
        self.grade(self.ana_enrollment, 4.0, evaluation=self.control)
        self.grade(self.ana_enrollment, 6.0, evaluation=self.examen)
        self.assertEqual(self.row('ana@prueba.cl')['average'], '5.20')

        self.client.put(
            f'/api/grades/my-sections/{self.section.pk}/weights/',
            {'weights': [{'evaluation': self.control.pk, 'weight': 70}, {'evaluation': self.examen.pk, 'weight': 30}]},
            format='json',
        )

        self.assertEqual(self.row('ana@prueba.cl')['average'], '4.60')

    def test_no_incluye_a_los_alumnos_desinscritos(self):
        Enrollment.objects.filter(pk=self.beto_enrollment.pk).update(is_active=False)

        self.assertEqual([s['student']['email'] for s in self.book().json()['students']], ['ana@prueba.cl'])

    def test_no_mezcla_las_notas_de_otra_seccion(self):
        otra = self.new_section(2, self.profe)
        enrollment = Enrollment.objects.create(section=otra, student=self.ana)
        evaluation = Evaluation.objects.create(section=otra, name='Control 1', weight=100)
        self.grade(enrollment, 7.0, evaluation=evaluation)

        self.assertEqual(self.row('ana@prueba.cl')['grades'], {})
        self.assertEqual(self.row('ana@prueba.cl', otra)['average'], '7.00')

    def test_incluye_los_datos_de_la_seccion_y_la_escala(self):
        body = self.book().json()

        self.assertEqual(body['section']['id'], self.section.pk)
        self.assertEqual(body['scale'], {'min': '1.0', 'max': '7.0'})

    def test_una_seccion_sin_alumnos_ni_evaluaciones_responde_vacio(self):
        vacia = self.new_section(2, self.profe)

        body = self.book(vacia).json()

        self.assertEqual((body['students'], body['evaluations']), ([], []))

    def test_una_seccion_desactivada_se_sigue_consultando(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        self.assertEqual(self.book().status_code, 200)

    def test_no_consulta_el_libro_de_una_seccion_que_no_tiene_asignada(self):
        otro = self.registered('otro', Role.PROFESSOR)
        ajena = self.new_section(2, otro)

        self.assertEqual(self.book(ajena).status_code, 404)

    def test_el_alumno_y_el_ayudante_no_consultan_el_libro(self):
        for user in (self.ana, self.ayudante):
            self.client.force_login(user)

            self.assertEqual(self.book().status_code, 403)

    def test_sin_sesion_no_hay_libro(self):
        self.client.logout()

        self.assertIn(self.book().status_code, (401, 403))


class MyGradesApiTests(WeightedScenario, TestCase):
    """Consultar mis notas (E6-12)."""

    def setUp(self):
        super().setUp()
        self.client.force_login(self.ana)

    def mine(self):
        return self.client.get(MY_GRADES_URL)

    def only_section(self):
        sections = self.mine().json()['sections']
        self.assertEqual(len(sections), 1)
        return sections[0]

    def test_el_alumno_ve_sus_notas_oficiales_por_evaluacion_y_su_promedio(self):
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(self.ana_enrollment, 6.0, evaluation=self.examen)

        section = self.only_section()

        self.assertEqual(section['section']['id'], self.section.pk)
        self.assertEqual(section['section']['course']['code'], 'ICC4204')
        self.assertEqual([(e['name'], e['weight'], e['grade']) for e in section['evaluations']], [
            ('Control 1', '40.00', '5.0'),
            ('Examen', '60.00', '6.0'),
        ])
        self.assertEqual((section['average'], section['evaluated_weight']), ('5.60', '100.00'))
        self.assertEqual(section['weights'], {'total': '100.00', 'valid': True})
        self.assertEqual(self.mine().json()['scale'], {'min': '1.0', 'max': '7.0'})

    def test_las_evaluaciones_sin_nota_aparecen_vacias(self):
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)

        section = self.only_section()

        self.assertEqual([e['grade'] for e in section['evaluations']], ['5.0', None])
        self.assertEqual((section['average'], section['evaluated_weight']), ('5.00', '40.00'))

    def test_no_muestra_las_notas_pendientes_ni_las_rechazadas(self):
        self.grade(self.ana_enrollment, 2.0, Grade.Status.PENDING, evaluation=self.control, by=self.ayudante)
        self.grade(self.ana_enrollment, 1.0, Grade.Status.REJECTED, evaluation=self.examen, by=self.ayudante)

        section = self.only_section()

        self.assertEqual([e['grade'] for e in section['evaluations']], [None, None])
        self.assertIsNone(section['average'])
        self.assertNotIn('2.0', str(self.mine().json()))

    def test_una_nota_aprobada_pasa_a_verse(self):
        pendiente = self.grade(self.ana_enrollment, 6.5, Grade.Status.PENDING, by=self.ayudante)
        self.assertEqual(self.only_section()['evaluations'][0]['grade'], None)

        self.client.force_login(self.profe)
        self.client.post(f'/api/grades/my-sections/{self.section.pk}/pending-grades/{pendiente.pk}/approve/')
        self.client.force_login(self.ana)

        self.assertEqual(self.only_section()['evaluations'][0]['grade'], '6.5')

    def test_no_muestra_las_notas_de_otros_alumnos(self):
        self.grade(self.beto_enrollment, 7.0, evaluation=self.control)

        section = self.only_section()

        self.assertEqual([e['grade'] for e in section['evaluations']], [None, None])
        self.assertNotIn('beto', str(self.mine().json()))

    def test_el_promedio_se_actualiza_al_cambiar_las_ponderaciones(self):
        self.grade(self.ana_enrollment, 4.0, evaluation=self.control)
        self.grade(self.ana_enrollment, 6.0, evaluation=self.examen)
        self.assertEqual(self.only_section()['average'], '5.20')

        Evaluation.objects.filter(pk=self.control.pk).update(weight=70)
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=30)

        self.assertEqual(self.only_section()['average'], '4.60')

    def test_sin_ponderaciones_validas_muestra_las_notas_pero_no_el_promedio(self):
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=None)
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)

        section = self.only_section()

        self.assertEqual(section['evaluations'][0]['grade'], '5.0')
        self.assertIsNone(section['average'])
        self.assertFalse(section['weights']['valid'])

    def test_lista_todas_las_secciones_donde_esta_inscrito(self):
        otra = self.new_section(2, self.profe)
        Enrollment.objects.create(section=otra, student=self.ana)
        Enrollment.objects.create(section=self.new_section(3, self.profe), student=self.beto)

        sections = self.mine().json()['sections']

        self.assertEqual(sorted(s['section']['number'] for s in sections), [1, 2])

    def test_no_incluye_secciones_de_las_que_se_desinscribio(self):
        Enrollment.objects.filter(pk=self.ana_enrollment.pk).update(is_active=False)

        self.assertEqual(self.mine().json()['sections'], [])

    def test_un_alumno_sin_inscripciones_recibe_una_lista_vacia(self):
        self.client.force_login(self.registered('carla', Role.STUDENT))

        self.assertEqual(self.mine().json()['sections'], [])

    def test_el_profesor_y_el_ayudante_no_usan_la_ruta_del_alumno(self):
        for user in (self.profe, self.ayudante):
            self.client.force_login(user)

            self.assertEqual(self.mine().status_code, 403)

    def test_sin_sesion_no_hay_notas(self):
        self.client.logout()

        self.assertIn(self.mine().status_code, (401, 403))
