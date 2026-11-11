from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase

from academics.models import Section
from academics.views import SECTION_INACTIVE
from accounts.models import Role
from institutions.models import University

from .models import EVALUATION_NAME_TAKEN, Evaluation
from .serializers import WEIGHT_NEEDS_ONE
from .testing import GradesApiMixin


def evaluations_url(section):
    return f'/api/grades/my-sections/{section.pk}/evaluations/'


def evaluation_url(section, evaluation):
    return f'/api/grades/my-sections/{section.pk}/evaluations/{evaluation.pk}/'


def weights_url(section):
    return f'/api/grades/my-sections/{section.pk}/weights/'


class EvaluationsApiTests(GradesApiMixin, TestCase):
    """Crear (E6-01), consultar (E6-02), editar (E6-03) y eliminar (E6-04) evaluaciones de una sección."""

    def new_evaluation(self, name='Control 1', section=None, **fields):
        return Evaluation.objects.create(section=section or self.section, name=name, **fields)

    def names(self, section=None):
        return [item['name'] for item in self.client.get(evaluations_url(section or self.section)).json()['evaluations']]

    # E6-01 · Crear evaluación

    def test_el_profesor_crea_una_evaluacion_en_su_seccion(self):
        response = self.client.post(evaluations_url(self.section), {'name': 'Control 1', 'date': '2026-09-15'})

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.json(), {'id': Evaluation.objects.get().pk, 'name': 'Control 1', 'date': '2026-09-15', 'weight': None}
        )
        self.assertEqual(Evaluation.objects.get().section, self.section)

    def test_la_fecha_es_opcional(self):
        response = self.client.post(evaluations_url(self.section), {'name': 'Examen'})

        self.assertEqual(response.status_code, 201)
        self.assertIsNone(response.json()['date'])

    def test_el_nombre_se_guarda_sin_espacios_sobrantes(self):
        self.client.post(evaluations_url(self.section), {'name': '  Control 1  '})

        self.assertEqual(Evaluation.objects.get().name, 'Control 1')

    def test_el_nombre_es_obligatorio(self):
        for payload in ({}, {'name': ''}, {'name': '   '}):
            response = self.client.post(evaluations_url(self.section), payload)

            self.assertEqual(response.status_code, 400)
            self.assertIn('name', response.json())
        self.assertFalse(Evaluation.objects.exists())

    def test_la_fecha_debe_ser_valida(self):
        response = self.client.post(evaluations_url(self.section), {'name': 'Control 1', 'date': '15 de septiembre'})

        self.assertEqual(response.status_code, 400)
        self.assertIn('date', response.json())

    def test_el_nombre_no_se_repite_en_la_seccion_sin_distinguir_mayusculas(self):
        self.new_evaluation('Control 1')

        response = self.client.post(evaluations_url(self.section), {'name': 'CONTROL 1'})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['name'], [EVALUATION_NAME_TAKEN])
        self.assertEqual(Evaluation.objects.count(), 1)

    def test_otra_seccion_puede_repetir_el_nombre(self):
        other = self.new_section(2, self.profe)
        self.new_evaluation('Control 1', other)

        response = self.client.post(evaluations_url(self.section), {'name': 'Control 1'})

        self.assertEqual(response.status_code, 201)

    def test_la_restriccion_de_la_base_impide_repetir_el_nombre(self):
        self.new_evaluation('Control 1')

        with self.assertRaises(IntegrityError), transaction.atomic():
            self.new_evaluation('control 1')

    def test_no_se_crea_una_evaluacion_en_una_seccion_ajena(self):
        otro = self.registered('otro', Role.PROFESSOR)
        ajena = self.new_section(2, otro)

        response = self.client.post(evaluations_url(ajena), {'name': 'Control 1'})

        self.assertEqual(response.status_code, 404)
        self.assertFalse(Evaluation.objects.exists())

    def test_una_seccion_sin_profesor_responde_como_ajena(self):
        sin_profesor = self.new_section(2)

        self.assertEqual(self.client.post(evaluations_url(sin_profesor), {'name': 'Control 1'}).status_code, 404)

    def test_no_se_crea_en_una_seccion_desactivada(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.client.post(evaluations_url(self.section), {'name': 'Control 1'})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['detail'], SECTION_INACTIVE)

    def test_el_alumno_no_puede_crear_evaluaciones(self):
        self.client.force_login(self.registered('ana', Role.STUDENT))

        self.assertEqual(self.client.post(evaluations_url(self.section), {'name': 'Control 1'}).status_code, 403)

    def test_sin_sesion_no_se_puede_crear(self):
        self.client.logout()

        self.assertIn(self.client.post(evaluations_url(self.section), {'name': 'Control 1'}).status_code, (401, 403))

    # E6-02 · Consultar evaluaciones

    def test_una_evaluacion_creada_aparece_al_consultar_la_estructura(self):
        self.client.post(evaluations_url(self.section), {'name': 'Control 1'})
        self.client.post(evaluations_url(self.section), {'name': 'Examen'})

        self.assertEqual(self.names(), ['Control 1', 'Examen'])

    def test_la_consulta_trae_los_datos_de_la_seccion_y_las_ponderaciones(self):
        self.new_evaluation('Control 1', weight=40)

        body = self.client.get(evaluations_url(self.section)).json()

        self.assertEqual(
            body['section'],
            {
                'id': self.section.pk,
                'number': 1,
                'is_active': True,
                'record_closed': False,
                'course': {'code': 'ICC4204', 'name': self.course.name},
                'period': {'code': '2026-20'},
            },
        )
        self.assertEqual(body['evaluations'][0]['weight'], '40.00')
        self.assertEqual(body['weights'], {'total': '40.00', 'valid': False})

    def test_una_seccion_sin_evaluaciones_responde_una_lista_vacia(self):
        body = self.client.get(evaluations_url(self.section)).json()

        self.assertEqual(body['evaluations'], [])
        self.assertEqual(body['weights'], {'total': '0', 'valid': False})

    def test_no_muestra_las_evaluaciones_de_otra_seccion(self):
        otra = self.new_section(2, self.profe)
        self.new_evaluation('Control 1', otra)

        self.assertEqual(self.names(), [])

    def test_no_consulta_las_evaluaciones_de_una_seccion_ajena(self):
        otro = self.registered('otro', Role.PROFESSOR)
        ajena = self.new_section(2, otro)
        self.new_evaluation('Secreta', ajena)

        self.assertEqual(self.client.get(evaluations_url(ajena)).status_code, 404)

    def test_una_seccion_desactivada_se_sigue_consultando(self):
        self.new_evaluation('Control 1')
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.client.get(evaluations_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['section']['is_active'])

    def test_el_alumno_no_consulta_la_estructura_de_calificaciones_del_profesor(self):
        self.client.force_login(self.registered('ana', Role.STUDENT))

        self.assertEqual(self.client.get(evaluations_url(self.section)).status_code, 403)

    # E6-03 · Editar evaluación

    def test_el_profesor_edita_el_nombre_y_la_fecha(self):
        evaluation = self.new_evaluation('Control 1')

        response = self.client.patch(evaluation_url(self.section, evaluation), {'name': 'Control 2', 'date': '2026-10-01'})

        self.assertEqual(response.status_code, 200)
        evaluation.refresh_from_db()
        self.assertEqual((evaluation.name, str(evaluation.date)), ('Control 2', '2026-10-01'))

    def test_los_cambios_se_reflejan_al_volver_a_consultar(self):
        evaluation = self.new_evaluation('Control 1')
        self.client.patch(evaluation_url(self.section, evaluation), {'name': 'Control 2'})

        self.assertEqual(self.names(), ['Control 2'])

    def test_editar_la_fecha_conserva_el_nombre(self):
        evaluation = self.new_evaluation('Control 1')

        self.client.patch(evaluation_url(self.section, evaluation), {'date': '2026-10-01'})

        evaluation.refresh_from_db()
        self.assertEqual(evaluation.name, 'Control 1')

    def test_la_edicion_no_cambia_la_ponderacion(self):
        evaluation = self.new_evaluation('Control 1', weight=30)

        self.client.patch(evaluation_url(self.section, evaluation), {'name': 'Control 2', 'weight': '90'})

        evaluation.refresh_from_db()
        self.assertEqual(str(evaluation.weight), '30.00')

    def test_conservar_el_propio_nombre_al_editar_no_choca(self):
        evaluation = self.new_evaluation('Control 1')

        response = self.client.patch(evaluation_url(self.section, evaluation), {'name': 'control 1'})

        self.assertEqual(response.status_code, 200)

    def test_editar_no_permite_el_nombre_de_otra_evaluacion(self):
        self.new_evaluation('Examen')
        evaluation = self.new_evaluation('Control 1')

        response = self.client.patch(evaluation_url(self.section, evaluation), {'name': 'examen'})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['name'], [EVALUATION_NAME_TAKEN])

    def test_no_se_edita_una_evaluacion_de_otra_seccion(self):
        otro = self.registered('otro', Role.PROFESSOR)
        ajena = self.new_section(2, otro)
        evaluation = self.new_evaluation('Control 1', ajena)

        self.assertEqual(self.client.patch(evaluation_url(ajena, evaluation), {'name': 'X'}).status_code, 404)
        evaluation.refresh_from_db()
        self.assertEqual(evaluation.name, 'Control 1')

    def test_una_evaluacion_se_edita_solo_por_su_propia_seccion(self):
        otra = self.new_section(2, self.profe)
        evaluation = self.new_evaluation('Control 1', otra)

        self.assertEqual(self.client.patch(evaluation_url(self.section, evaluation), {'name': 'X'}).status_code, 404)

    def test_no_se_edita_en_una_seccion_desactivada(self):
        evaluation = self.new_evaluation('Control 1')
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.client.patch(evaluation_url(self.section, evaluation), {'name': 'Control 2'})

        self.assertEqual(response.status_code, 409)

    # E6-04 · Eliminar evaluación

    def test_el_profesor_elimina_una_evaluacion(self):
        evaluation = self.new_evaluation('Control 1')

        response = self.client.delete(evaluation_url(self.section, evaluation))

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Evaluation.objects.exists())

    def test_la_evaluacion_eliminada_deja_de_aparecer_en_la_estructura(self):
        evaluation = self.new_evaluation('Control 1')
        self.new_evaluation('Examen')

        self.client.delete(evaluation_url(self.section, evaluation))

        self.assertEqual(self.names(), ['Examen'])

    def test_eliminar_afecta_solo_a_la_evaluacion_seleccionada(self):
        evaluation = self.new_evaluation('Control 1')
        otra_seccion = self.new_section(2, self.profe)
        self.new_evaluation('Control 1', otra_seccion)
        self.new_evaluation('Examen')

        self.client.delete(evaluation_url(self.section, evaluation))

        self.assertEqual(sorted(Evaluation.objects.values_list('name', flat=True)), ['Control 1', 'Examen'])

    def test_no_elimina_evaluaciones_de_una_seccion_ajena(self):
        otro = self.registered('otro', Role.PROFESSOR)
        ajena = self.new_section(2, otro)
        evaluation = self.new_evaluation('Control 1', ajena)

        self.assertEqual(self.client.delete(evaluation_url(ajena, evaluation)).status_code, 404)
        self.assertTrue(Evaluation.objects.exists())

    def test_no_elimina_una_evaluacion_inexistente(self):
        evaluation = self.new_evaluation('Control 1')
        evaluation.delete()

        self.assertEqual(self.client.delete(evaluation_url(self.section, evaluation)).status_code, 404)

    def test_no_elimina_en_una_seccion_desactivada(self):
        evaluation = self.new_evaluation('Control 1')
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        self.assertEqual(self.client.delete(evaluation_url(self.section, evaluation)).status_code, 409)
        self.assertTrue(Evaluation.objects.exists())

    def test_el_alumno_no_puede_eliminar(self):
        evaluation = self.new_evaluation('Control 1')
        self.client.force_login(self.registered('ana', Role.STUDENT))

        self.assertEqual(self.client.delete(evaluation_url(self.section, evaluation)).status_code, 403)

    def test_una_seccion_con_evaluaciones_no_se_puede_borrar(self):
        self.new_evaluation('Control 1')

        with self.assertRaises(ProtectedError):
            self.section.delete()


class WeightsApiTests(GradesApiMixin, TestCase):
    """Definir ponderaciones (E6-05): deben sumar 100 % y se guardan todas o ninguna."""

    def setUp(self):
        super().setUp()
        self.control = Evaluation.objects.create(section=self.section, name='Control 1')
        self.tarea = Evaluation.objects.create(section=self.section, name='Tarea')
        self.examen = Evaluation.objects.create(section=self.section, name='Examen')

    def put(self, **weights):
        """`put(control=30, tarea=None, examen=70)`: envía todas las ponderaciones de la sección."""
        items = [
            {'evaluation': getattr(self, name).pk, 'weight': weight} for name, weight in weights.items()
        ]
        return self.client.put(weights_url(self.section), {'weights': items}, format='json')

    def stored(self):
        return {e.name: e.weight and str(e.weight) for e in Evaluation.objects.order_by('pk')}

    def test_guarda_las_ponderaciones_cuando_suman_cien(self):
        response = self.put(control=30, tarea=20, examen=50)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.stored(), {'Control 1': '30.00', 'Tarea': '20.00', 'Examen': '50.00'})

    def test_responde_la_estructura_con_las_ponderaciones_ya_validas(self):
        body = self.put(control=30, tarea=20, examen=50).json()

        self.assertEqual([e['weight'] for e in body['evaluations']], ['30.00', '20.00', '50.00'])
        self.assertEqual(body['weights'], {'total': '100.00', 'valid': True})

    def test_acepta_decimales(self):
        response = self.put(control=33.33, tarea=33.33, examen=33.34)

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['weights']['valid'])

    def test_una_evaluacion_sin_ponderacion_no_entra_al_promedio(self):
        response = self.put(control=40, tarea=None, examen=60)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.stored(), {'Control 1': '40.00', 'Tarea': None, 'Examen': '60.00'})

    def test_rechaza_ponderaciones_que_no_suman_cien(self):
        for control, tarea, examen in ((30, 20, 40), (40, 40, 40)):
            response = self.put(control=control, tarea=tarea, examen=examen)

            self.assertEqual(response.status_code, 400)
            self.assertIn('weights', response.json())
        self.assertEqual(self.stored(), {'Control 1': None, 'Tarea': None, 'Examen': None})

    def test_rechazar_conserva_las_ponderaciones_anteriores(self):
        self.put(control=30, tarea=20, examen=50)

        self.put(control=10, tarea=10, examen=10)

        self.assertEqual(self.stored(), {'Control 1': '30.00', 'Tarea': '20.00', 'Examen': '50.00'})

    def test_exige_al_menos_una_ponderacion(self):
        response = self.put(control=None, tarea=None, examen=None)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['weights'], [WEIGHT_NEEDS_ONE])

    def test_rechaza_ponderaciones_fuera_de_rango(self):
        for weight in (0, -10, 101):
            response = self.put(control=weight, tarea=None, examen=None)

            self.assertEqual(response.status_code, 400, weight)

    def test_exige_todas_las_evaluaciones_de_la_seccion(self):
        response = self.put(control=50, examen=50)

        self.assertEqual(response.status_code, 400)
        self.assertIn('Tarea', response.json()['weights'][0])

    def test_rechaza_una_evaluacion_repetida(self):
        items = [
            {'evaluation': self.control.pk, 'weight': 50},
            {'evaluation': self.control.pk, 'weight': 50},
            {'evaluation': self.tarea.pk, 'weight': None},
            {'evaluation': self.examen.pk, 'weight': None},
        ]

        self.assertEqual(self.client.put(weights_url(self.section), {'weights': items}, format='json').status_code, 400)

    def test_rechaza_una_evaluacion_de_otra_seccion(self):
        otra = self.new_section(2, self.profe)
        ajena = Evaluation.objects.create(section=otra, name='Ajena')
        items = [
            {'evaluation': self.control.pk, 'weight': 50},
            {'evaluation': self.tarea.pk, 'weight': None},
            {'evaluation': self.examen.pk, 'weight': 50},
            {'evaluation': ajena.pk, 'weight': None},
        ]

        self.assertEqual(self.client.put(weights_url(self.section), {'weights': items}, format='json').status_code, 400)

    def test_cambiar_una_ponderacion_actualiza_el_resumen(self):
        self.put(control=30, tarea=20, examen=50)

        body = self.put(control=50, tarea=20, examen=30).json()

        self.assertEqual([e['weight'] for e in body['evaluations']], ['50.00', '20.00', '30.00'])

    def test_eliminar_una_evaluacion_ponderada_invalida_las_ponderaciones(self):
        self.put(control=30, tarea=20, examen=50)

        self.client.delete(evaluation_url(self.section, self.tarea))

        body = self.client.get(evaluations_url(self.section)).json()
        self.assertEqual(body['weights'], {'total': '80.00', 'valid': False})

    def test_una_evaluacion_nueva_no_altera_las_ponderaciones_validas(self):
        self.put(control=30, tarea=20, examen=50)

        self.client.post(evaluations_url(self.section), {'name': 'Extra'})

        body = self.client.get(evaluations_url(self.section)).json()
        self.assertEqual(body['weights'], {'total': '100.00', 'valid': True})

    def test_no_se_definen_ponderaciones_de_una_seccion_ajena(self):
        otro = self.registered('otro', Role.PROFESSOR)
        self.client.force_login(otro)

        self.assertEqual(self.put(control=100).status_code, 404)

    def test_no_se_definen_ponderaciones_en_una_seccion_desactivada(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        self.assertEqual(self.put(control=30, tarea=20, examen=50).status_code, 409)

    def test_el_alumno_no_puede_definir_ponderaciones(self):
        self.client.force_login(self.registered('ana', Role.STUDENT))

        self.assertEqual(self.put(control=30, tarea=20, examen=50).status_code, 403)


class OtherUniversityTests(GradesApiMixin, TestCase):
    """Un profesor de otra universidad no consulta ni cambia la estructura de calificaciones de esta."""

    def setUp(self):
        super().setUp()
        self.control = Evaluation.objects.create(section=self.section, name='Control 1', weight=100)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(self.registered('intruso', Role.PROFESSOR, university=otra))

    def test_no_consulta_las_evaluaciones(self):
        self.assertEqual(self.client.get(evaluations_url(self.section)).status_code, 404)

    def test_no_crea_evaluaciones(self):
        response = self.client.post(evaluations_url(self.section), {'name': 'Examen'})

        self.assertEqual(response.status_code, 404)
        self.assertEqual(Evaluation.objects.count(), 1)

    def test_no_edita_evaluaciones(self):
        response = self.client.patch(evaluation_url(self.section, self.control), {'name': 'Control 2'}, format='json')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(Evaluation.objects.get().name, 'Control 1')

    def test_no_elimina_evaluaciones(self):
        self.assertEqual(self.client.delete(evaluation_url(self.section, self.control)).status_code, 404)
        self.assertTrue(Evaluation.objects.exists())

    def test_no_define_ponderaciones(self):
        response = self.client.put(
            weights_url(self.section), {'weights': [{'evaluation': self.control.pk, 'weight': None}]}, format='json'
        )

        self.assertEqual(response.status_code, 404)
        self.assertEqual(Evaluation.objects.get().weight, 100)
