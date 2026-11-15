from datetime import date, timedelta

from django.test import TestCase

from academics.models import Enrollment
from academics.tests import create_course, create_program
from accounts.models import Role, RoleAssignment
from attendance.services import correct_class, record_class
from institutions.models import University
from organization.models import Faculty

from .models import Evaluation, Grade
from .testing import GradesApiMixin

BASE = '/api/grades'


class SectionAuditTests(GradesApiMixin, TestCase):
    """El Admin de Facultad revisa una sección de su facultad antes del cierre del acta (E7-03)."""

    def setUp(self):
        super().setUp()
        self.ana = Enrollment.objects.create(section=self.section, student=self.registered('ana'))
        self.bea = Enrollment.objects.create(section=self.section, student=self.registered('bea'))
        self.control = Evaluation.objects.create(section=self.section, name='Control 1', weight=40)
        self.examen = Evaluation.objects.create(section=self.section, name='Examen', weight=60)
        self.grade(self.ana, self.control, '5.0')
        self.grade(self.ana, self.examen, '6.0')
        self.grade(self.bea, self.control, '4.0', Grade.Status.PENDING)
        self.dean = self.registered('decano')
        RoleAssignment.objects.create(user=self.dean, role=Role.FACULTY_ADMIN, faculty=self.program.faculty)
        self.client.force_login(self.dean)
        self.url = f'{BASE}/records/{self.section.pk}/audit/'

    def grade(self, enrollment, evaluation, value, status=Grade.Status.OFFICIAL):
        return Grade.objects.create(
            evaluation=evaluation, enrollment=enrollment, value=value, status=status, entered_by=self.profe
        )

    def test_muestra_el_estado_del_acta_y_de_las_notas(self):
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIs(data['section']['record_closed'], False)
        self.assertEqual(data['section']['grades_deadline'], '2026-12-15')
        self.assertEqual(data['section']['course_id'], self.course.pk)
        self.assertEqual(data['students'], 2)
        self.assertEqual([e['name'] for e in data['grades']['evaluations']], ['Control 1', 'Examen'])
        self.assertIs(data['grades']['weights']['valid'], True)
        self.assertEqual(data['grades']['counts'], {'pending': 1, 'official': 2, 'rejected': 0})
        # Bea no tiene ninguna nota oficial: la pendiente no cuenta.
        self.assertEqual(
            data['grades']['incomplete'],
            [{'student': {'id': self.bea.student.pk, 'email': 'bea@prueba.cl', 'full_name': 'Bea'}, 'missing': ['Control 1', 'Examen']}],
        )

    def test_indica_si_el_acta_ya_esta_cerrada(self):
        self.close_record()

        self.assertIs(self.client.get(self.url).json()['section']['record_closed'], True)

    def test_un_alumno_retirado_no_cuenta(self):
        self.bea.is_active = False
        self.bea.save()

        data = self.client.get(self.url).json()

        self.assertEqual(data['students'], 1)
        self.assertEqual(data['grades']['counts']['pending'], 0)
        self.assertEqual(data['grades']['incomplete'], [])

    def test_muestra_la_asistencia_y_sus_correcciones(self):
        first = record_class(
            self.section, date(2026, 9, 1), [(self.ana, 'present'), (self.bea, 'absent')], self.profe
        )
        record_class(self.section, date(2026, 9, 8), [(self.ana, 'present'), (self.bea, 'present')], self.profe)
        correct_class(first, [(self.bea, 'excused')], self.profe)

        attendance = self.client.get(self.url).json()['attendance']

        self.assertEqual(attendance['classes'], 2)
        # 3 presentes de 4 marcas (justificado cuenta como ausente): 75 %.
        self.assertEqual(attendance['average'], 75)
        [correction] = attendance['corrections']
        self.assertEqual(correction['student']['full_name'], 'Bea')
        self.assertEqual((correction['previous_status'], correction['new_status']), ('Ausente', 'Justificado'))
        self.assertEqual(correction['date'], '2026-09-01')
        self.assertEqual(correction['changed_by']['full_name'], 'Profe')
        self.assertIs(correction['enrolled'], True)

    def test_sin_clases_no_hay_promedio_de_asistencia(self):
        attendance = self.client.get(self.url).json()['attendance']

        self.assertEqual((attendance['classes'], attendance['average'], attendance['corrections']), (0, None, []))
        self.assertEqual((attendance['minimum'], attendance['below']), (70, []))

    def attend(self, marks_by_class):
        """Registra una clase por elemento: `{inscripción: marca}` de los que tienen marca en ella."""
        for day, marks in enumerate(marks_by_class, start=1):
            record_class(self.section, date(2026, 9, day), list(marks.items()), self.profe)

    def test_el_promedio_suma_las_marcas_como_los_reportes(self):
        # Ana 10 de 10; Bea, inscrita tarde, 1 de 2. Promediar por alumno daría 75 %; sumando, 11 de 12.
        self.attend([{self.ana: 'present'} for _ in range(8)] + [{self.ana: 'present', self.bea: 'present'}, {self.ana: 'present', self.bea: 'absent'}])

        self.assertEqual(self.client.get(self.url).json()['attendance']['average'], 92)

    def test_marca_a_los_alumnos_bajo_la_asistencia_minima(self):
        # Ana 70 % (7 de 10) no queda bajo el 70 %; Bea 69 % (69 de 100) sí.
        ana = ['present'] * 7 + ['absent'] * 3
        self.attend([{self.ana: mark} for mark in ana])
        bea = ['present'] * 69 + ['absent'] * 31
        self.attend_from(11, [{self.bea: mark} for mark in bea])

        attendance = self.client.get(self.url).json()['attendance']

        self.assertEqual(attendance['minimum'], 70)
        self.assertEqual([(row['student']['full_name'], row['percentage']) for row in attendance['below']], [('Bea', 69)])

    def test_usa_el_minimo_de_la_universidad_de_la_seccion(self):
        self.prueba.min_attendance = 80
        self.prueba.save()
        self.attend([{self.ana: 'present'}] * 3 + [{self.ana: 'absent'}])

        attendance = self.client.get(self.url).json()['attendance']

        self.assertEqual(attendance['minimum'], 80)
        self.assertEqual([(row['student']['full_name'], row['percentage']) for row in attendance['below']], [('Ana', 75)])

    def attend_from(self, first_day, marks_by_class):
        """Como `attend`, pero desde otro día: una clase por fecha."""
        start = date(2026, 9, 1)
        for offset, marks in enumerate(marks_by_class):
            record_class(self.section, start + timedelta(days=first_day + offset), list(marks.items()), self.profe)

    def test_una_seccion_de_otra_facultad_o_que_no_existe_responde_404(self):
        other_program = create_program(self.prueba, name='Derecho', faculty_name='Facultad de Derecho')
        self.course = create_course(self.prueba, program=other_program, code='DER100')
        other = self.new_section(1)

        self.assertEqual(self.client.get(f'{BASE}/records/{other.pk}/audit/').status_code, 404)
        self.assertEqual(self.client.get(f'{BASE}/records/999999/audit/').status_code, 404)

    def test_un_admin_de_facultad_de_otra_universidad_recibe_404(self):
        otra = University.objects.create(name='Otra', domain='otra.cl')
        faculty = Faculty.objects.create(university=otra, name='Facultad de Ingeniería')
        dean = self.registered('decana', university=otra)
        RoleAssignment.objects.create(user=dean, role=Role.FACULTY_ADMIN, faculty=faculty)
        self.client.force_login(dean)

        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_otros_roles_no_pueden_consultar(self):
        for role in (Role.PROFESSOR, Role.STUDENT, Role.UNIVERSITY_ADMIN):
            self.client.force_login(self.registered(f'rol{role}', role))
            self.assertEqual(self.client.get(self.url).status_code, 403, role)
