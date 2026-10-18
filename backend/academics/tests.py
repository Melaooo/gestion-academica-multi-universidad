from datetime import date, timedelta
from pathlib import Path

from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from accounts.scoping import filter_by_university
from institutions.models import University

from .models import AcademicPeriod, Course, Section

PERIODS_URL = '/api/academics/periods/'
# Los períodos de prueba son de la universidad de prueba de institutions.
BACKEND_DIR = Path(__file__).resolve().parent.parent
DEMO_FIXTURES = [
    BACKEND_DIR / 'institutions' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'academics' / 'fixtures' / 'demo.json',
]
PASSWORD = 'clave-segura-123'


def create_period(university, year=2026, term=AcademicPeriod.Term.SECOND, **fields):
    return AcademicPeriod.objects.create(
        university=university,
        year=year,
        term=term,
        start_date=date(year, 8, 1),
        grades_deadline=date(year, 12, 15),
        end_date=date(year, 12, 31),
        **fields,
    )


def create_course(university, code='ICC4204', name='Introducción a la Ingeniería de Software', **fields):
    return Course.objects.create(university=university, code=code, name=name, **fields)


def add_user(university, name, role):
    user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
    RoleAssignment.objects.create(user=user, role=role)
    return user


class AcademicsTestCase(TestCase):
    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.period = create_period(self.prueba)
        self.course = create_course(self.prueba)


class AcademicPeriodModelTests(TestCase):
    """Nombre, fechas en orden y período único por universidad (E2-01)."""

    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')

    def period(self, **fields):
        # Período válido sin guardar; cada test cambia solo lo que quiere probar.
        values = {
            'university': self.prueba,
            'year': 2026,
            'term': AcademicPeriod.Term.FIRST,
            'start_date': date(2026, 3, 1),
            'grades_deadline': date(2026, 7, 15),
            'end_date': date(2026, 7, 31),
        }
        values.update(fields)
        return AcademicPeriod(**values)

    def assert_error_in(self, period, field):
        with self.assertRaises(ValidationError) as error:
            period.full_clean()
        self.assertEqual(list(error.exception.message_dict), [field])

    def test_un_periodo_valido_se_guarda_activo(self):
        period = self.period()

        period.full_clean()
        period.save()

        self.assertTrue(period.is_active)

    def test_se_nombra_con_el_anio_y_el_semestre(self):
        period = self.period(year=2026, term=AcademicPeriod.Term.SECOND)

        self.assertEqual(period.code, '2026-20')
        self.assertEqual(str(period), '2026-20')

    def test_el_anio_debe_estar_entre_2000_y_2100(self):
        self.assert_error_in(self.period(year=1999), 'year')
        self.assert_error_in(self.period(year=2101), 'year')
        # Los extremos son válidos; las fechas no dependen del año, así que el clean() no cambia.
        self.period(year=2000).full_clean()
        self.period(year=2100).full_clean()

    def test_exige_la_fecha_de_cierre_de_notas(self):
        self.assert_error_in(self.period(grades_deadline=None), 'grades_deadline')

    def test_el_termino_debe_ser_posterior_al_inicio(self):
        self.assert_error_in(self.period(start_date=date(2026, 8, 1)), 'end_date')

    def test_el_termino_no_puede_ser_el_mismo_dia_del_inicio(self):
        self.assert_error_in(
            self.period(end_date=date(2026, 3, 1), grades_deadline=date(2026, 3, 1)), 'end_date'
        )

    def test_el_cierre_de_notas_no_puede_ser_antes_ni_el_dia_del_inicio(self):
        self.assert_error_in(self.period(grades_deadline=date(2026, 2, 1)), 'grades_deadline')
        self.assert_error_in(self.period(grades_deadline=date(2026, 3, 1)), 'grades_deadline')

    def test_el_cierre_de_notas_puede_ser_el_dia_del_termino(self):
        self.period(grades_deadline=date(2026, 7, 31)).full_clean()

    def test_el_cierre_de_notas_no_puede_ser_despues_del_termino(self):
        self.assert_error_in(self.period(grades_deadline=date(2026, 8, 1)), 'grades_deadline')

    def test_rechaza_el_mismo_anio_y_semestre_en_la_misma_universidad(self):
        self.period().save()

        with self.assertRaises(ValidationError) as error:
            self.period().full_clean()

        self.assertIn('Esta universidad ya tiene un período con ese año y semestre.', error.exception.messages)

    def test_la_base_de_datos_rechaza_el_mismo_anio_y_semestre_en_la_misma_universidad(self):
        self.period().save()

        with self.assertRaises(IntegrityError), transaction.atomic():
            self.period().save()

    def test_acepta_el_mismo_anio_y_semestre_en_otra_universidad(self):
        self.period().save()
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        period = self.period(university=otra)
        period.full_clean()
        period.save()

    def test_cada_universidad_ve_solo_sus_periodos(self):
        propio = create_period(self.prueba)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        create_period(otra)
        admin = add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN)

        self.assertEqual(list(filter_by_university(AcademicPeriod.objects.all(), admin)), [propio])


class CourseModelTests(TestCase):
    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')

    def test_guarda_la_sigla_en_mayusculas_y_sin_espacios_en_los_extremos(self):
        course = create_course(self.prueba, code=' icc4204 ')

        self.assertEqual(course.code, 'ICC4204')

    def test_clean_normaliza_la_sigla(self):
        course = Course(university=self.prueba, code=' icc4204 ', name='Introducción a la Ingeniería de Software')

        course.full_clean()

        self.assertEqual(course.code, 'ICC4204')

    def test_exige_la_universidad(self):
        course = Course(code='ICC4204', name='Introducción a la Ingeniería de Software')

        with self.assertRaises(ValidationError) as error:
            course.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['university'])

    def test_se_crea_activo(self):
        course = create_course(self.prueba)

        self.assertTrue(course.is_active)
        self.assertEqual(list(self.prueba.courses.all()), [course])

    def test_se_muestra_con_sigla_y_nombre(self):
        course = Course(code='ICC4204', name='Introducción a la Ingeniería de Software')

        self.assertEqual(str(course), 'ICC4204 · Introducción a la Ingeniería de Software')


class CourseUniqueCodeTests(TestCase):
    """La sigla no se repite dentro de una universidad, ni con un curso desactivado."""

    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        create_course(self.prueba)

    def test_la_base_de_datos_rechaza_la_misma_sigla_en_la_misma_universidad(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            create_course(self.prueba, name='Otro nombre')

    def test_full_clean_informa_la_sigla_repetida_aunque_cambien_mayusculas_y_espacios(self):
        course = Course(university=self.prueba, code=' icc4204', name='Otro nombre')

        with self.assertRaises(ValidationError) as error:
            course.full_clean()

        self.assertIn('Ya existe un curso con esa sigla en esta universidad.', error.exception.messages)

    def test_la_sigla_de_un_curso_desactivado_no_se_libera(self):
        Course.objects.update(is_active=False)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_course(self.prueba, name='Otro nombre')

    def test_se_puede_repetir_la_sigla_en_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        course = Course(university=otra, code='ICC4204', name='Introducción a la Ingeniería de Software')

        course.full_clean()
        course.save()


class CourseScopingTests(TestCase):
    """Los cursos se filtran por su universidad."""

    def test_cada_universidad_ve_solo_sus_cursos(self):
        prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        propio = create_course(prueba)
        create_course(otra)
        admin = add_user(prueba, 'admin', Role.UNIVERSITY_ADMIN)

        self.assertEqual(list(filter_by_university(Course.objects.all(), admin)), [propio])


class SectionModelTests(AcademicsTestCase):
    def test_queda_asociada_a_su_curso_y_periodo(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1)

        self.assertTrue(section.is_active)
        self.assertEqual(list(self.course.sections.all()), [section])
        self.assertEqual(list(self.period.sections.all()), [section])

    def test_el_profesor_puede_quedar_vacio(self):
        section = Section(course=self.course, academic_period=self.period, number=1)

        section.full_clean()
        section.save()

        self.assertIsNone(section.professor)

    def test_queda_asociada_a_su_profesor(self):
        professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)

        section = Section.objects.create(
            course=self.course, academic_period=self.period, number=1, professor=professor
        )

        self.assertEqual(list(professor.taught_sections.all()), [section])

    def test_se_muestra_con_sigla_periodo_y_numero(self):
        section = Section(course=self.course, academic_period=self.period, number=2)

        self.assertEqual(str(section), 'ICC4204 · 2026-20 · sección 2')

    def test_el_numero_debe_ser_mayor_que_cero(self):
        section = Section(course=self.course, academic_period=self.period, number=0)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertIn('number', error.exception.message_dict)

    def test_sin_curso_ni_periodo_informa_los_campos_obligatorios(self):
        # clean() no debe fallar con otra excepción cuando faltan las relaciones.
        section = Section(number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertIn('course', error.exception.message_dict)
        self.assertIn('academic_period', error.exception.message_dict)


class SectionUniqueNumberTests(AcademicsTestCase):
    """El número de sección no se repite para un mismo curso y período."""

    def setUp(self):
        super().setUp()
        Section.objects.create(course=self.course, academic_period=self.period, number=1)

    def test_la_base_de_datos_rechaza_el_mismo_numero_en_el_mismo_curso_y_periodo(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Section.objects.create(course=self.course, academic_period=self.period, number=1)

    def test_full_clean_informa_el_numero_repetido(self):
        section = Section(course=self.course, academic_period=self.period, number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertIn(
            'Ya existe una sección con ese curso, período académico y número.',
            error.exception.messages,
        )

    def test_se_puede_repetir_el_numero_en_otro_periodo(self):
        other_period = create_period(self.prueba, year=2027, term=AcademicPeriod.Term.FIRST)
        section = Section(course=self.course, academic_period=other_period, number=1)

        section.full_clean()
        section.save()

    def test_se_puede_repetir_el_numero_en_otro_curso(self):
        other_course = create_course(self.prueba, code='ICC1001', name='Programación')
        section = Section(course=other_course, academic_period=self.period, number=1)

        section.full_clean()
        section.save()


class ProtectedDeleteTests(AcademicsTestCase):
    """No se borra un curso, un período ni un profesor que tenga secciones."""

    def setUp(self):
        super().setUp()
        self.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)
        Section.objects.create(
            course=self.course, academic_period=self.period, number=1, professor=self.professor
        )

    def test_no_se_borra_un_curso_con_secciones(self):
        with self.assertRaises(ProtectedError):
            self.course.delete()

    def test_no_se_borra_un_periodo_con_secciones(self):
        with self.assertRaises(ProtectedError):
            self.period.delete()

    def test_no_se_borra_un_profesor_con_secciones(self):
        with self.assertRaises(ProtectedError):
            self.professor.delete()

    def test_se_borra_un_curso_sin_secciones(self):
        course = create_course(self.prueba, code='ICC1001', name='Programación')

        course.delete()

        self.assertFalse(Course.objects.filter(pk=course.pk).exists())


class SectionCleanTests(AcademicsTestCase):
    """
    No se crean secciones de un curso o período desactivado, ni se mueve una
    sección a uno de ellos (E2-08). Las secciones que ya existían se siguen
    pudiendo editar.
    """

    def test_rechaza_crear_una_seccion_de_un_curso_desactivado(self):
        self.course.is_active = False
        self.course.save()
        section = Section(course=self.course, academic_period=self.period, number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['course'])

    def test_rechaza_crear_una_seccion_de_un_periodo_desactivado(self):
        self.period.is_active = False
        self.period.save()
        section = Section(course=self.course, academic_period=self.period, number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['academic_period'])

    def test_informa_los_dos_errores_juntos(self):
        self.course.is_active = False
        self.course.save()
        self.period.is_active = False
        self.period.save()
        section = Section(course=self.course, academic_period=self.period, number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(set(error.exception.message_dict), {'course', 'academic_period'})

    def test_se_puede_editar_una_seccion_de_un_curso_y_periodo_desactivados(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1)
        self.course.is_active = False
        self.course.save()
        self.period.is_active = False
        self.period.save()
        section.refresh_from_db()

        section.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)
        section.number = 2
        section.full_clean()

    def test_rechaza_mover_una_seccion_a_un_curso_desactivado(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1)
        retired_course = create_course(self.prueba, code='ICC1001', name='Programación', is_active=False)

        section.course = retired_course
        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['course'])

    def test_rechaza_mover_una_seccion_a_un_periodo_desactivado(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1)
        retired_period = create_period(self.prueba, year=2025, is_active=False)

        section.academic_period = retired_period
        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['academic_period'])

    def test_una_seccion_que_ya_no_existe_en_la_base_se_valida_como_nueva(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1)
        Section.objects.filter(pk=section.pk).delete()
        self.course.is_active = False
        self.course.save()

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['course'])


class SectionSameUniversityTests(AcademicsTestCase):
    """El curso y el período de una sección son de la misma universidad."""

    def setUp(self):
        super().setUp()
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.other_course = create_course(self.otra)

    def test_rechaza_un_curso_de_otra_universidad(self):
        section = Section(course=self.other_course, academic_period=self.period, number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(
            error.exception.message_dict,
            {'course': ['El curso debe ser de la misma universidad que el período académico.']},
        )

    def test_rechaza_mover_una_seccion_a_un_curso_de_otra_universidad(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1)

        section.course = self.other_course
        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['course'])

    def test_junta_el_error_de_universidad_con_el_de_curso_desactivado(self):
        self.other_course.is_active = False
        self.other_course.save()
        section = Section(course=self.other_course, academic_period=self.period, number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(
            error.exception.message_dict,
            {
                'course': [
                    'El curso debe estar activo.',
                    'El curso debe ser de la misma universidad que el período académico.',
                ]
            },
        )


class SectionScopingTests(AcademicsTestCase):
    """Las secciones se filtran por la universidad de su período."""

    def setUp(self):
        super().setUp()
        self.section = Section.objects.create(course=self.course, academic_period=self.period, number=1)
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

    def visible_sections(self, user):
        return list(filter_by_university(Section.objects.all(), user))

    def test_un_usuario_de_la_universidad_ve_la_seccion(self):
        user = add_user(self.prueba, 'profesor', Role.PROFESSOR)

        self.assertEqual(self.visible_sections(user), [self.section])

    def test_un_usuario_de_otra_universidad_no_ve_la_seccion(self):
        user = add_user(self.otra, 'profesor', Role.PROFESSOR)

        self.assertEqual(self.visible_sections(user), [])

    def test_el_superadmin_ve_todas_las_secciones(self):
        other_section = Section.objects.create(
            course=create_course(self.otra), academic_period=create_period(self.otra), number=1
        )
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)

        self.assertCountEqual(self.visible_sections(superadmin), [self.section, other_section])


class CreateAcademicPeriodApiTests(TestCase):
    """Crear un período por la API (E2-01): solo el Admin de Universidad, en la suya."""

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.admin = add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN)
        self.client.force_login(self.admin)

    def create(self, **fields):
        body = {
            'year': 2026,
            'term': AcademicPeriod.Term.FIRST,
            'start_date': '2026-03-01',
            'grades_deadline': '2026-07-15',
            'end_date': '2026-07-31',
        }
        body.update(fields)
        return self.client.post(PERIODS_URL, body, format='json')

    def test_el_admin_crea_un_periodo_en_su_universidad(self):
        response = self.create()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['code'], '2026-10')
        self.assertEqual(response.json()['university'], {'id': self.prueba.pk, 'name': 'Universidad de Prueba'})
        period = AcademicPeriod.objects.get()
        self.assertEqual(period.university, self.prueba)
        self.assertTrue(period.is_active)

    def test_ignora_la_universidad_y_el_estado_que_vengan_en_el_body(self):
        response = self.create(university=self.otra.pk, is_active=False)

        self.assertEqual(response.status_code, 201)
        period = AcademicPeriod.objects.get()
        self.assertEqual(period.university, self.prueba)
        self.assertTrue(period.is_active)

    def test_no_se_guarda_sin_fecha_de_cierre_de_notas(self):
        response = self.client.post(
            PERIODS_URL,
            {'year': 2026, 'term': AcademicPeriod.Term.FIRST, 'start_date': '2026-03-01', 'end_date': '2026-07-31'},
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('grades_deadline', response.json())
        self.assertFalse(AcademicPeriod.objects.exists())

    def test_rechaza_un_termino_anterior_al_inicio(self):
        response = self.create(start_date='2026-08-01')

        self.assertEqual(response.status_code, 400)
        self.assertIn('end_date', response.json())

    def test_rechaza_un_cierre_de_notas_fuera_del_periodo(self):
        response = self.create(grades_deadline='2026-08-15')

        self.assertEqual(response.status_code, 400)
        self.assertIn('grades_deadline', response.json())

    def test_acepta_el_cierre_de_notas_el_dia_del_termino(self):
        response = self.create(grades_deadline='2026-07-31')

        self.assertEqual(response.status_code, 201)

    def test_rechaza_el_mismo_anio_y_semestre_en_la_misma_universidad(self):
        self.create()

        response = self.create()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()['non_field_errors'], ['Esta universidad ya tiene un período con ese año y semestre.']
        )
        self.assertEqual(AcademicPeriod.objects.count(), 1)

    def test_rechaza_el_periodo_repetido_aunque_el_existente_este_desactivado(self):
        create_period(self.prueba, year=2026, term=AcademicPeriod.Term.FIRST, is_active=False)

        response = self.create()

        self.assertEqual(response.status_code, 400)

    def test_otra_universidad_puede_crear_el_mismo_periodo(self):
        create_period(self.otra, year=2026, term=AcademicPeriod.Term.FIRST)

        response = self.create()

        self.assertEqual(response.status_code, 201)

    def test_un_profesor_no_puede_crear_periodos(self):
        self.client.force_login(add_user(self.prueba, 'profesor', Role.PROFESSOR))

        response = self.create()

        self.assertEqual(response.status_code, 403)
        self.assertFalse(AcademicPeriod.objects.exists())

    def test_sin_sesion_no_se_puede_crear(self):
        self.client.logout()

        response = self.create()

        self.assertEqual(response.status_code, 403)

    def test_el_superadmin_debe_indicar_la_universidad(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        response = self.create()

        self.assertEqual(response.status_code, 400)
        self.assertIn('university', response.json())

    def test_el_superadmin_crea_en_la_universidad_que_indica(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        response = self.create(university=self.otra.pk)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(AcademicPeriod.objects.get().university, self.otra)

    def test_el_admin_de_una_universidad_desactivada_no_tiene_acceso(self):
        self.prueba.is_active = False
        self.prueba.save()

        response = self.create()

        self.assertEqual(response.status_code, 403)
        self.assertFalse(AcademicPeriod.objects.exists())

    def test_el_superadmin_no_crea_en_una_universidad_desactivada(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)
        self.otra.is_active = False
        self.otra.save()

        response = self.create(university=self.otra.pk)

        self.assertEqual(response.status_code, 409)
        self.assertFalse(AcademicPeriod.objects.exists())


class ListAcademicPeriodsApiTests(TestCase):
    """Consultar los períodos por la API (E2-02): cada uno con sus fechas y su estado."""

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.admin = add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN)
        self.client.force_login(self.admin)

    def period_from_today(self, start_days, end_days, **fields):
        # Período con fechas relativas a hoy; el cierre de notas cae el día del término.
        today = timezone.localdate()
        return AcademicPeriod.objects.create(
            university=self.prueba,
            year=2026,
            term=AcademicPeriod.Term.FIRST,
            start_date=today + timedelta(days=start_days),
            grades_deadline=today + timedelta(days=end_days),
            end_date=today + timedelta(days=end_days),
            **fields,
        )

    def status_of(self, period):
        response = self.client.get(PERIODS_URL)
        self.assertEqual(response.status_code, 200)
        return {item['id']: item['status'] for item in response.json()}[period.pk]

    def test_el_admin_ve_solo_los_periodos_de_su_universidad(self):
        own = create_period(self.prueba)
        create_period(self.otra)

        response = self.client.get(PERIODS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item['id'] for item in response.json()], [own.pk])

    def test_cada_periodo_trae_sus_fechas_universidad_y_estado(self):
        create_period(self.prueba)

        response = self.client.get(PERIODS_URL)

        period = response.json()[0]
        self.assertEqual(period['code'], '2026-20')
        self.assertEqual(period['start_date'], '2026-08-01')
        self.assertEqual(period['grades_deadline'], '2026-12-15')
        self.assertEqual(period['end_date'], '2026-12-31')
        self.assertEqual(period['university'], {'id': self.prueba.pk, 'name': 'Universidad de Prueba'})
        self.assertIn('status', period)

    def test_sin_periodos_devuelve_una_lista_vacia(self):
        create_period(self.otra)

        response = self.client.get(PERIODS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_el_superadmin_ve_los_periodos_de_todas_las_universidades(self):
        own = create_period(self.prueba)
        other = create_period(self.otra)
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        response = self.client.get(PERIODS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertCountEqual([item['id'] for item in response.json()], [own.pk, other.pk])

    def test_un_profesor_no_puede_consultar_periodos(self):
        create_period(self.prueba)
        self.client.force_login(add_user(self.prueba, 'profesor', Role.PROFESSOR))

        response = self.client.get(PERIODS_URL)

        self.assertEqual(response.status_code, 403)

    def test_sin_sesion_no_se_puede_consultar(self):
        self.client.logout()

        response = self.client.get(PERIODS_URL)

        self.assertEqual(response.status_code, 403)

    def test_un_periodo_desactivado_aparece_como_inactive(self):
        period = self.period_from_today(-30, 30, is_active=False)

        self.assertEqual(self.status_of(period), 'inactive')

    def test_un_periodo_que_ya_termino_aparece_como_finished(self):
        period = self.period_from_today(-60, -1)

        self.assertEqual(self.status_of(period), 'finished')

    def test_un_periodo_que_aun_no_empieza_aparece_como_upcoming(self):
        period = self.period_from_today(1, 60)

        self.assertEqual(self.status_of(period), 'upcoming')

    def test_un_periodo_en_curso_aparece_como_current(self):
        period = self.period_from_today(-30, 30)

        self.assertEqual(self.status_of(period), 'current')

    def test_un_periodo_que_empieza_hoy_ya_es_current(self):
        period = self.period_from_today(0, 30)

        self.assertEqual(self.status_of(period), 'current')

    def test_un_periodo_que_termina_hoy_sigue_siendo_current(self):
        period = self.period_from_today(-30, 0)

        self.assertEqual(self.status_of(period), 'current')


class UpdateAcademicPeriodApiTests(TestCase):
    """Editar un período por la API (E2-03): fechas válidas y solo en la propia universidad."""

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.admin = add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN)
        self.client.force_login(self.admin)
        self.period = create_period(self.prueba)

    def url(self, period):
        return f'{PERIODS_URL}{period.pk}/'

    def edit(self, period=None, **fields):
        return self.client.patch(self.url(period or self.period), fields, format='json')

    def test_el_admin_ve_el_detalle_de_un_periodo_de_su_universidad(self):
        response = self.client.get(self.url(self.period))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['code'], '2026-20')
        self.assertIn('status', response.json())

    def test_el_admin_edita_las_fechas_y_el_cambio_se_ve_al_consultar(self):
        response = self.edit(start_date='2026-08-10', grades_deadline='2026-12-20', end_date='2027-01-15')

        self.assertEqual(response.status_code, 200)
        self.period.refresh_from_db()
        self.assertEqual(self.period.start_date, date(2026, 8, 10))
        self.assertEqual(self.period.grades_deadline, date(2026, 12, 20))
        self.assertEqual(self.period.end_date, date(2027, 1, 15))
        listed = self.client.get(PERIODS_URL).json()[0]
        self.assertEqual(listed['end_date'], '2027-01-15')

    def test_edita_solo_el_cierre_de_notas(self):
        response = self.edit(grades_deadline='2026-12-31')

        self.assertEqual(response.status_code, 200)
        self.period.refresh_from_db()
        self.assertEqual(self.period.grades_deadline, date(2026, 12, 31))
        self.assertEqual(self.period.start_date, date(2026, 8, 1))

    def test_rechaza_un_cierre_de_notas_fuera_del_periodo(self):
        response = self.edit(grades_deadline='2027-01-10')

        self.assertEqual(response.status_code, 400)
        self.assertIn('grades_deadline', response.json())
        self.period.refresh_from_db()
        self.assertEqual(self.period.grades_deadline, date(2026, 12, 15))

    def test_rechaza_un_termino_anterior_al_inicio(self):
        response = self.edit(end_date='2026-07-01')

        self.assertEqual(response.status_code, 400)
        self.assertIn('end_date', response.json())

    def test_rechaza_cambiar_a_un_anio_y_semestre_que_ya_existe(self):
        create_period(self.prueba, year=2027, term=AcademicPeriod.Term.FIRST)

        response = self.edit(year=2027, term=AcademicPeriod.Term.FIRST)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()['non_field_errors'], ['Esta universidad ya tiene un período con ese año y semestre.']
        )

    def test_puede_guardar_sin_cambiar_su_propio_anio_y_semestre(self):
        response = self.edit(year=2026, term=AcademicPeriod.Term.SECOND)

        self.assertEqual(response.status_code, 200)

    def test_no_cambia_el_semestre_de_un_periodo_con_secciones(self):
        Section.objects.create(course=create_course(self.prueba), academic_period=self.period, number=1)

        response = self.edit(year=2027, term=AcademicPeriod.Term.FIRST)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json(), {'detail': 'No se puede cambiar el año ni el semestre de un período con secciones.'}
        )
        self.period.refresh_from_db()
        self.assertEqual((self.period.year, self.period.term), (2026, AcademicPeriod.Term.SECOND))

    def test_edita_las_fechas_de_un_periodo_con_secciones(self):
        Section.objects.create(course=create_course(self.prueba), academic_period=self.period, number=1)

        response = self.edit(year=2026, term=AcademicPeriod.Term.SECOND, grades_deadline='2026-12-20')

        self.assertEqual(response.status_code, 200)
        self.period.refresh_from_db()
        self.assertEqual(self.period.grades_deadline, date(2026, 12, 20))

    def test_cambia_el_semestre_de_un_periodo_sin_secciones(self):
        response = self.edit(year=2027, term=AcademicPeriod.Term.FIRST)

        self.assertEqual(response.status_code, 200)
        self.period.refresh_from_db()
        self.assertEqual(self.period.code, '2027-10')

    def test_ignora_la_universidad_y_el_estado_que_vengan_en_el_body(self):
        response = self.edit(university=self.otra.pk, is_active=False)

        self.assertEqual(response.status_code, 200)
        self.period.refresh_from_db()
        self.assertEqual(self.period.university, self.prueba)
        self.assertTrue(self.period.is_active)

    def test_no_se_edita_un_periodo_desactivado(self):
        self.period.is_active = False
        self.period.save()

        response = self.edit(grades_deadline='2026-12-31')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'El período académico está desactivado.'})

    def test_un_periodo_de_otra_universidad_no_existe_para_el_admin(self):
        other = create_period(self.otra)

        self.assertEqual(self.client.get(self.url(other)).status_code, 404)
        self.assertEqual(self.edit(other, grades_deadline='2026-12-31').status_code, 404)
        other.refresh_from_db()
        self.assertEqual(other.grades_deadline, date(2026, 12, 15))

    def test_un_periodo_inexistente_responde_404(self):
        response = self.client.get(f'{PERIODS_URL}999999/')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El período académico no existe.'})

    def test_un_profesor_no_puede_editar_periodos(self):
        self.client.force_login(add_user(self.prueba, 'profesor', Role.PROFESSOR))

        response = self.edit(grades_deadline='2026-12-31')

        self.assertEqual(response.status_code, 403)

    def test_sin_sesion_no_se_puede_editar(self):
        self.client.logout()

        response = self.edit(grades_deadline='2026-12-31')

        self.assertEqual(response.status_code, 403)

    def test_el_superadmin_edita_un_periodo_de_cualquier_universidad(self):
        other = create_period(self.otra)
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        response = self.edit(other, grades_deadline='2026-12-31')

        self.assertEqual(response.status_code, 200)
        other.refresh_from_db()
        self.assertEqual(other.grades_deadline, date(2026, 12, 31))

    def test_el_superadmin_no_edita_en_una_universidad_desactivada(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)
        self.prueba.is_active = False
        self.prueba.save()

        response = self.edit(grades_deadline='2026-12-31')

        self.assertEqual(response.status_code, 409)


class PeriodAvailabilityApiTests(TestCase):
    """Desactivar, reactivar y eliminar un período por la API (E2-04)."""

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.admin = add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN)
        self.client.force_login(self.admin)
        self.period = create_period(self.prueba)

    def url(self, period, action=''):
        return f'{PERIODS_URL}{period.pk}/{action}'

    def deactivate(self, period=None):
        return self.client.post(self.url(period or self.period, 'deactivate/'))

    def activate(self, period=None):
        return self.client.post(self.url(period or self.period, 'activate/'))

    def delete(self, period=None):
        return self.client.delete(self.url(period or self.period))

    def retire(self, period=None):
        period = period or self.period
        period.is_active = False
        period.save()

    def login_superadmin(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

    def test_desactiva_el_periodo_y_la_consulta_lo_muestra_inactive(self):
        response = self.deactivate()

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.period.refresh_from_db()
        self.assertFalse(self.period.is_active)
        self.assertEqual(self.client.get(PERIODS_URL).json()[0]['status'], 'inactive')

    def test_reactiva_el_periodo(self):
        self.retire()

        response = self.activate()

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.period.refresh_from_db()
        self.assertTrue(self.period.is_active)

    def test_no_reactiva_en_una_universidad_desactivada(self):
        self.retire()
        self.login_superadmin()
        self.prueba.is_active = False
        self.prueba.save()

        response = self.activate()

        self.assertEqual(response.status_code, 409)
        self.period.refresh_from_db()
        self.assertFalse(self.period.is_active)

    def test_no_se_elimina_un_periodo_activo(self):
        response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Primero hay que desactivar el período académico.'})
        self.assertTrue(AcademicPeriod.objects.filter(pk=self.period.pk).exists())

    def test_elimina_un_periodo_desactivado_sin_secciones(self):
        self.retire()

        response = self.delete()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(AcademicPeriod.objects.filter(pk=self.period.pk).exists())
        self.assertEqual(self.client.get(PERIODS_URL).json(), [])

    def test_no_se_elimina_un_periodo_con_secciones(self):
        Section.objects.create(course=create_course(self.prueba), academic_period=self.period, number=1)
        self.retire()

        response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json(), {'detail': 'El período académico tiene secciones; no se puede eliminar.'}
        )
        self.assertTrue(AcademicPeriod.objects.filter(pk=self.period.pk).exists())

    def test_un_periodo_desactivado_no_sirve_para_nuevas_secciones(self):
        self.deactivate()
        self.period.refresh_from_db()
        section = Section(course=create_course(self.prueba), academic_period=self.period, number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertIn('academic_period', error.exception.message_dict)

    def test_un_periodo_de_otra_universidad_no_existe_para_el_admin(self):
        other = create_period(self.otra)

        self.assertEqual(self.deactivate(other).status_code, 404)
        self.retire(other)
        self.assertEqual(self.activate(other).status_code, 404)
        self.assertEqual(self.delete(other).status_code, 404)
        other.refresh_from_db()
        self.assertFalse(other.is_active)

    def test_un_profesor_no_puede_desactivar_reactivar_ni_eliminar(self):
        self.client.force_login(add_user(self.prueba, 'profesor', Role.PROFESSOR))

        self.assertEqual(self.deactivate().status_code, 403)
        self.assertEqual(self.activate().status_code, 403)
        self.assertEqual(self.delete().status_code, 403)

    def test_sin_sesion_no_se_puede_desactivar(self):
        self.client.logout()

        self.assertEqual(self.deactivate().status_code, 403)

    def test_el_superadmin_desactiva_y_elimina_un_periodo_de_cualquier_universidad(self):
        other = create_period(self.otra)
        self.login_superadmin()

        self.assertEqual(self.deactivate(other).status_code, 200)
        self.assertEqual(self.delete(other).status_code, 204)
        self.assertFalse(AcademicPeriod.objects.filter(pk=other.pk).exists())


class DemoFixtureTests(TestCase):
    def load(self):
        call_command('loaddata', *DEMO_FIXTURES, verbosity=0)

    def test_carga_periodos_de_la_universidad_de_prueba(self):
        self.load()

        codes = [period.code for period in AcademicPeriod.objects.filter(university__domain='prueba.cl')]
        self.assertEqual(codes, ['2027-10', '2026-20'])

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(AcademicPeriod.objects.count(), 2)

    def test_se_puede_cargar_aunque_un_periodo_este_desactivado(self):
        self.load()
        AcademicPeriod.objects.filter(year=2027).update(is_active=False)

        self.load()

        self.assertEqual(AcademicPeriod.objects.count(), 2)
