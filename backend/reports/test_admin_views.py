from django.test import TestCase

from academics.models import Enrollment, Section
from academics.tests import PASSWORD, create_course, create_period, create_program
from accounts.models import Role, RoleAssignment, User
from grades.models import Evaluation, Grade
from grades.test_grades import GradesScenario
from institutions.models import University
from organization.models import Faculty

SECTION_REPORT_URL = '/api/reports/faculty/sections/{}/grade-report/'
COURSE_REPORT_URL = '/api/reports/faculty/courses/{}/grade-report/'
COURSES_URL = '/api/reports/faculty/courses/'
PERIODS_URL = '/api/reports/faculty/periods/'


class FacultyAdminMixin:
    def make_faculty_admin(self):
        return self.registered(
            'decano',
            Role.FACULTY_ADMIN,
            faculty=self.program.faculty,
        )


class FacultyAdminGradeReportTests(FacultyAdminMixin, GradesScenario, TestCase):
    """Consultar el reporte de notas como Admin de Facultad."""

    def report(self, section=None):
        section = section or self.section
        return self.client.get(SECTION_REPORT_URL.format(section.pk))

    def course_report(self, course=None):
        course = course or self.course
        return self.client.get(COURSE_REPORT_URL.format(course.pk))

    def test_admin_de_facultad_consulta_seccion_de_su_facultad(self):
        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        response = self.report()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['section']['id'], self.section.pk)

    def test_admin_no_consulta_seccion_de_otra_facultad(self):
        otra_facultad = Faculty.objects.create(
            name='Facultad de Medicina',
            university=self.prueba,
        )
        otro_programa = create_program(
            self.prueba,
            faculty_name=otra_facultad.name,
            name='Medicina',
        )
        otro_curso = create_course(
            self.prueba,
            program=otro_programa,
        )
        otra_seccion = Section.objects.create(
            course=otro_curso,
            academic_period=self.period,
            number=1,
            capacity=40,
        )

        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        response = self.report(otra_seccion)

        self.assertEqual(response.status_code, 404)

    def test_admin_prueba_otra_universidad(self):
        otra_universidad = University.objects.create(
            name='Otra Universidad',
            domain='otra.cl'
        )
        otra_facultad = Faculty.objects.create(
            name='Facultad de Medicina',
            university=otra_universidad,
        )
        otro_programa = create_program(
            otra_universidad,
            faculty_name=otra_facultad.name,
            name='Medicina',
        )
        otro_curso = create_course(
            otra_universidad,
            program=otro_programa,
        )
        otro_periodo = create_period(
            otra_universidad,
            year=2027,
        )
        seccion_de_otra_universidad = Section.objects.create(
            course=otro_curso,
            academic_period=otro_periodo,
            number=1,
            capacity=40,
        )

        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        response = self.report(seccion_de_otra_universidad)

        self.assertEqual(response.status_code, 404)

    def test_usuario_sin_rol_recibe_403(self):
        response = self.report()

        self.assertEqual(response.status_code, 403)

    def test_muestra_evaluaciones_y_ponderaciones(self):
        Evaluation.objects.filter(pk=self.control.pk).update(weight=40)
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=60)

        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        response = self.report()
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [item['evaluation']['name'] for item in body['evaluations']],
            ['Control 1', 'Examen'],
        )
        self.assertEqual(body['weights'], {'total': '100.00', 'valid': True})
        self.assertEqual(body['scale'], {'min': '1.0', 'max': '7.0'})

    def test_muestra_alumnos_y_solo_sus_notas_oficiales(self):
        Evaluation.objects.filter(pk=self.control.pk).update(weight=40)
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=60)

        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(self.ana_enrollment, 6.0, evaluation=self.examen)

        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        body = self.report().json()

        self.assertEqual(
            [student['student']['email'] for student in body['students']],
            ['ana@prueba.cl', 'beto@prueba.cl']
        )

        ana = next(
            student for student in body['students']
            if student['student']['email'] == 'ana@prueba.cl'
        )

        self.assertEqual(
            ana['grades'],
            {
                str(self.control.pk): '5.0',
                str(self.examen.pk): '6.0',
            },
        )
        self.assertEqual(ana['average'], '5.60')
        self.assertEqual(ana['evaluated_weight'], '100.00')

        beto = next(
            student for student in body['students']
            if student['student']['email'] == 'beto@prueba.cl'
        )

        self.assertEqual(
            beto['grades'],
            {
                str(self.control.pk): None,
                str(self.examen.pk): None,
            }
        )
        self.assertIsNone(beto['average'])
        self.assertEqual(beto['evaluated_weight'], '0')

    def test_no_muestra_notas_pendientes_como_oficiales(self):
        Evaluation.objects.filter(pk=self.control.pk).update(weight=40)
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=60)

        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(
            self.ana_enrollment,
            2.0,
            Grade.Status.PENDING,
            evaluation=self.examen,
            by=self.ayudante,
        )
        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        body = self.report().json()

        ana = next(
            student for student in body['students']
            if student['student']['email'] == 'ana@prueba.cl'
        )

        self.assertEqual(
            ana['grades'],
            {
                str(self.control.pk): '5.0',
                str(self.examen.pk): None,
            },
        )
        self.assertEqual(ana['average'], '5.00')
        self.assertEqual(ana['evaluated_weight'], '40.00')

    def test_no_muestra_notas_rechazadas_como_oficiales(self):
        Evaluation.objects.filter(pk=self.control.pk).update(weight=40)
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=60)

        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(
            self.ana_enrollment,
            2.0,
            Grade.Status.REJECTED,
            evaluation=self.examen,
            by=self.ayudante,
        )
        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        body = self.report().json()

        ana = next(
            student for student in body['students']
            if student['student']['email'] == 'ana@prueba.cl'
        )

        self.assertEqual(
            ana['grades'],
            {
                str(self.control.pk): '5.0',
                str(self.examen.pk): None,
            },
        )
        self.assertEqual(ana['average'], '5.00')
        self.assertEqual(ana['evaluated_weight'], '40.00')

    def test_no_calcula_promedio_si_las_ponderaciones_no_suman_cien(self):
        Evaluation.objects.filter(pk=self.control.pk).update(weight=40)
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=None)

        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        body = self.report().json()

        ana = next(
            student for student in body['students']
            if student['student']['email'] == 'ana@prueba.cl'
        )

        self.assertIsNone(ana['average'])
        self.assertEqual(ana['evaluated_weight'], '40.00')

    def test_admin_de_facultad_consulta_reporte_de_su_curso(self):
        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        response = self.course_report()
        body = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body['course']['id'], self.course.pk)
        self.assertEqual(
            [item['section']['id'] for item in body['sections']],
            [self.section.pk],
        )

    def test_admin_no_consulta_curso_de_otra_facultad(self):
        otra_facultad = Faculty.objects.create(
            name='Facultad de Medicina',
            university=self.prueba,
        )
        otro_programa = create_program(
            self.prueba,
            faculty_name=otra_facultad.name,
            name='Medicina',
        )
        otro_curso = create_course(
            self.prueba,
            program=otro_programa,
        )

        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        response = self.course_report(otro_curso)

        self.assertEqual(response.status_code, 404)

    def test_admin_no_consulta_curso_de_otra_universidad(self):
        otra_universidad = University.objects.create(
            name='Otra Universidad',
            domain='otra.cl'
        )
        otra_facultad = Faculty.objects.create(
            name='Facultad de Medicina',
            university=otra_universidad,
        )
        otro_programa = create_program(
            otra_universidad,
            faculty_name=otra_facultad.name,
            name='Medicina',
        )
        otro_curso = create_course(
            otra_universidad,
            program=otro_programa,
        )

        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        response = self.course_report(otro_curso)

        self.assertEqual(response.status_code, 404)

    def test_reporte_de_curso_incluye_todas_sus_secciones(self):
        otra_seccion = Section.objects.create(
            course=self.course,
            academic_period=self.period,
            number=2,
            capacity=40,
        )

        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        body = self.course_report().json()

        self.assertEqual(
            [item['section']['id'] for item in body['sections']],
            [self.section.pk, otra_seccion.pk]
        )

    def test_cada_seccion_calcula_sus_notas_por_separado(self):
        Evaluation.objects.filter(pk=self.control.pk).update(weight=40)
        Evaluation.objects.filter(pk=self.examen.pk).update(weight=60)

        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(self.ana_enrollment, 6.0, evaluation=self.examen)

        otra_seccion = Section.objects.create(
            course=self.course,
            academic_period=self.period,
            number=2,
            capacity=40,
        )

        cata = self.registered('cata', Role.STUDENT)
        cata_enrollment = Enrollment.objects.create(
            section=otra_seccion,
            student=cata,
        )

        otro_control = Evaluation.objects.create(
            section=otra_seccion,
            name='Control 1',
            weight=50,
        )
        otro_examen = Evaluation.objects.create(
            section=otra_seccion,
            name='Examen',
            weight=50,
        )

        self.grade(cata_enrollment, 4.0, evaluation=otro_control)
        self.grade(cata_enrollment, 6.0, evaluation=otro_examen)

        admin = self.make_faculty_admin()
        self.client.force_login(admin)

        body = self.course_report().json()

        section_reports = {item['section']['id']: item for item in body['sections']}

        # Sección 1: Ana 5,6 (Beto no tiene notas). Sección 2: Cata 5,0. Cada una con lo suyo.
        primera = section_reports[self.section.pk]['summary']
        self.assertEqual(primera['average'], {'value': '5.6', 'reason': None})
        self.assertEqual(primera['enrollments']['total'], 2)
        self.assertEqual(primera['enrollments']['with_average'], 1)

        segunda = section_reports[otra_seccion.pk]['summary']
        self.assertEqual(segunda['average'], {'value': '5.0', 'reason': None})
        self.assertEqual(segunda['enrollments']['total'], 1)

        # El curso junta las dos: (5,6 + 5,0) / 2 = 5,3, con las 3 inscripciones contadas.
        self.assertEqual(body['summary']['average'], {'value': '5.3', 'reason': None})
        self.assertEqual(body['summary']['enrollments']['total'], 3)
        self.assertEqual(body['summary']['enrollments']['without_average']['no_grades'], 1)

    def test_el_reporte_del_curso_avisa_cuantas_notas_estan_pendientes(self):
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.grade(
            self.ana_enrollment, 2.0, Grade.Status.PENDING, evaluation=self.examen, by=self.ayudante
        )
        self.client.force_login(self.make_faculty_admin())

        body = self.course_report().json()

        self.assertEqual(body['pending_grades'], 1)
        examen = next(item for item in body['sections'][0]['evaluations'] if item['evaluation']['name'] == 'Examen')
        self.assertEqual(examen['counts']['pending'], 1)

    def test_el_reporte_del_curso_no_incluye_la_lista_de_alumnos(self):
        self.client.force_login(self.make_faculty_admin())

        body = self.course_report().json()

        self.assertNotIn('students', body['sections'][0])

    def test_el_detalle_de_la_seccion_trae_el_resumen_los_indicadores_y_los_alumnos(self):
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.client.force_login(self.make_faculty_admin())

        body = self.report().json()

        self.assertEqual(body['summary']['enrollments']['total'], 2)
        self.assertEqual(
            [item['evaluation']['name'] for item in body['evaluations']], ['Control 1', 'Examen']
        )
        self.assertEqual(len(body['students']), 2)


class FacultyAdminScopeTests(FacultyAdminMixin, GradesScenario, TestCase):
    """Los cursos y los períodos que ve el Admin de Facultad, y el filtro por período (E10-04)."""

    def other_faculty_course(self):
        otro_programa = create_program(self.prueba, faculty_name='Facultad de Medicina', name='Medicina')
        return create_course(self.prueba, program=otro_programa)

    def other_university_period(self):
        otra_universidad = University.objects.create(name='Otra Universidad', domain='otra.cl')
        return create_period(otra_universidad, year=2027)

    def test_los_cursos_son_solo_los_de_su_facultad(self):
        self.other_faculty_course()
        self.client.force_login(self.make_faculty_admin())

        response = self.client.get(COURSES_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([course['id'] for course in response.json()], [self.course.pk])

    def all_urls(self):
        return [
            COURSES_URL,
            PERIODS_URL,
            COURSE_REPORT_URL.format(self.course.pk),
            SECTION_REPORT_URL.format(self.section.pk),
        ]

    def test_otros_roles_reciben_403_en_las_cuatro_vistas(self):
        # La sesión es la del profesor.
        for url in self.all_urls():
            self.assertEqual(self.client.get(url).status_code, 403, url)

    def test_el_superadmin_recibe_403_en_las_cuatro_vistas(self):
        # No hay «mi facultad» para quien no administra ninguna, y así no se mezclan universidades.
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        for url in self.all_urls():
            response = self.client.get(url)
            self.assertEqual(response.status_code, 403, url)
            self.assertEqual(response.json()['detail'], 'No administras ninguna facultad.')

    def test_con_la_facultad_desactivada_ninguna_vista_responde(self):
        admin = self.make_faculty_admin()
        Faculty.objects.filter(pk=self.program.faculty.pk).update(is_active=False)
        self.client.force_login(admin)

        for url in self.all_urls():
            response = self.client.get(url)
            self.assertEqual(response.status_code, 403, url)
            self.assertEqual(response.json()['detail'], 'Tu facultad está desactivada.')

    def test_al_reactivar_la_facultad_el_admin_vuelve_a_ver_sus_reportes(self):
        admin = self.make_faculty_admin()
        faculty = Faculty.objects.filter(pk=self.program.faculty.pk)
        faculty.update(is_active=False)
        self.client.force_login(admin)
        self.assertEqual(self.client.get(COURSES_URL).status_code, 403)

        faculty.update(is_active=True)

        for url in self.all_urls():
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_los_periodos_son_solo_los_de_su_universidad(self):
        self.other_university_period()
        self.client.force_login(self.make_faculty_admin())

        response = self.client.get(PERIODS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [(period['id'], period['university_id']) for period in response.json()],
            [(self.period.pk, self.prueba.pk)],
        )
        self.assertEqual(set(response.json()[0]), {'id', 'code', 'university_id'})

    def test_los_periodos_van_del_mas_reciente_al_mas_antiguo(self):
        mas_reciente = create_period(self.prueba, year=2027)
        self.client.force_login(self.make_faculty_admin())

        ids = [period['id'] for period in self.client.get(PERIODS_URL).json()]

        self.assertEqual(ids, [mas_reciente.pk, self.period.pk])

    def test_el_reporte_del_curso_junta_los_periodos_y_va_del_mas_reciente_al_mas_antiguo(self):
        otro_periodo = create_period(self.prueba, year=2027)
        seccion_nueva = Section.objects.create(
            course=self.course, academic_period=otro_periodo, number=1, capacity=40
        )
        self.client.force_login(self.make_faculty_admin())

        body = self.client.get(COURSE_REPORT_URL.format(self.course.pk)).json()

        self.assertEqual(
            [item['section']['id'] for item in body['sections']],
            [seccion_nueva.pk, self.section.pk],
        )

    def test_el_filtro_por_periodo_deja_solo_las_secciones_de_ese_periodo(self):
        otro_periodo = create_period(self.prueba, year=2027)
        seccion_nueva = Section.objects.create(
            course=self.course, academic_period=otro_periodo, number=1, capacity=40
        )
        self.client.force_login(self.make_faculty_admin())
        url = COURSE_REPORT_URL.format(self.course.pk)

        nuevo = self.client.get(url, {'period': otro_periodo.pk}).json()
        antiguo = self.client.get(url, {'period': self.period.pk}).json()

        self.assertEqual([item['section']['id'] for item in nuevo['sections']], [seccion_nueva.pk])
        self.assertEqual([item['section']['id'] for item in antiguo['sections']], [self.section.pk])

    def test_un_periodo_de_otra_universidad_no_deja_ninguna_seccion(self):
        periodo_ajeno = self.other_university_period()
        self.client.force_login(self.make_faculty_admin())

        response = self.client.get(COURSE_REPORT_URL.format(self.course.pk), {'period': periodo_ajeno.pk})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['sections'], [])
        self.assertEqual(response.json()['course']['id'], self.course.pk)

    def test_un_periodo_que_no_es_entero_responde_400(self):
        self.client.force_login(self.make_faculty_admin())

        response = self.client.get(COURSE_REPORT_URL.format(self.course.pk), {'period': 'abc'})

        self.assertEqual(response.status_code, 400)
