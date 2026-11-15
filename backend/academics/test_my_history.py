from datetime import timedelta

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University
from user_management.models import UserProfile

from grades.models import Evaluation, Grade

from .models import AcademicPeriod, Enrollment, Section
from .services import closed_grades_q
from .tests import PASSWORD, create_course, create_program

MY_HISTORY_URL = '/api/academics/my-history/'


class MyHistoryApiTests(TestCase):
    """Historial académico (E9-01): el alumno ve sus secciones con el acta cerrada, por período."""

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.program = create_program(self.prueba)
        self.course = create_course(self.prueba, program=self.program)
        self.teacher = self.registered('docente', Role.PROFESSOR, rut='11111111-1')
        self.ana = self.registered('ana', Role.STUDENT, rut='22222222-2')
        self.client.force_login(self.ana)

    def registered(self, name, role, rut='99999999-9'):
        user = User.objects.create_user(f'{name}@{self.prueba.domain}', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def period(self, year=2025, term=AcademicPeriod.Term.SECOND, days_ago=10):
        """Un período cuya fecha de cierre de notas fue hace `days_ago` días (negativo: en el futuro)."""
        today = timezone.localdate()
        # create_period fija sus propias fechas, así que aquí se crea el período directo.
        return AcademicPeriod.objects.create(
            university=self.prueba,
            year=year,
            term=term,
            grades_deadline=today - timedelta(days=days_ago),
            start_date=today - timedelta(days=days_ago + 100),
            end_date=today + timedelta(days=30),
        )

    def enroll(self, period, number=1, student=None, course=None, section_fields=None, **fields):
        section = Section.objects.create(
            course=course or self.course,
            academic_period=period,
            number=number,
            capacity=40,
            **(section_fields or {}),
        )
        return Enrollment.objects.create(section=section, student=student or self.ana, **fields)

    def history(self):
        return self.client.get(MY_HISTORY_URL)

    def test_el_alumno_ve_sus_secciones_de_periodos_con_el_acta_cerrada(self):
        enrollment = self.enroll(self.period())

        response = self.history()

        self.assertEqual(response.status_code, 200)
        periods = response.json()
        self.assertEqual(len(periods), 1)
        self.assertEqual([section['id'] for section in periods[0]['sections']], [enrollment.section_id])

    def test_cada_seccion_identifica_el_curso_la_seccion_y_el_periodo(self):
        period = self.period(year=2025, term=AcademicPeriod.Term.FIRST)
        self.enroll(period, number=2)

        item = self.history().json()[0]

        self.assertEqual(
            item['period'],
            {'id': period.pk, 'code': '2025-10', 'year': 2025, 'term': '10'},
        )
        section = item['sections'][0]
        self.assertEqual(section['number'], 2)
        self.assertEqual(section['course'], {'id': self.course.pk, 'code': 'ICC4204', 'name': self.course.name})

    def test_el_alumno_no_ve_las_secciones_de_otro_alumno(self):
        period = self.period()
        mine = self.enroll(period, number=1)
        self.enroll(period, number=2, student=self.registered('beto', Role.STUDENT, rut='33333333-3'))

        sections = self.history().json()[0]['sections']

        self.assertEqual([section['id'] for section in sections], [mine.section_id])

    def test_con_el_acta_abierta_la_seccion_no_aparece(self):
        # El último día el acta sigue abierta; se cierra al día siguiente.
        self.enroll(self.period(days_ago=0))
        self.enroll(self.period(year=2026, term=AcademicPeriod.Term.FIRST, days_ago=-20), number=2)

        self.assertEqual(self.history().json(), [])

    def test_al_dia_siguiente_de_la_fecha_limite_la_seccion_aparece(self):
        self.enroll(self.period(days_ago=1))

        self.assertEqual(len(self.history().json()), 1)

    def grade(self, enrollment, value, status=Grade.Status.OFFICIAL):
        evaluation = Evaluation.objects.create(section=enrollment.section, name='Control 1', weight=100)
        return Grade.objects.create(
            evaluation=evaluation, enrollment=enrollment, value=value, status=status, entered_by=self.teacher
        )

    def test_una_seccion_reprobada_tambien_aparece(self):
        # El historial no mira la nota: una nota oficial bajo 4,0 no la saca.
        enrollment = self.enroll(self.period())
        self.grade(enrollment, '2.0')

        self.assertEqual(len(self.history().json()), 1)

    def test_una_inscripcion_desactivada_no_aparece(self):
        self.enroll(self.period(), is_active=False)

        self.assertEqual(self.history().json(), [])

    def test_una_seccion_desactivada_sin_notas_oficiales_no_aparece(self):
        # Una cancelada o creada por error: el alumno nunca tuvo notas en ella.
        self.enroll(self.period(), section_fields={'is_active': False})

        self.assertEqual(self.history().json(), [])

    def test_una_seccion_desactivada_con_notas_oficiales_si_aparece(self):
        # Se desactiva para ordenar, no porque el alumno no la cursara: sus notas siguen existiendo.
        enrollment = self.enroll(self.period(), section_fields={'is_active': False})
        self.grade(enrollment, '5.5')

        self.assertEqual(len(self.history().json()), 1)

    def test_una_seccion_desactivada_con_solo_notas_pendientes_no_aparece(self):
        enrollment = self.enroll(self.period(), section_fields={'is_active': False})
        self.grade(enrollment, '5.5', status=Grade.Status.PENDING)

        self.assertEqual(self.history().json(), [])

    def test_con_varias_notas_oficiales_la_seccion_aparece_una_sola_vez(self):
        # El filtro por notas hace un join: no debe repetir la sección.
        enrollment = self.enroll(self.period(), section_fields={'is_active': False})
        self.grade(enrollment, '5.5')
        second = Evaluation.objects.create(section=enrollment.section, name='Control 2', weight=0)
        Grade.objects.create(
            evaluation=second, enrollment=enrollment, value='6.0', status=Grade.Status.OFFICIAL, entered_by=self.teacher
        )

        sections = self.history().json()[0]['sections']

        self.assertEqual(len(sections), 1)

    def test_el_superadmin_pasa_el_permiso_y_recibe_una_lista_vacia(self):
        # HasRole deja pasar al SuperAdmin (igual que my_sections); no es alumno, así que no tiene historial.
        admin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=admin, role=Role.SUPERADMIN)
        self.client.force_login(admin)

        response = self.history()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_sin_historial_responde_una_lista_vacia(self):
        response = self.history()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_agrupa_por_periodo_del_mas_reciente_al_mas_antiguo(self):
        old = self.period(year=2024, term=AcademicPeriod.Term.SECOND, days_ago=400)
        first_2025 = self.period(year=2025, term=AcademicPeriod.Term.FIRST, days_ago=200)
        second_2025 = self.period(year=2025, term=AcademicPeriod.Term.SECOND, days_ago=20)
        other_course = create_course(self.prueba, code='ICC1000', name='Programación', program=self.program)
        self.enroll(old)
        self.enroll(second_2025, number=1)
        self.enroll(second_2025, number=1, course=other_course)
        self.enroll(first_2025)

        periods = self.history().json()

        self.assertEqual([item['period']['code'] for item in periods], ['2025-20', '2025-10', '2024-20'])
        # Dentro del período, ordenadas por sigla del curso.
        codes = [section['course']['code'] for section in periods[0]['sections']]
        self.assertEqual(codes, ['ICC1000', 'ICC4204'])

    def test_un_profesor_no_puede_acceder(self):
        self.client.force_login(self.registered('profe', Role.PROFESSOR))

        self.assertEqual(self.history().status_code, 403)

    def test_sin_sesion_no_puede_acceder(self):
        self.client.logout()

        self.assertIn(self.history().status_code, (401, 403))

    def test_closed_grades_q_coincide_con_grades_closed_del_periodo(self):
        # Son dos copias de la misma regla (E7-05): una en Python y otra para filtrar en la BD.
        for days_ago in (-1, 0, 1):
            period = self.period(year=2020 + days_ago, days_ago=days_ago)
            section = self.enroll(period).section

            in_db = Section.objects.filter(closed_grades_q(), pk=section.pk).exists()

            self.assertEqual(in_db, period.grades_closed, days_ago)

    def test_closed_grades_q_desde_la_seccion_usa_el_periodo_directo(self):
        # Sin prefijo sirve para consultar Section; con 'section__', para Enrollment.
        closed = self.enroll(self.period(days_ago=1)).section
        open_ = self.enroll(self.period(year=2026, term=AcademicPeriod.Term.FIRST, days_ago=0), number=2).section

        ids = set(Section.objects.filter(closed_grades_q()).values_list('pk', flat=True))

        self.assertEqual(ids, {closed.pk})
        self.assertNotIn(open_.pk, ids)

    # --- Nota final (E9-02) ---

    def rate(self, enrollment, weight, value, name=None, status=Grade.Status.OFFICIAL, student=None):
        """Una evaluación de la sección con esa ponderación y, si `value` no es None, la nota del alumno."""
        evaluation = Evaluation.objects.filter(section=enrollment.section, name=name).first() if name else None
        evaluation = evaluation or Evaluation.objects.create(
            section=enrollment.section, name=name or f'Eval {Evaluation.objects.count()}', weight=weight
        )
        if value is not None:
            Grade.objects.create(
                evaluation=evaluation, enrollment=enrollment, value=value, status=status, entered_by=self.teacher
            )
        return evaluation

    def final(self, response=None):
        """La nota final y el aprobado de la primera sección del historial: (final_average, passed)."""
        section = (response or self.history()).json()[0]['sections'][0]
        return section['final_average'], section['passed']

    def evaluated(self):
        """El porcentaje evaluado de la primera sección del historial."""
        return self.history().json()[0]['sections'][0]['evaluated_weight']

    def test_la_nota_final_es_el_promedio_ponderado_de_las_notas_oficiales(self):
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 60, '6.0')
        self.rate(enrollment, 40, '4.0')

        self.assertEqual(self.final(), ('5.20', True))

    def test_con_una_evaluacion_sin_nota_se_promedian_las_que_hay(self):
        # Tres evaluaciones de 50, 25 y 25 %; la última no se rindió: (50*6,0 + 25*4,0) / 75.
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 50, '6.0')
        self.rate(enrollment, 25, '4.0')
        self.rate(enrollment, 25, None)

        self.assertEqual(self.final(), ('5.33', True))

    def test_con_todas_las_notas_lo_evaluado_es_100(self):
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 60, '6.0')
        self.rate(enrollment, 40, '4.0')

        self.assertEqual(self.evaluated(), '100.00')

    def test_con_una_evaluacion_sin_nota_se_informa_lo_evaluado(self):
        # El 25 % sin nota no entra al promedio: la pantalla avisa que la nota final es parcial.
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 50, '6.0')
        self.rate(enrollment, 25, '4.0')
        self.rate(enrollment, 25, None)

        self.assertEqual(self.evaluated(), '75.00')

    def test_sin_nota_final_lo_evaluado_es_null(self):
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 100, None)

        self.assertIsNone(self.evaluated())

    def test_sin_notas_no_hay_nota_final_ni_aprobado(self):
        # No se inventa un 1,0: sin notas el sistema no sabe cuánto sacó.
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 100, None)

        self.assertEqual(self.final(), (None, None))

    def test_con_ponderaciones_que_no_suman_100_no_hay_nota_final(self):
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 80, '6.0')

        self.assertEqual(self.final(), (None, None))

    def test_una_nota_pendiente_o_rechazada_no_entra_al_promedio(self):
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 50, '6.0')
        self.rate(enrollment, 50, '1.0', status=Grade.Status.PENDING)

        self.assertEqual(self.final(), ('6.00', True))

    def test_aprueba_con_3_95_y_reprueba_con_3_91(self):
        # Se redondea a un decimal antes de comparar con 4,0 (misma regla que los reportes).
        aprueba = self.enroll(self.period(year=2024))
        self.rate(aprueba, 50, '3.9')
        self.rate(aprueba, 50, '4.0')
        reprueba = self.enroll(self.period(year=2023))
        self.rate(reprueba, 90, '3.9')
        self.rate(reprueba, 10, '4.0')

        sections = [item['sections'][0] for item in self.history().json()]

        self.assertEqual([(s['final_average'], s['passed']) for s in sections], [('3.95', True), ('3.91', False)])

    def test_la_nota_final_sigue_al_dia_si_cambia_una_nota(self):
        # No se guarda: se calcula al consultar, así que un cambio posterior (por ejemplo una excepción) se ve.
        enrollment = self.enroll(self.period())
        self.rate(enrollment, 100, '5.0')
        self.assertEqual(self.final(), ('5.00', True))

        Grade.objects.filter(enrollment=enrollment).update(value='3.0')

        self.assertEqual(self.final(), ('3.00', False))

    def test_la_nota_final_no_usa_las_notas_de_otro_alumno(self):
        enrollment = self.enroll(self.period())
        other = self.registered('beto', Role.STUDENT, rut='33333333-3')
        other_enrollment = Enrollment.objects.create(section=enrollment.section, student=other)
        self.rate(enrollment, 100, None, name='Examen')
        self.rate(other_enrollment, 100, '7.0', name='Examen')

        response = self.history()

        self.assertEqual(self.final(response), (None, None))
        self.assertNotIn('7.0', response.content.decode())

    def test_las_consultas_no_crecen_con_la_cantidad_de_secciones(self):
        # Una consulta de notas y una de evaluaciones para todas, no una por sección.
        first = self.enroll(self.period(year=2024))
        self.rate(first, 100, '5.0')
        with CaptureQueriesContext(connection) as one:
            self.history()

        for year in (2023, 2022, 2021):
            enrollment = self.enroll(self.period(year=year))
            self.rate(enrollment, 100, '5.0')
        with CaptureQueriesContext(connection) as four:
            self.history()

        self.assertEqual(len(four), len(one))
