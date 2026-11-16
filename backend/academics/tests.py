from datetime import date, timedelta
from pathlib import Path
from unittest import mock

from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.db import IntegrityError, connection, transaction
from django.db.models import ProtectedError
from django.db.models.signals import post_save
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from accounts.scoping import filter_by_university
from institutions.models import University
from organization.models import Faculty, Program
from syllabus.models import CourseSyllabus
from user_management.models import UserProfile

from .models import (
    MAX_SECTION_CAPACITY,
    AcademicPeriod,
    Course,
    Enrollment,
    Section,
    SectionSupportStaffMember,
    TeachingStaffMember,
)
from .serializers import (
    CODE_TAKEN,
    PERIOD_INACTIVE,
    PERIOD_NOT_FOUND,
    PROFESSOR_NOT_IN_STAFF,
    STAFF_MEMBER_EXISTS,
    STUDENT_ALREADY_ENROLLED,
    NewSectionsSerializer,
    TeachingStaffMemberSerializer,
)
from .services import create_sections
from .views import NOT_AN_INTEGER, SECTION_INACTIVE

PERIODS_URL = '/api/academics/periods/'
# Los períodos de prueba son de la universidad de prueba de institutions.
BACKEND_DIR = Path(__file__).resolve().parent.parent
# Los cursos y secciones de prueba usan la carrera de organization y los usuarios de
# accounts y user_management.
DEMO_FIXTURES = [
    BACKEND_DIR / 'institutions' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'organization' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'accounts' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'user_management' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'academics' / 'fixtures' / 'demo.json',
]
COURSES_URL = '/api/academics/courses/'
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


def create_program(university, name='Ingeniería Civil en Computación', faculty_name='Facultad de Ingeniería'):
    # get_or_create: varios cursos de la misma universidad comparten su carrera por defecto.
    faculty, _ = Faculty.objects.get_or_create(university=university, name=faculty_name)
    program, _ = Program.objects.get_or_create(faculty=faculty, name=name)
    return program


def create_course(university, code='ICC4204', name='Introducción a la Ingeniería de Software', program=None, **fields):
    # El curso queda en `program` o, si no se indica, en la carrera por defecto de la universidad.
    program = program or create_program(university)
    return Course.objects.create(program=program, code=code, name=name, **fields)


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
        self.program = create_program(self.prueba)

    def test_guarda_la_sigla_en_mayusculas_y_sin_espacios_en_los_extremos(self):
        course = create_course(self.prueba, code=' icc4204 ')

        self.assertEqual(course.code, 'ICC4204')

    def test_clean_normaliza_la_sigla(self):
        course = Course(program=self.program, code=' icc4204 ', name='Introducción a la Ingeniería de Software')

        course.full_clean()

        self.assertEqual(course.code, 'ICC4204')

    def test_exige_la_carrera(self):
        course = Course(code='ICC4204', name='Introducción a la Ingeniería de Software')

        with self.assertRaises(ValidationError) as error:
            course.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['program'])

    def test_se_crea_activo_en_su_carrera(self):
        course = create_course(self.prueba)

        self.assertTrue(course.is_active)
        self.assertEqual(list(self.program.courses.all()), [course])

    def test_no_se_puede_borrar_una_carrera_con_cursos(self):
        create_course(self.prueba)

        with self.assertRaises(ProtectedError):
            self.program.delete()

    def test_se_muestra_con_sigla_y_nombre(self):
        course = Course(code='ICC4204', name='Introducción a la Ingeniería de Software')

        self.assertEqual(str(course), 'ICC4204 · Introducción a la Ingeniería de Software')


class CourseUniqueCodeTests(TestCase):
    """La sigla no se repite dentro de una carrera, ni con un curso desactivado (E2-05)."""

    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.program = create_program(self.prueba)
        create_course(self.prueba)

    def test_la_base_de_datos_rechaza_la_misma_sigla_en_la_misma_carrera(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            create_course(self.prueba, name='Otro nombre')

    def test_full_clean_informa_la_sigla_repetida_aunque_cambien_mayusculas_y_espacios(self):
        course = Course(program=self.program, code=' icc4204', name='Otro nombre')

        with self.assertRaises(ValidationError) as error:
            course.full_clean()

        self.assertIn('Ya existe un curso con esa sigla en esta carrera.', error.exception.messages)

    def test_la_sigla_de_un_curso_desactivado_no_se_libera(self):
        Course.objects.update(is_active=False)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_course(self.prueba, name='Otro nombre')

    def test_se_puede_repetir_la_sigla_en_otra_carrera_de_la_misma_universidad(self):
        otra_carrera = create_program(self.prueba, name='Ingeniería Civil Industrial')
        course = Course(program=otra_carrera, code='ICC4204', name='Introducción a la Ingeniería de Software')

        course.full_clean()
        course.save()

    def test_se_puede_repetir_la_sigla_en_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        course = Course(program=create_program(otra), code='ICC4204', name='Introducción a la Ingeniería de Software')

        course.full_clean()
        course.save()


class CourseScopingTests(TestCase):
    """Los cursos se filtran por la universidad de la facultad de su carrera."""

    def test_cada_universidad_ve_solo_sus_cursos(self):
        prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        propio = create_course(prueba)
        create_course(otra)
        admin = add_user(prueba, 'admin', Role.UNIVERSITY_ADMIN)

        self.assertEqual(list(filter_by_university(Course.objects.all(), admin)), [propio])


class SectionModelTests(AcademicsTestCase):
    def test_queda_asociada_a_su_curso_y_periodo(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)

        self.assertTrue(section.is_active)
        self.assertEqual(list(self.course.sections.all()), [section])
        self.assertEqual(list(self.period.sections.all()), [section])

    def test_el_profesor_puede_quedar_vacio(self):
        section = Section(course=self.course, academic_period=self.period, number=1, capacity=45)

        section.full_clean()
        section.save()

        self.assertIsNone(section.professor)

    def test_queda_asociada_a_su_profesor(self):
        professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)

        section = Section.objects.create(
            course=self.course, academic_period=self.period, number=1, capacity=45, professor=professor
        )

        self.assertEqual(list(professor.taught_sections.all()), [section])

    def test_se_muestra_con_sigla_periodo_y_numero(self):
        section = Section(course=self.course, academic_period=self.period, number=2, capacity=45)

        self.assertEqual(str(section), 'ICC4204 · 2026-20 · sección 2')

    def test_el_numero_debe_ser_mayor_que_cero(self):
        section = Section(course=self.course, academic_period=self.period, number=0, capacity=45)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertIn('number', error.exception.message_dict)

    def test_guarda_los_cupos(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)

        section.refresh_from_db()
        self.assertEqual(section.capacity, 45)

    def test_los_cupos_son_obligatorios(self):
        section = Section(course=self.course, academic_period=self.period, number=1)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['capacity'])

    def test_los_cupos_deben_ser_mayores_que_cero(self):
        section = Section(course=self.course, academic_period=self.period, number=1, capacity=0)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['capacity'])

    def test_acepta_el_maximo_de_cupos(self):
        section = Section(course=self.course, academic_period=self.period, number=1, capacity=MAX_SECTION_CAPACITY)

        section.full_clean()

    def test_rechaza_cupos_sobre_el_maximo(self):
        # E2-11: una sección tiene como máximo 200 cupos.
        section = Section(
            course=self.course, academic_period=self.period, number=1, capacity=MAX_SECTION_CAPACITY + 1
        )

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['capacity'])

    def test_sin_curso_ni_periodo_informa_los_campos_obligatorios(self):
        # clean() no debe fallar con otra excepción cuando faltan las relaciones.
        section = Section(number=1, capacity=45)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertIn('course', error.exception.message_dict)
        self.assertIn('academic_period', error.exception.message_dict)


class SectionUniqueNumberTests(AcademicsTestCase):
    """El número de sección no se repite para un mismo curso y período."""

    def setUp(self):
        super().setUp()
        Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)

    def test_la_base_de_datos_rechaza_el_mismo_numero_en_el_mismo_curso_y_periodo(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)

    def test_full_clean_informa_el_numero_repetido(self):
        section = Section(course=self.course, academic_period=self.period, number=1, capacity=45)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertIn(
            'Ya existe una sección con ese curso, período académico y número.',
            error.exception.messages,
        )

    def test_se_puede_repetir_el_numero_en_otro_periodo(self):
        other_period = create_period(self.prueba, year=2027, term=AcademicPeriod.Term.FIRST)
        section = Section(course=self.course, academic_period=other_period, number=1, capacity=45)

        section.full_clean()
        section.save()

    def test_se_puede_repetir_el_numero_en_otro_curso(self):
        other_course = create_course(self.prueba, code='ICC1001', name='Programación')
        section = Section(course=other_course, academic_period=self.period, number=1, capacity=45)

        section.full_clean()
        section.save()


class ProtectedDeleteTests(AcademicsTestCase):
    """No se borra un curso, un período ni un profesor que tenga secciones."""

    def setUp(self):
        super().setUp()
        self.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)
        Section.objects.create(
            course=self.course, academic_period=self.period, number=1, capacity=45, professor=self.professor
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
        section = Section(course=self.course, academic_period=self.period, number=1, capacity=45)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['course'])

    def test_rechaza_crear_una_seccion_de_un_periodo_desactivado(self):
        self.period.is_active = False
        self.period.save()
        section = Section(course=self.course, academic_period=self.period, number=1, capacity=45)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['academic_period'])

    def test_informa_los_dos_errores_juntos(self):
        self.course.is_active = False
        self.course.save()
        self.period.is_active = False
        self.period.save()
        section = Section(course=self.course, academic_period=self.period, number=1, capacity=45)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(set(error.exception.message_dict), {'course', 'academic_period'})

    def test_se_puede_editar_una_seccion_de_un_curso_y_periodo_desactivados(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)
        self.course.is_active = False
        self.course.save()
        self.period.is_active = False
        self.period.save()
        section.refresh_from_db()

        section.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)
        section.number = 2
        section.full_clean()

    def test_rechaza_mover_una_seccion_a_un_curso_desactivado(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)
        retired_course = create_course(self.prueba, code='ICC1001', name='Programación', is_active=False)

        section.course = retired_course
        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['course'])

    def test_rechaza_mover_una_seccion_a_un_periodo_desactivado(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)
        retired_period = create_period(self.prueba, year=2025, is_active=False)

        section.academic_period = retired_period
        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['academic_period'])

    def test_una_seccion_que_ya_no_existe_en_la_base_se_valida_como_nueva(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)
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
        section = Section(course=self.other_course, academic_period=self.period, number=1, capacity=45)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(
            error.exception.message_dict,
            {'course': ['El curso debe ser de la misma universidad que el período académico.']},
        )

    def test_rechaza_mover_una_seccion_a_un_curso_de_otra_universidad(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)

        section.course = self.other_course
        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(list(error.exception.message_dict), ['course'])

    def test_junta_el_error_de_universidad_con_el_de_curso_desactivado(self):
        self.other_course.is_active = False
        self.other_course.save()
        section = Section(course=self.other_course, academic_period=self.period, number=1, capacity=45)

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
        self.section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)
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
            course=create_course(self.otra), academic_period=create_period(self.otra), number=1, capacity=45
        )
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)

        self.assertCountEqual(self.visible_sections(superadmin), [self.section, other_section])


class CreateSectionsServiceTests(AcademicsTestCase):
    """create_sections crea las secciones 1 a n de un curso en un período (E2-11)."""

    def test_crea_las_secciones_numeradas_desde_uno_con_los_mismos_cupos(self):
        create_sections(self.course, self.period, 3, 45)

        sections = Section.objects.filter(course=self.course, academic_period=self.period).order_by('number')
        self.assertEqual([section.number for section in sections], [1, 2, 3])
        self.assertEqual({section.capacity for section in sections}, {45})

    def test_devuelve_las_secciones_creadas_en_orden(self):
        sections = create_sections(self.course, self.period, 3, 45)

        self.assertEqual([section.number for section in sections], [1, 2, 3])
        self.assertTrue(all(section.pk for section in sections))

    def test_las_secciones_quedan_asociadas_al_curso_carrera_facultad_y_periodo(self):
        # Criterio 2 de E2-11: la carrera y la facultad se alcanzan por el curso.
        section = create_sections(self.course, self.period, 1, 45)[0]
        section.refresh_from_db()

        self.assertEqual(section.course, self.course)
        self.assertEqual(section.academic_period, self.period)
        self.assertEqual(section.course.program, self.course.program)
        self.assertEqual(section.course.program.faculty, self.course.program.faculty)

    def test_las_secciones_quedan_activas_y_sin_profesor(self):
        for section in create_sections(self.course, self.period, 2, 45):
            section.refresh_from_db()
            self.assertTrue(section.is_active)
            self.assertIsNone(section.professor)

    def test_con_una_seccion_crea_solo_la_numero_uno(self):
        create_sections(self.course, self.period, 1, 45)

        self.assertEqual(list(Section.objects.values_list('number', flat=True)), [1])

    def test_no_toca_las_secciones_de_otro_curso(self):
        other_course = create_course(self.prueba, code='ICC1001', name='Programación')
        Section.objects.create(course=other_course, academic_period=self.period, number=1, capacity=30)

        create_sections(self.course, self.period, 2, 45)

        self.assertEqual(Section.objects.get(course=other_course).capacity, 30)
        self.assertEqual(Section.objects.filter(course=self.course).count(), 2)


class NewSectionsSerializerTests(AcademicsTestCase):
    """
    Valida el período, la cantidad de secciones y los cupos antes de crearlas
    (E2-11): hasta 20 secciones y hasta 200 cupos por sección.
    """

    def validate(self, **fields):
        data = {'academic_period': self.period.pk, 'section_count': 3, 'capacity': 45}
        data.update(fields)
        data = {key: value for key, value in data.items() if value is not None}
        serializer = NewSectionsSerializer(data=data, context={'program': self.course.program})
        serializer.is_valid()
        return serializer

    def test_acepta_datos_validos_y_entrega_el_periodo(self):
        serializer = self.validate()

        self.assertEqual(serializer.errors, {})
        self.assertEqual(
            serializer.validated_data,
            {'academic_period': self.period, 'section_count': 3, 'capacity': 45},
        )

    def test_acepta_los_maximos(self):
        serializer = self.validate(section_count=20, capacity=200)

        self.assertEqual(serializer.errors, {})

    def test_acepta_numeros_como_texto(self):
        # Los formularios suelen mandar los números como texto.
        serializer = self.validate(academic_period=str(self.period.pk), section_count='3', capacity='45')

        self.assertEqual(serializer.errors, {})

    def test_los_tres_campos_son_obligatorios(self):
        serializer = NewSectionsSerializer(data={}, context={'program': self.course.program})

        self.assertFalse(serializer.is_valid())
        self.assertEqual(set(serializer.errors), {'academic_period', 'section_count', 'capacity'})

    def test_rechaza_cantidades_de_secciones_fuera_de_rango_o_no_numericas(self):
        for value in (0, -1, 21, 'abc', 2.5, ''):
            with self.subTest(section_count=value):
                self.assertEqual(list(self.validate(section_count=value).errors), ['section_count'])

    def test_rechaza_cupos_fuera_de_rango_o_no_numericos(self):
        for value in (0, -5, 201, 'abc', 2.5, ''):
            with self.subTest(capacity=value):
                self.assertEqual(list(self.validate(capacity=value).errors), ['capacity'])

    def test_rechaza_un_periodo_que_no_existe(self):
        serializer = self.validate(academic_period=999999)

        self.assertEqual(serializer.errors, {'academic_period': [PERIOD_NOT_FOUND]})

    def test_un_periodo_de_otra_universidad_no_existe_para_la_carrera(self):
        # Criterio 3 de E2-11: no se crean secciones fuera de la universidad de la carrera.
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        other_period = create_period(otra)

        serializer = self.validate(academic_period=other_period.pk)

        self.assertEqual(serializer.errors, {'academic_period': [PERIOD_NOT_FOUND]})

    def test_rechaza_un_periodo_desactivado(self):
        retired = create_period(self.prueba, year=2025, is_active=False)

        serializer = self.validate(academic_period=retired.pk)

        self.assertEqual(serializer.errors, {'academic_period': [PERIOD_INACTIVE]})

    def test_rechaza_un_periodo_que_no_es_numero(self):
        serializer = self.validate(academic_period='abc')

        self.assertEqual(list(serializer.errors), ['academic_period'])

    def test_informa_todos_los_errores_juntos(self):
        serializer = self.validate(academic_period=999999, section_count=0, capacity=500)

        self.assertEqual(set(serializer.errors), {'academic_period', 'section_count', 'capacity'})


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


class ProgramAdminPeriodsApiTests(TestCase):
    """
    El Admin de Carrera consulta los períodos de su universidad, para elegir en
    cuál crear las secciones (E2-11), pero no los crea, edita ni desactiva.
    """

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.period = create_period(self.prueba)
        self.program_admin = User.objects.create_user('jefe@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(
            user=self.program_admin, role=Role.PROGRAM_ADMIN, program=create_program(self.prueba)
        )
        self.client.force_login(self.program_admin)

    def test_ve_solo_los_periodos_de_su_universidad(self):
        create_period(self.otra)

        response = self.client.get(PERIODS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item['id'] for item in response.json()], [self.period.pk])

    def test_ve_tambien_los_periodos_desactivados(self):
        # La API los entrega con su estado; el formulario de crear curso muestra solo los activos.
        retired = create_period(self.prueba, year=2025, is_active=False)

        response = self.client.get(PERIODS_URL)

        self.assertEqual(
            {item['id']: item['status'] for item in response.json()}[retired.pk],
            'inactive',
        )

    def test_no_puede_crear_periodos(self):
        response = self.client.post(
            PERIODS_URL,
            {
                'year': 2027,
                'term': AcademicPeriod.Term.FIRST,
                'start_date': '2027-03-01',
                'grades_deadline': '2027-07-15',
                'end_date': '2027-07-31',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(AcademicPeriod.objects.filter(year=2027).exists())

    def test_no_puede_ver_editar_ni_eliminar_un_periodo(self):
        url = f'{PERIODS_URL}{self.period.pk}/'
        for method in ('get', 'patch', 'delete'):
            with self.subTest(method=method):
                self.assertEqual(getattr(self.client, method)(url, format='json').status_code, 403)
        self.assertTrue(AcademicPeriod.objects.filter(pk=self.period.pk).exists())

    def test_no_puede_desactivar_ni_activar_un_periodo(self):
        for action in ('deactivate', 'activate'):
            with self.subTest(action=action):
                response = self.client.post(f'{PERIODS_URL}{self.period.pk}/{action}/')
                self.assertEqual(response.status_code, 403)
        self.period.refresh_from_db()
        self.assertTrue(self.period.is_active)

    def test_el_admin_de_universidad_sigue_creando_periodos(self):
        self.client.force_login(add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN))

        response = self.client.post(
            PERIODS_URL,
            {
                'year': 2027,
                'term': AcademicPeriod.Term.FIRST,
                'start_date': '2027-03-01',
                'grades_deadline': '2027-07-15',
                'end_date': '2027-07-31',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201)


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

    def test_si_falla_algo_que_reacciona_al_guardar_el_periodo_no_cambia(self):
        def falla(sender, **kwargs):
            raise RuntimeError('falla al reaccionar al cambio')

        post_save.connect(falla, sender=AcademicPeriod)
        self.addCleanup(post_save.disconnect, falla, sender=AcademicPeriod)

        with self.assertRaises(RuntimeError):
            self.edit(grades_deadline='2026-12-31')

        self.period.refresh_from_db()
        self.assertEqual(self.period.grades_deadline, date(2026, 12, 15))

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
        Section.objects.create(course=create_course(self.prueba), academic_period=self.period, number=1, capacity=45)

        response = self.edit(year=2027, term=AcademicPeriod.Term.FIRST)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json(), {'detail': 'No se puede cambiar el año ni el semestre de un período con secciones.'}
        )
        self.period.refresh_from_db()
        self.assertEqual((self.period.year, self.period.term), (2026, AcademicPeriod.Term.SECOND))

    def test_edita_las_fechas_de_un_periodo_con_secciones(self):
        Section.objects.create(course=create_course(self.prueba), academic_period=self.period, number=1, capacity=45)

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
        Section.objects.create(course=create_course(self.prueba), academic_period=self.period, number=1, capacity=45)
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
        section = Section(course=create_course(self.prueba), academic_period=self.period, number=1, capacity=45)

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
        self.assertEqual(codes, ['2027-10', '2026-20', '2026-10'])

    def test_carga_un_curso_con_dos_secciones_de_distintos_profesores(self):
        self.load()

        sections = Section.objects.filter(course__code='ICC3003').order_by('number')
        self.assertEqual(
            [(section.number, section.professor.email) for section in sections],
            [(1, 'profesor@prueba.cl'), (2, 'profesor2@prueba.cl')],
        )

    def test_carga_el_ayudante_y_el_corrector_en_una_seccion(self):
        self.load()

        section = Section.objects.get(course__code='ICC1001', academic_period__year=2026, academic_period__term='20')
        self.assertEqual(
            set(section.support_staff.values_list('user__email', 'role')),
            {('ayudante@prueba.cl', 'teaching_assistant'), ('corrector@prueba.cl', 'grader')},
        )

    def test_carga_una_segunda_facultad_en_la_universidad_de_prueba(self):
        # Para que los reportes por facultad y por carrera (E10-05 y E10-06) tengan qué comparar.
        self.load()

        section = Section.objects.get(course__code='PSI1001')
        self.assertEqual(
            (section.course.program.name, section.course.program.faculty.name, section.professor.email),
            ('Psicología', 'Facultad de Ciencias Sociales', 'profesor3@prueba.cl'),
        )
        self.assertEqual(
            set(section.enrollments.values_list('student__email', flat=True)), {'alumno2@prueba.cl', 'alumno3@prueba.cl'}
        )

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(AcademicPeriod.objects.count(), 4)
        self.assertEqual(TeachingStaffMember.objects.count(), 4)
        self.assertEqual(Course.objects.count(), 5)
        self.assertEqual(Section.objects.count(), 7)
        self.assertEqual(Enrollment.objects.count(), 12)
        self.assertEqual(SectionSupportStaffMember.objects.count(), 2)

    def test_se_puede_cargar_aunque_un_periodo_este_desactivado(self):
        self.load()
        AcademicPeriod.objects.filter(year=2027).update(is_active=False)

        self.load()

        self.assertEqual(AcademicPeriod.objects.count(), 4)


def course_url(course):
    return f'{COURSES_URL}{course.pk}/'


class CourseApiTestCase(TestCase):
    """
    Base de los tests de la API de cursos (E2-05, E2-06).

    Por defecto la sesión es del SuperAdmin, que indica la carrera en el body. Los
    tests del Admin de Carrera inician sesión con `add_program_admin`.
    """

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.program = create_program(self.prueba)
        self.otra_program = create_program(self.otra, name='Ingeniería Comercial', faculty_name='Facultad de Economía')
        # Desde E2-11 todo curso nace con secciones en un período de su universidad.
        self.period = create_period(self.prueba)
        self.otra_period = create_period(self.otra)
        self.superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=self.superadmin, role=Role.SUPERADMIN)
        self.client.force_login(self.superadmin)

    def add_program_admin(self, program, name='jefe'):
        university = program.faculty.university
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
        RoleAssignment.objects.create(user=user, role=Role.PROGRAM_ADMIN, program=program)
        return user

    def create(self, **body):
        # Por defecto crea ICC4204 en la carrera de la Universidad de Prueba, con una
        # sección de 45 cupos en su período 2026-20; None quita el campo del body.
        values = {
            'code': 'ICC4204',
            'name': 'Introducción a la Ingeniería de Software',
            'program': self.program.pk,
            'academic_period': self.period.pk,
            'section_count': 1,
            'capacity': 45,
        }
        values.update(body)
        values = {key: value for key, value in values.items() if value is not None}
        return self.client.post(COURSES_URL, values, format='json')


class CoursePermissionTests(CourseApiTestCase):
    """Solo el Admin de Carrera y el SuperAdmin crean y consultan cursos."""

    def setUp(self):
        super().setUp()
        self.course = create_course(self.prueba)

    def requests(self):
        return [
            ('get', COURSES_URL),
            ('post', COURSES_URL),
            ('get', course_url(self.course)),
        ]

    def test_rechaza_sin_sesion(self):
        self.client.logout()
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_rechaza_a_usuarios_sin_el_rol(self):
        for role in (Role.UNIVERSITY_ADMIN, Role.PROFESSOR, Role.STUDENT):
            self.client.force_login(add_user(self.prueba, role.value, role))
            for method, url in self.requests():
                with self.subTest(role=role, method=method, url=url):
                    self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_un_usuario_sin_el_rol_no_crea_cursos(self):
        self.client.force_login(add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN))

        self.create(code='ICC9999')

        self.assertFalse(Course.objects.filter(code='ICC9999').exists())

    def test_permite_al_superadmin(self):
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertNotEqual(getattr(self.client, method)(url).status_code, 403)

    def test_permite_al_admin_de_carrera(self):
        self.client.force_login(self.add_program_admin(self.program))
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertNotEqual(getattr(self.client, method)(url).status_code, 403)


class CreateCourseTests(CourseApiTestCase):
    """E2-05 · Crear curso."""

    def test_el_superadmin_crea_un_curso_activo_en_la_carrera_indicada(self):
        response = self.create(program=self.otra_program.pk, academic_period=self.otra_period.pk)

        self.assertEqual(response.status_code, 201)
        course = Course.objects.get()
        section = course.sections.get()
        self.assertEqual(
            response.json(),
            {
                'id': course.pk,
                'code': 'ICC4204',
                'name': 'Introducción a la Ingeniería de Software',
                'is_active': True,
                'program': {'id': self.otra_program.pk, 'name': 'Ingeniería Comercial'},
                'faculty': {'id': self.otra_program.faculty_id, 'name': 'Facultad de Economía'},
                'university': {'id': self.otra.pk, 'name': 'Otra Universidad'},
                'sections': [
                    {
                        'id': section.pk,
                        'number': 1,
                        'capacity': 45,
                        'is_active': True,
                        'academic_period': {
                            'id': self.otra_period.pk,
                            'code': '2026-20',
                            'start_date': '2026-08-01',
                            'end_date': '2026-12-31',
                        },
                        'professor': None,
                    },
                ],
            },
        )
        self.assertEqual(course.program, self.otra_program)
        self.assertTrue(course.is_active)

    def test_normaliza_la_sigla(self):
        response = self.create(code=' icc4204 ')

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['code'], 'ICC4204')
        self.assertEqual(Course.objects.get().code, 'ICC4204')

    def test_ignora_is_active_y_university_del_body(self):
        response = self.create(is_active=False, university=self.otra.pk)

        self.assertEqual(response.status_code, 201)
        course = Course.objects.get()
        self.assertTrue(course.is_active)
        self.assertEqual(course.program, self.program)

    def test_no_permite_una_sigla_repetida_en_la_misma_carrera(self):
        self.create()

        response = self.create(name='Otro nombre')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'code': [CODE_TAKEN]})
        self.assertEqual(Course.objects.filter(program=self.program).count(), 1)

    def test_no_permite_la_sigla_repetida_aunque_venga_en_minusculas_y_con_espacios(self):
        self.create()

        response = self.create(code=' icc4204 ', name='Otro nombre')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'code': [CODE_TAKEN]})

    def test_no_permite_la_sigla_de_un_curso_desactivado(self):
        create_course(self.prueba, is_active=False)

        response = self.create(name='Otro nombre')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'code': [CODE_TAKEN]})

    def test_permite_la_misma_sigla_en_otra_carrera_de_la_misma_universidad(self):
        self.create()
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')

        response = self.create(program=industrial.pk)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(Course.objects.filter(code='ICC4204').count(), 2)

    def test_permite_la_misma_sigla_en_otra_universidad(self):
        self.create()

        response = self.create(program=self.otra_program.pk, academic_period=self.otra_period.pk)

        self.assertEqual(response.status_code, 201)

    def test_informa_la_sigla_y_el_nombre_si_faltan(self):
        response = self.create(code=None, name=None)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'code', 'name'})
        self.assertFalse(Course.objects.exists())

    def test_rechaza_una_sigla_o_un_nombre_en_blanco(self):
        response = self.create(code='   ', name='')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'code', 'name'})

    def test_rechaza_una_sigla_de_mas_de_20_caracteres(self):
        response = self.create(code='A' * 21)

        self.assertEqual(response.status_code, 400)
        self.assertIn('code', response.json())

    def test_el_superadmin_debe_indicar_la_carrera(self):
        response = self.create(program=None)

        self.assertEqual(response.status_code, 400)
        self.assertIn('program', response.json())
        self.assertFalse(Course.objects.exists())

    def test_el_superadmin_recibe_404_con_una_carrera_inexistente(self):
        response = self.create(program=999999)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La carrera no existe.'})
        self.assertFalse(Course.objects.exists())

    def test_el_superadmin_recibe_400_con_una_carrera_que_no_es_un_numero(self):
        response = self.create(program='abc')

        self.assertEqual(response.status_code, 400)
        self.assertIn('program', response.json())

    def test_no_crea_en_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()

        response = self.create()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertFalse(Course.objects.exists())

    def test_no_crea_en_una_facultad_desactivada(self):
        self.program.faculty.is_active = False
        self.program.faculty.save()

        response = self.create()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La facultad está desactivada.'})
        self.assertFalse(Course.objects.exists())

    def test_no_crea_en_una_carrera_desactivada(self):
        self.program.is_active = False
        self.program.save()

        response = self.create()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La carrera está desactivada.'})
        self.assertFalse(Course.objects.exists())

    def test_el_curso_creado_sirve_para_crear_secciones_en_los_periodos_de_la_universidad(self):
        period = create_period(self.prueba, year=2027)

        response = self.create()

        course = Course.objects.get(pk=response.json()['id'])
        section = Section(course=course, academic_period=period, number=1, capacity=45)
        section.full_clean()
        section.save()


class CourseDetailTests(CourseApiTestCase):
    """Detalle de un curso, que muestra la pantalla posterior a crearlo (E2-05)."""

    def test_muestra_los_datos_del_curso_con_su_carrera_facultad_y_universidad(self):
        course = create_course(self.prueba)

        response = self.client.get(course_url(course))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                'id': course.pk,
                'code': 'ICC4204',
                'name': 'Introducción a la Ingeniería de Software',
                'is_active': True,
                'program': {'id': self.program.pk, 'name': 'Ingeniería Civil en Computación'},
                'faculty': {'id': self.program.faculty_id, 'name': 'Facultad de Ingeniería'},
                'university': {'id': self.prueba.pk, 'name': 'Universidad de Prueba'},
                'sections': [],
            },
        )

    def test_muestra_un_curso_desactivado_con_su_estado(self):
        course = create_course(self.prueba, is_active=False)

        response = self.client.get(course_url(course))

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])

    def test_el_superadmin_ve_cursos_de_cualquier_universidad(self):
        course = create_course(self.otra, program=self.otra_program)

        response = self.client.get(course_url(course))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['university']['id'], self.otra.pk)

    def test_responde_404_si_el_curso_no_existe(self):
        response = self.client.get(f'{COURSES_URL}999999/')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El curso no existe.'})


class ProgramAdminCourseTests(CourseApiTestCase):
    """E2-05 como Admin de Carrera: crea y ve solo los cursos de su carrera (criterios 1 a 3)."""

    def setUp(self):
        super().setUp()
        self.client.force_login(self.add_program_admin(self.program))

    def test_crea_el_curso_en_su_carrera_sin_indicarla(self):
        response = self.create(program=None)

        self.assertEqual(response.status_code, 201)
        course = Course.objects.get()
        self.assertEqual(course.program, self.program)
        self.assertEqual(response.json()['faculty'], {'id': self.program.faculty_id, 'name': 'Facultad de Ingeniería'})

    def test_no_crea_cursos_en_otra_carrera_aunque_la_envie(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')

        for program in (industrial, self.otra_program):
            with self.subTest(program=program.name):
                response = self.create(code=f'X{program.pk}', program=program.pk)

                self.assertEqual(response.status_code, 201)
                self.assertEqual(Course.objects.get(pk=response.json()['id']).program, self.program)
        self.assertFalse(Course.objects.exclude(program=self.program).exists())

    def test_no_permite_una_sigla_repetida_en_su_carrera(self):
        self.create()

        response = self.create(name='Otro nombre')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'code': [CODE_TAKEN]})

    def test_no_crea_si_su_carrera_esta_desactivada(self):
        self.program.is_active = False
        self.program.save()

        response = self.create()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La carrera está desactivada.'})
        self.assertFalse(Course.objects.exists())

    def test_no_crea_si_su_facultad_esta_desactivada(self):
        self.program.faculty.is_active = False
        self.program.faculty.save()

        response = self.create()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La facultad está desactivada.'})

    def test_ve_el_detalle_de_un_curso_de_su_carrera(self):
        course = create_course(self.prueba, program=self.program)

        response = self.client.get(course_url(course))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], course.pk)

    def test_no_ve_cursos_de_otra_carrera_de_su_universidad(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')
        course = create_course(self.prueba, program=industrial)

        response = self.client.get(course_url(course))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El curso no existe.'})

    def test_no_ve_cursos_de_otra_universidad(self):
        course = create_course(self.otra, program=self.otra_program)

        response = self.client.get(course_url(course))

        self.assertEqual(response.status_code, 404)


class ListCoursesTests(CourseApiTestCase):
    """E2-06 · Consultar cursos (como SuperAdmin; el Admin de Carrera, en ProgramAdminListCoursesTests)."""

    def list_courses(self):
        response = self.client.get(COURSES_URL)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_responde_una_lista_vacia_si_no_hay_cursos(self):
        self.assertEqual(self.list_courses(), [])

    def test_el_superadmin_ve_los_cursos_de_todas_las_universidades_y_carreras(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')
        propio = create_course(self.prueba)
        otra_carrera = create_course(self.prueba, code='ICC1001', name='Programación', program=industrial)
        otra_universidad = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program)

        ids = [course['id'] for course in self.list_courses()]

        self.assertCountEqual(ids, [propio.pk, otra_carrera.pk, otra_universidad.pk])

    def test_cada_curso_trae_sus_datos_con_carrera_facultad_y_universidad(self):
        course = create_course(self.otra, program=self.otra_program)

        self.assertEqual(
            self.list_courses(),
            [
                {
                    'id': course.pk,
                    'code': 'ICC4204',
                    'name': 'Introducción a la Ingeniería de Software',
                    'is_active': True,
                    'program': {'id': self.otra_program.pk, 'name': 'Ingeniería Comercial'},
                    'faculty': {'id': self.otra_program.faculty_id, 'name': 'Facultad de Economía'},
                    'university': {'id': self.otra.pk, 'name': 'Otra Universidad'},
                }
            ],
        )

    def test_un_curso_recien_creado_aparece_en_la_lista(self):
        create_course(self.prueba, code='ICC1001', name='Programación')

        created = self.create().json()
        # La lista no trae las secciones de cada curso; esas están en el detalle (E2-11).
        del created['sections']

        self.assertIn(created, self.list_courses())

    def test_la_lista_no_trae_las_secciones(self):
        self.create()

        self.assertNotIn('sections', self.list_courses()[0])

    def test_incluye_los_cursos_desactivados_con_su_estado(self):
        create_course(self.prueba)
        create_course(self.prueba, code='ICC1001', name='Programación', is_active=False)

        states = {course['code']: course['is_active'] for course in self.list_courses()}

        self.assertEqual(states, {'ICC4204': True, 'ICC1001': False})

    def test_viene_ordenada_por_sigla(self):
        for code in ('ICC4204', 'ICC1001', 'ICC2101'):
            create_course(self.prueba, code=code, name=f'Curso {code}')

        codes = [course['code'] for course in self.list_courses()]

        self.assertEqual(codes, ['ICC1001', 'ICC2101', 'ICC4204'])

    def test_no_hace_una_consulta_por_cada_curso(self):
        # La carrera, la facultad y la universidad se traen en la misma consulta
        # (select_related): con más cursos no aumentan las consultas.
        create_course(self.prueba)
        with CaptureQueriesContext(connection) as one_course:
            self.list_courses()
        create_course(self.prueba, code='ICC1001', name='Programación')
        create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program)

        with CaptureQueriesContext(connection) as three_courses:
            self.assertEqual(len(self.list_courses()), 3)

        self.assertEqual(len(three_courses), len(one_course))


class ProgramAdminListCoursesTests(CourseApiTestCase):
    """E2-06 como Admin de Carrera: ve solo los cursos de su carrera (criterios 1 y 2)."""

    def setUp(self):
        super().setUp()
        self.client.force_login(self.add_program_admin(self.program))

    def test_ve_solo_los_cursos_de_su_carrera(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')
        propio = create_course(self.prueba, program=self.program)
        create_course(self.prueba, code='ICC1001', name='Programación', program=industrial)
        create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program)

        response = self.client.get(COURSES_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([course['id'] for course in response.json()], [propio.pk])

    def test_un_curso_que_crea_aparece_en_su_lista(self):
        created = self.create(program=None).json()
        # La lista no trae las secciones de cada curso; esas están en el detalle (E2-11).
        del created['sections']

        self.assertEqual(self.client.get(COURSES_URL).json(), [created])


class EditCourseTests(CourseApiTestCase):
    """E2-07 · Editar curso: solo cambia el nombre; la sigla, la carrera y el estado no."""

    def setUp(self):
        super().setUp()
        self.course = create_course(self.prueba, program=self.program)
        self.client.force_login(self.add_program_admin(self.program))

    def edit(self, course=None, **body):
        return self.client.patch(course_url(course or self.course), body, format='json')

    def test_rechaza_sin_sesion(self):
        self.client.logout()

        self.assertEqual(self.edit(name='Otro nombre').status_code, 403)

    def test_rechaza_a_usuarios_sin_el_rol(self):
        faculty_admin = User.objects.create_user('decano@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=faculty_admin, role=Role.FACULTY_ADMIN, faculty=self.program.faculty)
        users = [faculty_admin] + [
            add_user(self.prueba, role.value, role) for role in (Role.UNIVERSITY_ADMIN, Role.PROFESSOR, Role.STUDENT)
        ]
        for user in users:
            self.client.force_login(user)
            with self.subTest(user=user.email):
                self.assertEqual(self.edit(name='Otro nombre').status_code, 403)
        self.course.refresh_from_db()
        self.assertEqual(self.course.name, 'Introducción a la Ingeniería de Software')

    def test_edita_el_nombre_de_un_curso_de_su_carrera(self):
        response = self.edit(name='Ingeniería de Software')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['name'], 'Ingeniería de Software')
        self.course.refresh_from_db()
        self.assertEqual(self.course.name, 'Ingeniería de Software')

    def test_al_volver_a_consultar_muestra_los_datos_nuevos(self):
        edited = self.edit(name='Ingeniería de Software').json()

        self.assertEqual(self.client.get(course_url(self.course)).json(), edited)
        self.assertEqual(self.client.get(COURSES_URL).json()[0]['name'], 'Ingeniería de Software')

    def test_responde_el_curso_con_sus_secciones(self):
        Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)

        response = self.edit(name='Ingeniería de Software')

        self.assertEqual([section['number'] for section in response.json()['sections']], [1])

    def test_no_edita_cursos_de_otra_carrera_de_su_universidad(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')
        course = create_course(self.prueba, code='ICC1001', name='Programación', program=industrial)

        response = self.edit(course, name='Otro nombre')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El curso no existe.'})
        course.refresh_from_db()
        self.assertEqual(course.name, 'Programación')

    def test_no_edita_cursos_de_otra_universidad(self):
        course = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program)

        response = self.edit(course, name='Otro nombre')

        self.assertEqual(response.status_code, 404)
        course.refresh_from_db()
        self.assertEqual(course.name, 'Microeconomía')

    def test_conserva_la_carrera_aunque_se_envie_otra(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')

        for program in (industrial, self.otra_program):
            with self.subTest(program=program.name):
                response = self.edit(name='Ingeniería de Software', program=program.pk)

                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()['program']['id'], self.program.pk)
                self.course.refresh_from_db()
                self.assertEqual(self.course.program, self.program)

    def test_ignora_la_sigla_si_se_envia(self):
        response = self.edit(name='Ingeniería de Software', code='ICC9999')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['code'], 'ICC4204')
        self.course.refresh_from_db()
        self.assertEqual(self.course.code, 'ICC4204')

    def test_ignora_la_sigla_aunque_este_repetida(self):
        # Como la sigla no se valida al editar, una repetida tampoco da error.
        create_course(self.prueba, code='ICC1001', name='Programación', program=self.program)

        response = self.edit(name='Ingeniería de Software', code='ICC1001')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['code'], 'ICC4204')

    def test_ignora_el_estado_si_se_envia(self):
        response = self.edit(name='Ingeniería de Software', is_active=False)

        self.assertEqual(response.status_code, 200)
        self.course.refresh_from_db()
        self.assertTrue(self.course.is_active)

    def test_rechaza_un_nombre_vacio(self):
        for name in ('', None):
            with self.subTest(name=name):
                response = self.edit(name=name)

                self.assertEqual(response.status_code, 400)
                self.assertIn('name', response.json())
        self.course.refresh_from_db()
        self.assertEqual(self.course.name, 'Introducción a la Ingeniería de Software')

    def test_sin_datos_no_cambia_nada(self):
        response = self.edit()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['name'], 'Introducción a la Ingeniería de Software')

    def test_no_edita_si_algo_esta_desactivado(self):
        cases = [
            (self.prueba, 'La universidad está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
            (self.program, 'La carrera está desactivada.'),
            (self.course, 'El curso está desactivado.'),
        ]
        # El SuperAdmin no depende de una universidad activa para iniciar sesión.
        self.client.force_login(self.superadmin)
        for inactive, detail in cases:
            with self.subTest(detail=detail):
                inactive.is_active = False
                inactive.save()

                response = self.edit(name='Otro nombre')

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': detail})
                inactive.is_active = True
                inactive.save()
        self.course.refresh_from_db()
        self.assertEqual(self.course.name, 'Introducción a la Ingeniería de Software')

    def test_el_admin_de_carrera_recibe_409_si_su_carrera_esta_desactivada(self):
        self.program.is_active = False
        self.program.save()

        response = self.edit(name='Otro nombre')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La carrera está desactivada.'})

    def test_el_superadmin_edita_cursos_de_cualquier_universidad(self):
        self.client.force_login(self.superadmin)
        course = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program)

        response = self.edit(course, name='Microeconomía I')

        self.assertEqual(response.status_code, 200)
        course.refresh_from_db()
        self.assertEqual(course.name, 'Microeconomía I')

    def test_no_modifica_las_secciones_ni_otros_cursos(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)
        other = create_course(self.prueba, code='ICC1001', name='Programación', program=self.program)

        self.edit(name='Ingeniería de Software')

        section.refresh_from_db()
        self.assertEqual((section.course, section.number, section.capacity), (self.course, 1, 45))
        other.refresh_from_db()
        self.assertEqual(other.name, 'Programación')


def deactivate_course_url(course):
    return f'{course_url(course)}deactivate/'


def activate_course_url(course):
    return f'{course_url(course)}activate/'


class CourseStatusPermissionTests(CourseApiTestCase):
    """E2-08 · Solo el Admin de Carrera y el SuperAdmin desactivan, reactivan y eliminan cursos."""

    def setUp(self):
        super().setUp()
        self.course = create_course(self.prueba, program=self.program)

    def requests(self):
        return [
            ('post', deactivate_course_url(self.course)),
            ('post', activate_course_url(self.course)),
            ('delete', course_url(self.course)),
        ]

    def test_rechaza_sin_sesion(self):
        self.client.logout()
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_rechaza_a_usuarios_sin_el_rol(self):
        faculty_admin = User.objects.create_user('decano@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=faculty_admin, role=Role.FACULTY_ADMIN, faculty=self.program.faculty)
        users = [faculty_admin] + [
            add_user(self.prueba, role.value, role) for role in (Role.UNIVERSITY_ADMIN, Role.PROFESSOR, Role.STUDENT)
        ]
        for user in users:
            self.client.force_login(user)
            for method, url in self.requests():
                with self.subTest(user=user.email, method=method, url=url):
                    self.assertEqual(getattr(self.client, method)(url).status_code, 403)
        self.course.refresh_from_db()
        self.assertTrue(self.course.is_active)


class DeactivateCourseTests(CourseApiTestCase):
    """E2-08 · Desactivar un curso: deja de admitir secciones nuevas, pero las suyas siguen activas."""

    def setUp(self):
        super().setUp()
        self.course = create_course(self.prueba, program=self.program)
        self.section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)
        self.client.force_login(self.add_program_admin(self.program))

    def deactivate(self, course=None):
        return self.client.post(deactivate_course_url(course or self.course))

    def test_desactiva_un_curso_de_su_carrera(self):
        response = self.deactivate()

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.course.refresh_from_db()
        self.assertFalse(self.course.is_active)

    def test_responde_el_curso_con_sus_secciones(self):
        response = self.deactivate()

        self.assertEqual([section['number'] for section in response.json()['sections']], [1])

    def test_al_consultar_los_cursos_se_ve_desactivado(self):
        deactivated = self.deactivate().json()

        self.assertEqual(self.client.get(course_url(self.course)).json(), deactivated)
        self.assertFalse(self.client.get(COURSES_URL).json()[0]['is_active'])

    def test_no_modifica_otros_cursos_de_la_carrera(self):
        other = create_course(self.prueba, code='ICC1001', name='Programación', program=self.program)

        self.deactivate()

        other.refresh_from_db()
        self.assertTrue(other.is_active)

    def test_sus_secciones_siguen_activas(self):
        self.deactivate()

        self.section.refresh_from_db()
        self.assertTrue(self.section.is_active)

    def test_no_admite_secciones_nuevas(self):
        self.deactivate()
        self.course.refresh_from_db()
        section = Section(course=self.course, academic_period=self.period, number=2, capacity=45)

        with self.assertRaises(ValidationError) as error:
            section.full_clean()

        self.assertEqual(error.exception.message_dict['course'], ['El curso debe estar activo.'])

    def test_un_curso_desactivado_no_se_edita(self):
        self.deactivate()

        response = self.client.patch(course_url(self.course), {'name': 'Otro nombre'}, format='json')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'El curso está desactivado.'})

    def test_desactivar_un_curso_ya_desactivado_responde_200(self):
        self.deactivate()

        response = self.deactivate()

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])

    def test_desactiva_aunque_su_carrera_este_desactivada(self):
        self.program.is_active = False
        self.program.save()

        response = self.deactivate()

        self.assertEqual(response.status_code, 200)
        self.course.refresh_from_db()
        self.assertFalse(self.course.is_active)

    def test_no_desactiva_cursos_de_otra_carrera_de_su_universidad(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')
        course = create_course(self.prueba, code='ICC1001', name='Programación', program=industrial)

        response = self.deactivate(course)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El curso no existe.'})
        course.refresh_from_db()
        self.assertTrue(course.is_active)

    def test_no_desactiva_cursos_de_otra_universidad(self):
        course = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program)

        response = self.deactivate(course)

        self.assertEqual(response.status_code, 404)
        course.refresh_from_db()
        self.assertTrue(course.is_active)

    def test_el_superadmin_desactiva_cursos_de_cualquier_universidad(self):
        self.client.force_login(self.superadmin)
        course = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program)

        response = self.deactivate(course)

        self.assertEqual(response.status_code, 200)
        course.refresh_from_db()
        self.assertFalse(course.is_active)


class ActivateCourseTests(CourseApiTestCase):
    """E2-08 · Reactivar un curso, si su universidad, su facultad y su carrera están activas."""

    def setUp(self):
        super().setUp()
        self.course = create_course(self.prueba, program=self.program, is_active=False)
        self.client.force_login(self.add_program_admin(self.program))

    def activate(self, course=None):
        return self.client.post(activate_course_url(course or self.course))

    def test_reactiva_un_curso_de_su_carrera(self):
        response = self.activate()

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.course.refresh_from_db()
        self.assertTrue(self.course.is_active)

    def test_responde_el_curso_con_sus_secciones(self):
        Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)

        response = self.activate()

        self.assertEqual([section['number'] for section in response.json()['sections']], [1])

    def test_un_curso_reactivado_se_vuelve_a_editar(self):
        self.activate()

        response = self.client.patch(course_url(self.course), {'name': 'Ingeniería de Software'}, format='json')

        self.assertEqual(response.status_code, 200)

    def test_reactivar_un_curso_activo_responde_200(self):
        self.activate()

        response = self.activate()

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])

    def test_no_reactiva_si_algo_sobre_el_curso_esta_desactivado(self):
        cases = [
            (self.prueba, 'La universidad está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
            (self.program, 'La carrera está desactivada.'),
        ]
        # El SuperAdmin no depende de una universidad activa para iniciar sesión.
        self.client.force_login(self.superadmin)
        for inactive, detail in cases:
            with self.subTest(detail=detail):
                inactive.is_active = False
                inactive.save()

                response = self.activate()

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': detail})
                inactive.is_active = True
                inactive.save()
        self.course.refresh_from_db()
        self.assertFalse(self.course.is_active)

    def test_no_reactiva_cursos_de_otra_carrera_de_su_universidad(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')
        course = create_course(self.prueba, code='ICC1001', name='Programación', program=industrial, is_active=False)

        response = self.activate(course)

        self.assertEqual(response.status_code, 404)
        course.refresh_from_db()
        self.assertFalse(course.is_active)

    def test_no_reactiva_cursos_de_otra_universidad(self):
        course = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program, is_active=False)

        response = self.activate(course)

        self.assertEqual(response.status_code, 404)
        course.refresh_from_db()
        self.assertFalse(course.is_active)

    def test_el_superadmin_reactiva_cursos_de_cualquier_universidad(self):
        self.client.force_login(self.superadmin)
        course = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program, is_active=False)

        response = self.activate(course)

        self.assertEqual(response.status_code, 200)
        course.refresh_from_db()
        self.assertTrue(course.is_active)


class DeleteCourseTests(CourseApiTestCase):
    """E2-08 · Eliminar un curso: solo si está desactivado y no tiene secciones ni syllabus."""

    def setUp(self):
        super().setUp()
        # Sin secciones: se crea con el modelo, porque por la API todo curso nace con secciones.
        self.course = create_course(self.prueba, program=self.program, is_active=False)
        self.client.force_login(self.add_program_admin(self.program))

    def delete(self, course=None):
        return self.client.delete(course_url(course or self.course))

    def test_elimina_un_curso_desactivado_sin_datos(self):
        response = self.delete()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Course.objects.filter(pk=self.course.pk).exists())
        self.assertEqual(self.client.get(course_url(self.course)).status_code, 404)

    def test_no_elimina_un_curso_activo(self):
        self.course.is_active = True
        self.course.save()

        response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Primero hay que desactivar el curso.'})
        self.assertTrue(Course.objects.filter(pk=self.course.pk).exists())

    def test_no_elimina_un_curso_con_secciones(self):
        section = Section.objects.create(course=self.course, academic_period=self.period, number=1, capacity=45)

        response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'El curso tiene datos asociados; no se puede eliminar.'})
        self.assertTrue(Course.objects.filter(pk=self.course.pk).exists())
        self.assertTrue(Section.objects.filter(pk=section.pk).exists())

    def test_no_elimina_un_curso_con_syllabus(self):
        CourseSyllabus.objects.create(course=self.course)

        response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertTrue(Course.objects.filter(pk=self.course.pk).exists())

    def test_un_curso_creado_por_la_api_no_se_puede_eliminar(self):
        # Al crearlo nacen sus secciones, así que aunque se desactive no se puede borrar.
        course = Course.objects.get(pk=self.create(code='ICC1001', name='Programación').json()['id'])
        self.client.post(deactivate_course_url(course))

        response = self.delete(course)

        self.assertEqual(response.status_code, 409)
        self.assertTrue(Course.objects.filter(pk=course.pk).exists())

    def test_no_modifica_otros_cursos_de_la_carrera(self):
        other = create_course(self.prueba, code='ICC1001', name='Programación', program=self.program)

        self.delete()

        other.refresh_from_db()
        self.assertTrue(other.is_active)

    def test_no_elimina_cursos_de_otra_carrera_de_su_universidad(self):
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')
        course = create_course(self.prueba, code='ICC1001', name='Programación', program=industrial, is_active=False)

        response = self.delete(course)

        self.assertEqual(response.status_code, 404)
        self.assertTrue(Course.objects.filter(pk=course.pk).exists())

    def test_no_elimina_cursos_de_otra_universidad(self):
        course = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program, is_active=False)

        response = self.delete(course)

        self.assertEqual(response.status_code, 404)
        self.assertTrue(Course.objects.filter(pk=course.pk).exists())

    def test_el_superadmin_elimina_cursos_de_cualquier_universidad(self):
        self.client.force_login(self.superadmin)
        course = create_course(self.otra, code='ECO1001', name='Microeconomía', program=self.otra_program, is_active=False)

        response = self.delete(course)

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Course.objects.filter(pk=course.pk).exists())


class TeachingStaffMemberModelTests(TestCase):
    """Planta docente de una carrera (E2-09): un profesor no se repite en la misma carrera."""

    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)

    def test_se_muestra_con_el_correo_del_profesor_y_la_carrera(self):
        member = TeachingStaffMember.objects.create(program=self.program, professor=self.professor)

        self.assertEqual(str(member), 'profesor@prueba.cl · Ingeniería Civil')

    def test_la_base_de_datos_rechaza_el_mismo_profesor_dos_veces_en_la_carrera(self):
        TeachingStaffMember.objects.create(program=self.program, professor=self.professor)

        with self.assertRaises(IntegrityError), transaction.atomic():
            TeachingStaffMember.objects.create(program=self.program, professor=self.professor)

    def test_full_clean_informa_el_profesor_repetido(self):
        TeachingStaffMember.objects.create(program=self.program, professor=self.professor)

        with self.assertRaises(ValidationError):
            TeachingStaffMember(program=self.program, professor=self.professor).full_clean()

    def test_el_mismo_profesor_puede_estar_en_otra_carrera(self):
        TeachingStaffMember.objects.create(program=self.program, professor=self.professor)
        other_program = create_program(self.prueba, name='Ingeniería Comercial')

        TeachingStaffMember.objects.create(program=other_program, professor=self.professor)

        self.assertEqual(self.professor.teaching_staff.count(), 2)

    def test_se_filtra_por_la_universidad_de_la_carrera(self):
        member = TeachingStaffMember.objects.create(program=self.program, professor=self.professor)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        own_admin = add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN)
        other_admin = add_user(otra, 'admin', Role.UNIVERSITY_ADMIN)
        visible = TeachingStaffMember.objects.all()

        self.assertEqual(list(filter_by_university(visible, own_admin)), [member])
        self.assertEqual(list(filter_by_university(visible, other_admin)), [])


STAFF_URL = '/api/academics/my-program/staff/'
CANDIDATES_URL = '/api/academics/my-program/staff/candidates/'


class TeachingStaffApiTests(TestCase):
    """
    Planta docente por la API (E2-09 y E2-10): el Admin de Carrera agrega y quita
    profesores registrados en su universidad, solo en su propia carrera.
    """

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.other_program = create_program(self.prueba, name='Ingeniería Comercial')
        self.jefe = User.objects.create_user('jefe@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=self.jefe, role=Role.PROGRAM_ADMIN, program=self.program)
        self.client.force_login(self.jefe)
        self.professor = self.registered(self.prueba, 'ana', Role.PROFESSOR, rut='11111111-1')

    def registered(self, university, name, role, rut, **fields):
        # Un usuario como el que deja E1-25 (registrar usuario): con perfil y su rol.
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university, **fields)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def add(self, user):
        return self.client.post(STAFF_URL, {'professor': user.pk}, format='json')

    def staff_ids(self):
        return list(TeachingStaffMember.objects.filter(program=self.program).values_list('professor_id', flat=True))

    def test_agrega_un_profesor_a_la_planta_de_su_carrera(self):
        response = self.add(self.professor)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.staff_ids(), [self.professor.pk])
        self.assertEqual(response.json()['professor']['email'], 'ana@prueba.cl')

    def test_la_planta_muestra_al_profesor_con_su_nombre(self):
        TeachingStaffMember.objects.create(program=self.program, professor=self.professor)

        response = self.client.get(STAFF_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 1)
        member = response.json()[0]
        self.assertIn('id', member)
        self.assertEqual(member['professor']['id'], self.professor.pk)
        self.assertEqual(member['professor']['email'], 'ana@prueba.cl')
        self.assertEqual(member['professor']['full_name'], 'Ana')

    def test_la_planta_no_muestra_profesores_de_otra_carrera(self):
        TeachingStaffMember.objects.create(program=self.other_program, professor=self.professor)

        response = self.client.get(STAFF_URL)

        self.assertEqual(response.json(), [])

    def test_no_agrega_un_usuario_sin_rol_de_profesor(self):
        student = self.registered(self.prueba, 'beto', Role.STUDENT, rut='22222222-2')

        response = self.add(student)

        self.assertEqual(response.status_code, 400)
        self.assertIn('professor', response.json())
        self.assertEqual(self.staff_ids(), [])

    def test_no_agrega_un_profesor_de_otra_universidad(self):
        foreign = self.registered(self.otra, 'carla', Role.PROFESSOR, rut='33333333-3')

        response = self.add(foreign)

        self.assertEqual(response.status_code, 400)
        self.assertIn('professor', response.json())

    def test_no_agrega_un_profesor_con_la_cuenta_desactivada(self):
        inactive = self.registered(self.prueba, 'dora', Role.PROFESSOR, rut='44444444-4', is_active=False)

        response = self.add(inactive)

        self.assertEqual(response.status_code, 400)
        self.assertIn('professor', response.json())

    def test_no_agrega_un_usuario_que_no_existe(self):
        response = self.client.post(STAFF_URL, {'professor': 999999}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertIn('professor', response.json())

    def test_no_agrega_dos_veces_al_mismo_profesor(self):
        self.add(self.professor)

        response = self.add(self.professor)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.staff_ids(), [self.professor.pk])

    def test_responde_400_si_otro_admin_agrega_al_mismo_profesor_al_mismo_tiempo(self):
        TeachingStaffMember.objects.create(program=self.program, professor=self.professor)

        # Simula la carrera: la validación no ve la fila del otro Admin y es el
        # UniqueConstraint el que detiene el insert.
        with mock.patch.object(TeachingStaffMemberSerializer, 'validate_professor', lambda serializer, user: user):
            response = self.add(self.professor)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'professor': [STAFF_MEMBER_EXISTS]})
        self.assertEqual(self.staff_ids(), [self.professor.pk])

    def test_el_mismo_profesor_puede_estar_en_la_planta_de_otra_carrera(self):
        TeachingStaffMember.objects.create(program=self.other_program, professor=self.professor)

        response = self.add(self.professor)

        self.assertEqual(response.status_code, 201)

    def test_los_candidatos_son_los_profesores_activos_de_la_universidad_que_no_estan_en_la_planta(self):
        in_staff = self.registered(self.prueba, 'eva', Role.PROFESSOR, rut='55555555-5')
        TeachingStaffMember.objects.create(program=self.program, professor=in_staff)
        self.registered(self.prueba, 'beto', Role.STUDENT, rut='22222222-2')
        self.registered(self.prueba, 'dora', Role.PROFESSOR, rut='44444444-4', is_active=False)
        self.registered(self.otra, 'carla', Role.PROFESSOR, rut='33333333-3')

        response = self.client.get(CANDIDATES_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([c['email'] for c in response.json()], ['ana@prueba.cl'])
        self.assertEqual(response.json()[0]['full_name'], 'Ana')
        self.assertEqual(response.json()[0]['id'], self.professor.pk)

    def test_quita_un_profesor_de_la_planta_sin_borrar_su_cuenta(self):
        member = TeachingStaffMember.objects.create(program=self.program, professor=self.professor)

        response = self.client.delete(f'{STAFF_URL}{member.pk}/')

        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.staff_ids(), [])
        self.assertTrue(User.objects.filter(pk=self.professor.pk, is_active=True).exists())

    def test_un_profesor_quitado_vuelve_a_ser_candidato(self):
        member = TeachingStaffMember.objects.create(program=self.program, professor=self.professor)
        self.client.delete(f'{STAFF_URL}{member.pk}/')

        response = self.client.get(CANDIDATES_URL)

        self.assertEqual([c['email'] for c in response.json()], ['ana@prueba.cl'])

    def test_no_quita_un_profesor_de_la_planta_de_otra_carrera(self):
        member = TeachingStaffMember.objects.create(program=self.other_program, professor=self.professor)

        response = self.client.delete(f'{STAFF_URL}{member.pk}/')

        self.assertEqual(response.status_code, 404)
        self.assertTrue(TeachingStaffMember.objects.filter(pk=member.pk).exists())

    def test_solo_el_admin_de_carrera_usa_la_planta(self):
        others = [
            add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN),
            self.professor,
        ]
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        others.append(superadmin)

        for user in others:
            self.client.force_login(user)
            self.assertEqual(self.client.get(STAFF_URL).status_code, 403, user.email)
            self.assertEqual(self.add(self.professor).status_code, 403, user.email)
            self.assertEqual(self.client.get(CANDIDATES_URL).status_code, 403, user.email)

    def test_sin_sesion_no_se_usa_la_planta(self):
        self.client.logout()

        self.assertEqual(self.client.get(STAFF_URL).status_code, 403)

    def test_con_la_carrera_desactivada_no_se_usa_la_planta(self):
        self.program.is_active = False
        self.program.save()

        self.assertEqual(self.client.get(STAFF_URL).status_code, 403)
        self.assertEqual(self.add(self.professor).status_code, 403)


def section_professor_url(section):
    return f'/api/academics/sections/{section.pk}/professor/'


class SectionProfessorApiTests(TestCase):
    """
    Asignar profesor a una sección (E2-15): el Admin de Carrera asigna (o reemplaza) al
    responsable de una sección de su carrera, solo entre los profesores de la planta docente.
    """

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.other_program = create_program(self.prueba, name='Ingeniería Comercial')
        self.period = create_period(self.prueba)
        self.section = Section.objects.create(
            course=create_course(self.prueba, program=self.program),
            academic_period=self.period,
            number=1,
            capacity=45,
        )
        self.jefe = User.objects.create_user('jefe@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=self.jefe, role=Role.PROGRAM_ADMIN, program=self.program)
        self.client.force_login(self.jefe)
        self.ana = self.in_staff('ana', rut='11111111-1')

    def registered(self, name, role=Role.PROFESSOR, rut='99999999-9', **fields):
        # Un usuario como el que deja E1-25 (registrar usuario): con perfil y su rol.
        user = User.objects.create_user(f'{name}@prueba.cl', PASSWORD, university=self.prueba, **fields)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def in_staff(self, name, program=None, **fields):
        professor = self.registered(name, **fields)
        TeachingStaffMember.objects.create(program=program or self.program, professor=professor)
        return professor

    def assign(self, professor, section=None):
        section = section or self.section
        return self.client.put(section_professor_url(section), {'professor': professor.pk}, format='json')

    def test_asigna_un_profesor_de_la_planta_a_la_seccion(self):
        response = self.assign(self.ana)

        self.assertEqual(response.status_code, 200)
        self.section.refresh_from_db()
        self.assertEqual(self.section.professor, self.ana)
        self.assertEqual(response.json()['professor']['email'], 'ana@prueba.cl')

    def test_reemplaza_al_profesor_ya_asignado(self):
        beto = self.in_staff('beto', rut='22222222-2')
        self.assign(self.ana)

        response = self.assign(beto)

        self.assertEqual(response.status_code, 200)
        self.section.refresh_from_db()
        self.assertEqual(self.section.professor, beto)

    def test_no_asigna_a_un_profesor_que_no_esta_en_la_planta(self):
        carla = self.registered('carla', rut='33333333-3')

        response = self.assign(carla)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'professor': [PROFESSOR_NOT_IN_STAFF]})
        self.section.refresh_from_db()
        self.assertIsNone(self.section.professor)

    def test_no_asigna_a_un_profesor_de_la_planta_de_otra_carrera(self):
        dora = self.in_staff('dora', program=self.other_program, rut='44444444-4')

        response = self.assign(dora)

        self.assertEqual(response.status_code, 400)
        self.assertIn('professor', response.json())
        self.section.refresh_from_db()
        self.assertIsNone(self.section.professor)

    def test_no_asigna_a_un_exprofesor_que_sigue_en_la_planta(self):
        RoleAssignment.objects.filter(user=self.ana, role=Role.PROFESSOR).delete()

        response = self.assign(self.ana)

        self.assertEqual(response.status_code, 400)
        self.assertIn('professor', response.json())
        self.section.refresh_from_db()
        self.assertIsNone(self.section.professor)

    def test_no_asigna_a_un_profesor_con_la_cuenta_desactivada(self):
        self.ana.is_active = False
        self.ana.save()

        response = self.assign(self.ana)

        self.assertEqual(response.status_code, 400)
        self.assertIn('professor', response.json())

    def test_no_asigna_un_usuario_que_no_existe_ni_sin_indicarlo(self):
        missing = self.client.put(section_professor_url(self.section), {'professor': 999999}, format='json')
        empty = self.client.put(section_professor_url(self.section), {}, format='json')

        self.assertEqual(missing.status_code, 400)
        self.assertEqual(empty.status_code, 400)
        self.assertIn('professor', missing.json())
        self.assertIn('professor', empty.json())

    def test_una_seccion_de_otra_carrera_no_existe_para_el_admin(self):
        other_section = Section.objects.create(
            course=create_course(self.prueba, code='ICO1000', program=self.other_program),
            academic_period=self.period,
            number=1,
            capacity=45,
        )

        response = self.assign(self.ana, other_section)

        self.assertEqual(response.status_code, 404)
        other_section.refresh_from_db()
        self.assertIsNone(other_section.professor)

    def test_una_seccion_que_no_existe_responde_404(self):
        response = self.client.put('/api/academics/sections/999999/professor/', {'professor': self.ana.pk}, format='json')

        self.assertEqual(response.status_code, 404)

    def test_no_asigna_si_la_seccion_esta_desactivada(self):
        self.section.is_active = False
        self.section.save()

        response = self.assign(self.ana)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})
        self.section.refresh_from_db()
        self.assertIsNone(self.section.professor)

    def test_asigna_aunque_el_curso_o_el_periodo_esten_desactivados(self):
        # Las secciones que ya existían siguen editables (Section.clean): si el profesor se
        # va a mitad de semestre, hay que poder poner otro.
        for target in (self.section.course, self.period):
            with self.subTest(target=type(target).__name__):
                target.is_active = False
                target.save()

                response = self.assign(self.ana)

                self.assertEqual(response.status_code, 200)
                self.section.refresh_from_db()
                self.assertEqual(self.section.professor, self.ana)

                target.is_active = True
                target.save()
                self.section.professor = None
                self.section.save()

    def test_solo_el_admin_de_carrera_asigna_profesores(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        others = [add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN), self.ana, superadmin]

        for user in others:
            self.client.force_login(user)
            self.assertEqual(self.assign(self.ana).status_code, 403, user.email)

        self.section.refresh_from_db()
        self.assertIsNone(self.section.professor)

    def test_sin_sesion_no_se_asignan_profesores(self):
        self.client.logout()

        self.assertEqual(self.assign(self.ana).status_code, 403)

    def test_con_la_carrera_desactivada_no_se_asignan_profesores(self):
        self.program.is_active = False
        self.program.save()

        self.assertEqual(self.assign(self.ana).status_code, 403)

    def test_solo_acepta_put(self):
        url = section_professor_url(self.section)

        self.assertEqual(self.client.post(url, {'professor': self.ana.pk}, format='json').status_code, 405)
        self.assertEqual(self.client.get(url).status_code, 405)
        self.assertEqual(self.client.delete(url).status_code, 405)


class CreateCourseWithSectionsTests(CourseApiTestCase):
    """E2-11 · Crear sección: al crear un curso se crean sus secciones en un período."""

    def test_crea_el_curso_con_sus_secciones_numeradas_y_con_los_mismos_cupos(self):
        response = self.create(section_count=3, capacity=45)

        self.assertEqual(response.status_code, 201)
        course = Course.objects.get()
        sections = course.sections.order_by('number')
        self.assertEqual([section.number for section in sections], [1, 2, 3])
        self.assertEqual({section.capacity for section in sections}, {45})
        self.assertEqual({section.academic_period for section in sections}, {self.period})

    def test_la_respuesta_trae_las_secciones_con_su_periodo(self):
        response = self.create(section_count=3, capacity=45)

        sections = response.json()['sections']
        self.assertEqual([section['number'] for section in sections], [1, 2, 3])
        self.assertEqual(
            sections[0]['academic_period'],
            {'id': self.period.pk, 'code': '2026-20', 'start_date': '2026-08-01', 'end_date': '2026-12-31'},
        )
        self.assertTrue(all(section['is_active'] and section['capacity'] == 45 for section in sections))

    def test_las_secciones_quedan_asociadas_al_curso_carrera_facultad_y_periodo(self):
        # Criterio 2: la carrera y la facultad se alcanzan por el curso.
        self.create()

        section = Section.objects.select_related('course__program__faculty').get()
        self.assertEqual(section.course.code, 'ICC4204')
        self.assertEqual(section.course.program, self.program)
        self.assertEqual(section.course.program.faculty, self.program.faculty)
        self.assertEqual(section.academic_period, self.period)

    def test_acepta_los_maximos(self):
        response = self.create(section_count=20, capacity=200)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(Section.objects.count(), 20)

    def test_las_secciones_aparecen_en_el_detalle_del_curso(self):
        # Base del criterio 4; la lista de secciones de la carrera es E2-12.
        course_id = self.create(section_count=2).json()['id']

        response = self.client.get(f'{COURSES_URL}{course_id}/')

        self.assertEqual([section['number'] for section in response.json()['sections']], [1, 2])

    def test_el_periodo_la_cantidad_y_los_cupos_son_obligatorios(self):
        response = self.create(academic_period=None, section_count=None, capacity=None)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'academic_period', 'section_count', 'capacity'})
        self.assertFalse(Course.objects.exists())

    def test_rechaza_cantidades_y_cupos_invalidos_sin_crear_el_curso(self):
        cases = [
            ('section_count', 0), ('section_count', -1), ('section_count', 21), ('section_count', 'abc'),
            ('capacity', 0), ('capacity', -5), ('capacity', 201), ('capacity', 'abc'),
        ]
        for field, value in cases:
            with self.subTest(**{field: value}):
                response = self.create(**{field: value})

                self.assertEqual(response.status_code, 400)
                self.assertEqual(list(response.json()), [field])
        self.assertFalse(Course.objects.exists())
        self.assertFalse(Section.objects.exists())

    def test_informa_los_errores_del_curso_y_de_las_secciones_juntos(self):
        self.create()

        response = self.create(name='Otro nombre', capacity=0)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'code', 'capacity'})
        self.assertEqual(response.json()['code'], [CODE_TAKEN])

    def test_no_crea_el_curso_si_el_periodo_esta_desactivado(self):
        self.period.is_active = False
        self.period.save()

        response = self.create()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'academic_period': [PERIOD_INACTIVE]})
        self.assertFalse(Course.objects.exists())

    def test_no_crea_el_curso_si_el_periodo_es_de_otra_universidad(self):
        response = self.create(academic_period=self.otra_period.pk)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'academic_period': [PERIOD_NOT_FOUND]})
        self.assertFalse(Course.objects.exists())

    def test_no_crea_el_curso_si_el_periodo_no_existe(self):
        response = self.create(academic_period=999999)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'academic_period': [PERIOD_NOT_FOUND]})
        self.assertFalse(Course.objects.exists())

    def test_el_superadmin_usa_un_periodo_de_la_universidad_de_la_carrera(self):
        # El período de la Universidad de Prueba no sirve para una carrera de Otra Universidad.
        response = self.create(program=self.otra_program.pk, academic_period=self.period.pk)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'academic_period': [PERIOD_NOT_FOUND]})
        self.assertFalse(Course.objects.exists())

    def test_si_fallan_las_secciones_al_guardar_no_queda_el_curso(self):
        # Atomicidad: el curso alcanza a guardarse, pero la transacción lo deshace.
        with mock.patch('academics.views.create_sections', side_effect=IntegrityError('falla simulada')):
            with self.assertRaises(IntegrityError):
                self.create()

        self.assertFalse(Course.objects.exists())
        self.assertFalse(Section.objects.exists())


class ProgramAdminCreateSectionsTests(CourseApiTestCase):
    """E2-11 como Admin de Carrera: crea secciones solo de cursos de su carrera (criterios 1 y 3)."""

    def setUp(self):
        super().setUp()
        self.client.force_login(self.add_program_admin(self.program))

    def test_crea_las_secciones_en_un_curso_de_su_carrera(self):
        response = self.create(program=None, section_count=2)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            set(Section.objects.values_list('course__program', flat=True)),
            {self.program.pk},
        )

    def test_aunque_envie_otra_carrera_las_secciones_quedan_en_la_suya(self):
        # Criterio 3: no hay forma de crear secciones de un curso de otra carrera.
        industrial = create_program(self.prueba, name='Ingeniería Civil Industrial')

        response = self.create(program=industrial.pk, section_count=2)

        self.assertEqual(response.status_code, 201)
        self.assertFalse(Section.objects.exclude(course__program=self.program).exists())

    def test_no_puede_usar_un_periodo_de_otra_universidad(self):
        response = self.create(program=None, academic_period=self.otra_period.pk)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'academic_period': [PERIOD_NOT_FOUND]})
        self.assertFalse(Course.objects.exists())


def create_professor(university, name, rut):
    # Un profesor como el que deja E1-25 (registrar usuario): con perfil y su rol.
    user = add_user(university, name, Role.PROFESSOR)
    UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
    return user


class CourseDetailSectionsTests(CourseApiTestCase):
    """El detalle de un curso muestra sus secciones (E2-11), con su profesor (E2-12, E2-15)."""

    def test_muestra_las_secciones_ordenadas_con_su_periodo(self):
        course = create_course(self.prueba)
        create_sections(course, self.period, 3, 40)

        sections = self.client.get(course_url(course)).json()['sections']

        self.assertEqual([section['number'] for section in sections], [1, 2, 3])
        self.assertEqual(sections[0]['capacity'], 40)
        self.assertEqual(sections[0]['academic_period']['code'], '2026-20')

    def test_no_hace_una_consulta_por_cada_seccion(self):
        course = create_course(self.prueba)
        create_sections(course, self.period, 1, 40)
        with CaptureQueriesContext(connection) as one_section:
            self.client.get(course_url(course))
        Section.objects.all().delete()
        create_sections(course, self.period, 5, 40)

        with CaptureQueriesContext(connection) as five_sections:
            self.client.get(course_url(course))

        self.assertEqual(len(five_sections), len(one_section))

    def test_muestra_el_profesor_de_cada_seccion_o_null(self):
        course = create_course(self.prueba)
        create_sections(course, self.period, 2, 40)
        ana = create_professor(self.prueba, 'ana', '11111111-1')
        Section.objects.filter(number=1).update(professor=ana)

        sections = self.client.get(course_url(course)).json()['sections']

        self.assertEqual(sections[0]['professor'], {'id': ana.pk, 'email': 'ana@prueba.cl', 'full_name': 'Ana'})
        self.assertIsNone(sections[1]['professor'])

    def test_no_hace_una_consulta_por_cada_profesor(self):
        course = create_course(self.prueba)
        ana = create_professor(self.prueba, 'ana', '11111111-1')
        create_sections(course, self.period, 1, 40)
        Section.objects.update(professor=ana)
        with CaptureQueriesContext(connection) as one_section:
            self.client.get(course_url(course))
        Section.objects.all().delete()
        create_sections(course, self.period, 5, 40)
        Section.objects.update(professor=ana)

        with CaptureQueriesContext(connection) as five_sections:
            self.client.get(course_url(course))

        self.assertEqual(len(five_sections), len(one_section))


class EnrollmentModelTests(TestCase):
    """Inscripción de un alumno en una sección (E2-16): un alumno no se repite en la sección."""

    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.section = Section.objects.create(
            course=create_course(self.prueba), academic_period=create_period(self.prueba), number=1, capacity=45
        )
        self.student = add_user(self.prueba, 'alumno', Role.STUDENT)

    def test_queda_activa_y_se_muestra_con_el_alumno_y_la_seccion(self):
        enrollment = Enrollment.objects.create(section=self.section, student=self.student)

        self.assertTrue(enrollment.is_active)
        self.assertEqual(str(enrollment), f'alumno@prueba.cl · {self.section}')

    def test_la_base_de_datos_rechaza_el_mismo_alumno_dos_veces_en_la_seccion(self):
        Enrollment.objects.create(section=self.section, student=self.student)

        with self.assertRaises(IntegrityError), transaction.atomic():
            Enrollment.objects.create(section=self.section, student=self.student)

    def test_full_clean_informa_el_alumno_repetido(self):
        Enrollment.objects.create(section=self.section, student=self.student)

        with self.assertRaises(ValidationError):
            Enrollment(section=self.section, student=self.student).full_clean()

    def test_una_inscripcion_desactivada_sigue_ocupando_el_lugar_del_alumno(self):
        # Desinscribir desactiva la fila: para volver a inscribirlo se reactiva, no se crea otra.
        Enrollment.objects.create(section=self.section, student=self.student, is_active=False)

        with self.assertRaises(IntegrityError), transaction.atomic():
            Enrollment.objects.create(section=self.section, student=self.student)

    def test_el_mismo_alumno_puede_estar_en_otra_seccion(self):
        Enrollment.objects.create(section=self.section, student=self.student)
        other = Section.objects.create(
            course=self.section.course, academic_period=self.section.academic_period, number=2, capacity=45
        )

        Enrollment.objects.create(section=other, student=self.student)

        self.assertEqual(self.student.enrollments.count(), 2)

    def test_el_alumno_debe_ser_de_la_misma_universidad_que_la_seccion(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        foreign = add_user(otra, 'alumno', Role.STUDENT)

        with self.assertRaises(ValidationError) as raised:
            Enrollment(section=self.section, student=foreign).full_clean()

        self.assertIn('student', raised.exception.message_dict)

    def test_no_se_puede_borrar_una_seccion_ni_un_alumno_con_inscripciones(self):
        Enrollment.objects.create(section=self.section, student=self.student)

        with self.assertRaises(ProtectedError):
            self.section.delete()
        with self.assertRaises(ProtectedError):
            self.student.delete()

    def test_se_filtra_por_la_universidad_de_la_seccion(self):
        enrollment = Enrollment.objects.create(section=self.section, student=self.student)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        own_admin = add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN)
        other_admin = add_user(otra, 'admin', Role.UNIVERSITY_ADMIN)
        visible = Enrollment.objects.all()

        self.assertEqual(list(filter_by_university(visible, own_admin)), [enrollment])
        self.assertEqual(list(filter_by_university(visible, other_admin)), [])


def section_students_url(section):
    return f'/api/academics/sections/{section.pk}/students/'


class SectionStudentsApiTests(TestCase):
    """
    Inscribir alumnos en una sección (E2-16): el Admin de Carrera inscribe a alumnos
    registrados en su universidad, solo en las secciones de su carrera, y los consulta.
    """

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.other_program = create_program(self.prueba, name='Ingeniería Comercial')
        self.period = create_period(self.prueba)
        self.section = Section.objects.create(
            course=create_course(self.prueba, program=self.program),
            academic_period=self.period,
            number=1,
            capacity=45,
        )
        self.jefe = User.objects.create_user('jefe@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=self.jefe, role=Role.PROGRAM_ADMIN, program=self.program)
        self.client.force_login(self.jefe)
        self.beto = self.registered('beto', rut='11111111-1')

    def registered(self, name, role=Role.STUDENT, rut='99999999-9', university=None, **fields):
        # Un usuario como el que deja E1-25 (registrar usuario): con perfil y su rol.
        university = university or self.prueba
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university, **fields)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def enroll(self, student, section=None):
        return self.client.post(section_students_url(section or self.section), {'student': student.pk}, format='json')

    def students(self, section=None):
        return self.client.get(section_students_url(section or self.section))

    def active_ids(self):
        return list(Enrollment.objects.filter(section=self.section, is_active=True).values_list('student_id', flat=True))

    def test_inscribe_a_un_alumno_en_la_seccion(self):
        response = self.enroll(self.beto)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.active_ids(), [self.beto.pk])
        self.assertEqual(response.json()['student']['email'], 'beto@prueba.cl')

    def test_el_alumno_inscrito_aparece_en_la_lista_de_la_seccion(self):
        self.enroll(self.beto)

        response = self.students()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [item['student'] for item in response.json()],
            [{'id': self.beto.pk, 'email': 'beto@prueba.cl', 'full_name': 'Beto'}],
        )

    def test_la_lista_de_una_seccion_sin_alumnos_esta_vacia(self):
        self.assertEqual(self.students().json(), [])

    def test_la_lista_no_muestra_a_los_desinscritos_ni_a_los_de_otra_seccion(self):
        carla = self.registered('carla', rut='22222222-2')
        dora = self.registered('dora', rut='33333333-3')
        other = Section.objects.create(
            course=self.section.course, academic_period=self.period, number=2, capacity=45
        )
        self.enroll(self.beto)
        Enrollment.objects.create(section=self.section, student=carla, is_active=False)
        Enrollment.objects.create(section=other, student=dora)

        emails = [item['student']['email'] for item in self.students().json()]

        self.assertEqual(emails, ['beto@prueba.cl'])

    def test_no_inscribe_dos_veces_al_mismo_alumno(self):
        self.enroll(self.beto)

        response = self.enroll(self.beto)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'student': [STUDENT_ALREADY_ENROLLED]})
        self.assertEqual(Enrollment.objects.filter(section=self.section).count(), 1)

    def test_inscribe_de_nuevo_a_un_alumno_desinscrito_reactivando_su_fila(self):
        original = Enrollment.objects.create(section=self.section, student=self.beto, is_active=False)

        response = self.enroll(self.beto)

        self.assertEqual(response.status_code, 201)
        original.refresh_from_db()
        self.assertTrue(original.is_active)
        self.assertEqual(Enrollment.objects.filter(section=self.section).count(), 1)

    def test_el_mismo_alumno_puede_estar_en_varias_secciones(self):
        other = Section.objects.create(
            course=self.section.course, academic_period=self.period, number=2, capacity=45
        )
        self.enroll(self.beto)

        response = self.enroll(self.beto, other)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.beto.enrollments.count(), 2)

    def test_no_inscribe_a_un_usuario_sin_rol_de_alumno(self):
        professor = self.registered('ana', role=Role.PROFESSOR, rut='44444444-4')

        response = self.enroll(professor)

        self.assertEqual(response.status_code, 400)
        self.assertIn('student', response.json())
        self.assertEqual(self.active_ids(), [])

    def test_no_inscribe_a_un_alumno_de_otra_universidad(self):
        foreign = self.registered('eva', rut='55555555-5', university=self.otra)

        response = self.enroll(foreign)

        self.assertEqual(response.status_code, 400)
        self.assertIn('student', response.json())

    def test_no_inscribe_a_un_alumno_con_la_cuenta_desactivada(self):
        inactive = self.registered('fito', rut='66666666-6', is_active=False)

        response = self.enroll(inactive)

        self.assertEqual(response.status_code, 400)
        self.assertIn('student', response.json())

    def test_no_inscribe_a_un_alumno_sin_perfil_registrado(self):
        user = User.objects.create_user('gabo@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=user, role=Role.STUDENT)

        response = self.enroll(user)

        self.assertEqual(response.status_code, 400)
        self.assertIn('student', response.json())

    def test_no_inscribe_un_usuario_que_no_existe_ni_sin_indicarlo(self):
        url = section_students_url(self.section)
        missing = self.client.post(url, {'student': 999999}, format='json')
        empty = self.client.post(url, {}, format='json')

        self.assertEqual(missing.status_code, 400)
        self.assertEqual(empty.status_code, 400)
        self.assertIn('student', missing.json())
        self.assertIn('student', empty.json())

    def test_una_seccion_de_otra_carrera_no_existe_para_el_admin(self):
        other_section = Section.objects.create(
            course=create_course(self.prueba, code='ICO1000', program=self.other_program),
            academic_period=self.period,
            number=1,
            capacity=45,
        )

        self.assertEqual(self.enroll(self.beto, other_section).status_code, 404)
        self.assertEqual(self.students(other_section).status_code, 404)
        self.assertFalse(Enrollment.objects.exists())

    def test_una_seccion_que_no_existe_responde_404(self):
        url = '/api/academics/sections/999999/students/'

        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.post(url, {'student': self.beto.pk}, format='json').status_code, 404)

    def test_no_inscribe_en_una_seccion_desactivada_pero_la_lista_sigue_funcionando(self):
        self.enroll(self.beto)
        self.section.is_active = False
        self.section.save()
        carla = self.registered('carla', rut='22222222-2')

        response = self.enroll(carla)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})
        self.assertEqual(self.active_ids(), [self.beto.pk])
        self.assertEqual(self.students().status_code, 200)
        self.assertEqual(len(self.students().json()), 1)

    def test_inscribe_aunque_el_curso_o_el_periodo_esten_desactivados(self):
        # Las secciones que ya existían siguen operando (Section.clean), como al asignar el profesor.
        for target in (self.section.course, self.period):
            with self.subTest(target=type(target).__name__):
                target.is_active = False
                target.save()

                response = self.enroll(self.beto)

                self.assertEqual(response.status_code, 201)
                self.assertEqual(self.active_ids(), [self.beto.pk])

                target.is_active = True
                target.save()
                Enrollment.objects.all().delete()

    def test_solo_el_admin_de_carrera_usa_los_alumnos_de_la_seccion(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        others = [add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN), self.beto, superadmin]

        for user in others:
            self.client.force_login(user)
            self.assertEqual(self.students().status_code, 403, user.email)
            self.assertEqual(self.enroll(self.beto).status_code, 403, user.email)

        self.assertFalse(Enrollment.objects.exists())

    def test_sin_sesion_no_se_usan_los_alumnos_de_la_seccion(self):
        self.client.logout()

        self.assertEqual(self.students().status_code, 403)
        self.assertEqual(self.enroll(self.beto).status_code, 403)

    def test_con_la_carrera_desactivada_no_se_usan_los_alumnos_de_la_seccion(self):
        self.program.is_active = False
        self.program.save()

        self.assertEqual(self.students().status_code, 403)
        self.assertEqual(self.enroll(self.beto).status_code, 403)

    def test_solo_acepta_get_y_post(self):
        url = section_students_url(self.section)

        self.assertEqual(self.client.put(url, {'student': self.beto.pk}, format='json').status_code, 405)
        self.assertEqual(self.client.delete(url).status_code, 405)

    def test_la_lista_no_hace_una_consulta_por_cada_alumno(self):
        def queries():
            with CaptureQueriesContext(connection) as captured:
                self.students()
            return len(captured)

        self.enroll(self.beto)
        one_student = queries()
        for index, name in enumerate(['carla', 'dora', 'eva2', 'fito2']):
            self.enroll(self.registered(name, rut=f'7000000{index}-1'))

        self.assertEqual(queries(), one_student)


SECTIONS_URL = '/api/academics/sections/'


class ListSectionsTests(CourseApiTestCase):
    """
    Consultar las secciones de la carrera (E2-12): el Admin de Carrera ve solo las de su
    carrera y el SuperAdmin las de todas, con su curso, período, profesor, cupos y estado.
    """

    def setUp(self):
        super().setUp()
        # Dos secciones de la carrera, otra de una carrera hermana de la misma universidad
        # y otra de otra universidad.
        self.course = create_course(self.prueba, program=self.program)
        create_sections(self.course, self.period, 2, 40)
        self.sibling_program = create_program(self.prueba, name='Ingeniería Civil Industrial')
        sibling_course = create_course(self.prueba, code='ICI1000', name='Gestión', program=self.sibling_program)
        create_sections(sibling_course, self.period, 1, 30)
        otra_course = create_course(self.otra, code='ECO1000', name='Economía', program=self.otra_program)
        create_sections(otra_course, self.otra_period, 1, 50)

    def login_program_admin(self):
        self.client.force_login(self.add_program_admin(self.program))

    def listed(self, query=''):
        return self.client.get(SECTIONS_URL + query).json()

    def codes(self, sections):
        return [(section['course']['code'], section['number']) for section in sections]

    def test_rechaza_sin_sesion(self):
        self.client.logout()

        self.assertEqual(self.client.get(SECTIONS_URL).status_code, 403)

    def test_rechaza_a_usuarios_sin_el_rol(self):
        faculty_admin = User.objects.create_user('decano@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=faculty_admin, role=Role.FACULTY_ADMIN, faculty=self.program.faculty)
        users = [faculty_admin] + [
            add_user(self.prueba, role.value, role)
            for role in (Role.UNIVERSITY_ADMIN, Role.PROFESSOR, Role.STUDENT)
        ]
        for user in users:
            self.client.force_login(user)
            with self.subTest(user=user.email):
                self.assertEqual(self.client.get(SECTIONS_URL).status_code, 403)

    def test_el_admin_de_carrera_ve_solo_las_de_su_carrera(self):
        self.login_program_admin()

        response = self.client.get(SECTIONS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.codes(response.json()), [('ICC4204', 1), ('ICC4204', 2)])

    def test_el_superadmin_ve_las_de_todas_las_carreras(self):
        codes = self.codes(self.listed())

        self.assertCountEqual(codes, [('ICC4204', 1), ('ICC4204', 2), ('ICI1000', 1), ('ECO1000', 1)])

    def test_cada_seccion_trae_curso_periodo_cupos_y_estado(self):
        self.login_program_admin()

        section = self.listed()[0]

        self.assertEqual(
            section['course'],
            {
                'id': self.course.pk,
                'code': 'ICC4204',
                'name': 'Introducción a la Ingeniería de Software',
                'is_active': True,
            },
        )
        self.assertEqual(section['academic_period']['id'], self.period.pk)
        self.assertEqual(section['academic_period']['code'], '2026-20')
        self.assertEqual(section['capacity'], 40)
        self.assertTrue(section['is_active'])
        self.assertIsNone(section['professor'])

    def test_trae_el_profesor_asignado(self):
        ana = create_professor(self.prueba, 'ana', '11111111-1')
        Section.objects.filter(course=self.course, number=2).update(professor=ana)
        self.login_program_admin()

        sections = self.listed()

        self.assertIsNone(sections[0]['professor'])
        self.assertEqual(sections[1]['professor'], {'id': ana.pk, 'email': 'ana@prueba.cl', 'full_name': 'Ana'})

    def test_trae_la_carrera_y_la_universidad(self):
        section = next(s for s in self.listed() if s['course']['code'] == 'ECO1000')

        self.assertEqual(section['program'], {'id': self.otra_program.pk, 'name': 'Ingeniería Comercial'})
        self.assertEqual(section['university'], {'id': self.otra.pk, 'name': 'Otra Universidad'})

    def test_la_seccion_creada_aparece_en_la_lista(self):
        # Criterio 4 de E2-11: lo que se crea con el curso se ve al consultar las secciones.
        self.login_program_admin()
        self.create(code='ICC9999', name='Taller', section_count=2, capacity=25)

        codes = self.codes(self.listed())

        self.assertIn(('ICC9999', 1), codes)
        self.assertIn(('ICC9999', 2), codes)

    def test_ordena_por_periodo_curso_y_numero(self):
        # Section.Meta: el período más reciente primero, luego la sigla y el número.
        next_period = create_period(self.prueba, year=2027, term=AcademicPeriod.Term.FIRST)
        create_sections(create_course(self.prueba, code='AAA1000', name='Álgebra', program=self.program), self.period, 1, 40)
        create_sections(self.course, next_period, 1, 40)
        self.login_program_admin()

        sections = self.listed()

        self.assertEqual(
            [(s['academic_period']['code'], s['course']['code'], s['number']) for s in sections],
            [('2027-10', 'ICC4204', 1), ('2026-20', 'AAA1000', 1), ('2026-20', 'ICC4204', 1), ('2026-20', 'ICC4204', 2)],
        )

    def test_filtra_por_periodo(self):
        next_period = create_period(self.prueba, year=2027, term=AcademicPeriod.Term.FIRST)
        create_sections(self.course, next_period, 3, 40)
        self.login_program_admin()

        sections = self.listed(f'?academic_period={next_period.pk}')

        self.assertEqual(len(sections), 3)
        self.assertEqual({s['academic_period']['id'] for s in sections}, {next_period.pk})

    def test_un_periodo_que_no_es_numero_responde_400(self):
        self.login_program_admin()
        for value in ('abc', '', '1.5'):
            with self.subTest(value=value):
                response = self.client.get(f'{SECTIONS_URL}?academic_period={value}')

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'academic_period': [NOT_AN_INTEGER]})

    def test_el_periodo_de_otra_universidad_no_muestra_nada_al_admin_de_carrera(self):
        self.login_program_admin()

        response = self.client.get(f'{SECTIONS_URL}?academic_period={self.otra_period.pk}')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_muestra_las_secciones_desactivadas(self):
        Section.objects.filter(course=self.course, number=2).update(is_active=False)
        self.login_program_admin()

        sections = self.listed()

        self.assertEqual([s['is_active'] for s in sections], [True, False])

    def test_muestra_si_el_curso_esta_desactivado(self):
        # La sección sigue activa, pero su curso ya no admite operaciones nuevas.
        Course.objects.filter(pk=self.course.pk).update(is_active=False)
        self.login_program_admin()

        section = self.listed()[0]

        self.assertTrue(section['is_active'])
        self.assertFalse(section['course']['is_active'])

    def test_no_hace_una_consulta_por_cada_seccion(self):
        ana = create_professor(self.prueba, 'ana', '11111111-1')
        Section.objects.update(professor=ana)
        self.login_program_admin()
        with CaptureQueriesContext(connection) as two_sections:
            self.client.get(SECTIONS_URL)
        create_sections(self.course, create_period(self.prueba, year=2027, term=AcademicPeriod.Term.FIRST), 5, 40)
        Section.objects.update(professor=ana)

        with CaptureQueriesContext(connection) as seven_sections:
            self.client.get(SECTIONS_URL)

        self.assertEqual(len(seven_sections), len(two_sections))


def section_candidates_url(section):
    return f'/api/academics/sections/{section.pk}/students/candidates/'


def section_student_url(section, enrollment):
    return f'/api/academics/sections/{section.pk}/students/{enrollment.pk}/'


class EnrollmentApiTestCase(TestCase):
    """Preparación común de los candidatos (E2-16) y la desinscripción (E2-17) de una sección."""

    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.other_program = create_program(self.prueba, name='Ingeniería Comercial')
        self.period = create_period(self.prueba)
        self.section = Section.objects.create(
            course=create_course(self.prueba, program=self.program),
            academic_period=self.period,
            number=1,
            capacity=45,
        )
        self.jefe = User.objects.create_user('jefe@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=self.jefe, role=Role.PROGRAM_ADMIN, program=self.program)
        self.client.force_login(self.jefe)
        self.beto = self.registered('beto', rut='11111111-1')

    def registered(self, name, role=Role.STUDENT, rut='99999999-9', university=None, **fields):
        # Un usuario como el que deja E1-25 (registrar usuario): con perfil y su rol.
        university = university or self.prueba
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university, **fields)
        RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
        return user

    def other_program_section(self):
        return Section.objects.create(
            course=create_course(self.prueba, code='ICO1000', program=self.other_program),
            academic_period=self.period,
            number=1,
            capacity=45,
        )

    def forbidden_users(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        return [add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN), self.beto, superadmin]


class SectionStudentsCandidatesApiTests(EnrollmentApiTestCase):
    """Candidatos a inscribir en una sección (E2-16): alumnos de la universidad que aún no están inscritos."""

    def candidates(self, section=None):
        return self.client.get(section_candidates_url(section or self.section))

    def emails(self, section=None):
        return [item['email'] for item in self.candidates(section).json()]

    def test_ofrece_a_los_alumnos_de_la_universidad_con_su_nombre_y_correo(self):
        response = self.candidates()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [{'id': self.beto.pk, 'email': 'beto@prueba.cl', 'full_name': 'Beto'}])

    def test_no_ofrece_a_los_ya_inscritos(self):
        Enrollment.objects.create(section=self.section, student=self.beto)
        carla = self.registered('carla', rut='22222222-2')

        self.assertEqual(self.emails(), [carla.email])

    def test_si_ofrece_a_un_alumno_desinscrito(self):
        Enrollment.objects.create(section=self.section, student=self.beto, is_active=False)

        self.assertEqual(self.emails(), ['beto@prueba.cl'])

    def test_un_alumno_inscrito_en_otra_seccion_sigue_disponible_aqui(self):
        other = Section.objects.create(
            course=self.section.course, academic_period=self.period, number=2, capacity=45
        )
        Enrollment.objects.create(section=other, student=self.beto)

        self.assertEqual(self.emails(), ['beto@prueba.cl'])

    def test_no_ofrece_a_quienes_no_son_alumnos_de_la_universidad(self):
        self.registered('ana', role=Role.PROFESSOR, rut='33333333-3')
        self.registered('eva', rut='44444444-4', university=self.otra)
        self.registered('fito', rut='55555555-5', is_active=False)
        sin_perfil = User.objects.create_user('gabo@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=sin_perfil, role=Role.STUDENT)

        self.assertEqual(self.emails(), ['beto@prueba.cl'])

    def test_una_seccion_de_otra_carrera_o_inexistente_responde_404(self):
        self.assertEqual(self.candidates(self.other_program_section()).status_code, 404)
        self.assertEqual(self.client.get('/api/academics/sections/999999/students/candidates/').status_code, 404)

    def test_solo_el_admin_de_carrera_ve_los_candidatos(self):
        for user in self.forbidden_users():
            self.client.force_login(user)
            self.assertEqual(self.candidates().status_code, 403, user.email)

        self.client.logout()
        self.assertEqual(self.candidates().status_code, 403)

    def test_con_la_carrera_desactivada_no_se_ven_los_candidatos(self):
        self.program.is_active = False
        self.program.save()

        self.assertEqual(self.candidates().status_code, 403)

    def test_solo_acepta_get(self):
        url = section_candidates_url(self.section)

        self.assertEqual(self.client.post(url, {}, format='json').status_code, 405)
        self.assertEqual(self.client.delete(url).status_code, 405)


class SectionStudentUnenrollApiTests(EnrollmentApiTestCase):
    """Desinscribir a un alumno de una sección (E2-17): se desactiva la inscripción, no se borra."""

    def setUp(self):
        super().setUp()
        self.enrollment = Enrollment.objects.create(section=self.section, student=self.beto)

    def unenroll(self, section=None, enrollment=None):
        return self.client.delete(section_student_url(section or self.section, enrollment or self.enrollment))

    def listed(self):
        return [item['student']['email'] for item in self.client.get(section_students_url(self.section)).json()]

    def test_desinscribe_al_alumno_con_204(self):
        response = self.unenroll()

        self.assertEqual(response.status_code, 204)
        self.enrollment.refresh_from_db()
        self.assertFalse(self.enrollment.is_active)

    def test_conserva_la_fila_para_el_historial(self):
        self.unenroll()

        self.assertEqual(Enrollment.objects.filter(section=self.section, student=self.beto).count(), 1)

    def test_el_alumno_desinscrito_sale_de_la_lista_de_la_seccion(self):
        self.assertEqual(self.listed(), ['beto@prueba.cl'])

        self.unenroll()

        self.assertEqual(self.listed(), [])

    def test_el_alumno_desinscrito_vuelve_a_ser_candidato(self):
        self.unenroll()

        candidates = self.client.get(section_candidates_url(self.section)).json()

        self.assertEqual([item['email'] for item in candidates], ['beto@prueba.cl'])

    def test_se_puede_inscribir_de_nuevo_y_se_reactiva_la_misma_fila(self):
        self.unenroll()

        response = self.client.post(section_students_url(self.section), {'student': self.beto.pk}, format='json')

        self.assertEqual(response.status_code, 201)
        self.enrollment.refresh_from_db()
        self.assertTrue(self.enrollment.is_active)
        self.assertEqual(Enrollment.objects.count(), 1)

    def test_no_toca_las_inscripciones_de_otros_alumnos_ni_de_otras_secciones(self):
        carla = self.registered('carla', rut='22222222-2')
        other_enrollment = Enrollment.objects.create(section=self.section, student=carla)
        other_section = Section.objects.create(
            course=self.section.course, academic_period=self.period, number=2, capacity=45
        )
        elsewhere = Enrollment.objects.create(section=other_section, student=self.beto)

        self.unenroll()

        other_enrollment.refresh_from_db()
        elsewhere.refresh_from_db()
        self.assertTrue(other_enrollment.is_active)
        self.assertTrue(elsewhere.is_active)

    def test_una_inscripcion_ya_desinscrita_responde_404(self):
        self.unenroll()

        self.assertEqual(self.unenroll().status_code, 404)

    def test_una_inscripcion_de_otra_seccion_no_existe_en_esta(self):
        other_section = Section.objects.create(
            course=self.section.course, academic_period=self.period, number=2, capacity=45
        )
        elsewhere = Enrollment.objects.create(section=other_section, student=self.beto)

        response = self.unenroll(self.section, elsewhere)

        self.assertEqual(response.status_code, 404)
        elsewhere.refresh_from_db()
        self.assertTrue(elsewhere.is_active)

    def test_una_inscripcion_que_no_existe_responde_404(self):
        response = self.client.delete(f'/api/academics/sections/{self.section.pk}/students/999999/')

        self.assertEqual(response.status_code, 404)

    def test_una_seccion_de_otra_carrera_no_existe_para_el_admin(self):
        other_section = self.other_program_section()
        elsewhere = Enrollment.objects.create(section=other_section, student=self.beto)

        response = self.unenroll(other_section, elsewhere)

        self.assertEqual(response.status_code, 404)
        elsewhere.refresh_from_db()
        self.assertTrue(elsewhere.is_active)

    def test_en_una_seccion_desactivada_responde_409(self):
        self.section.is_active = False
        self.section.save()

        response = self.unenroll()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})
        self.enrollment.refresh_from_db()
        self.assertTrue(self.enrollment.is_active)

    def test_desinscribe_aunque_el_curso_o_el_periodo_esten_desactivados(self):
        # Las secciones que ya existían siguen operando (Section.clean), como al inscribir.
        for target in (self.section.course, self.period):
            with self.subTest(target=type(target).__name__):
                target.is_active = False
                target.save()
                self.enrollment.is_active = True
                self.enrollment.save()

                response = self.unenroll()

                self.assertEqual(response.status_code, 204)
                target.is_active = True
                target.save()

    def test_solo_el_admin_de_carrera_desinscribe(self):
        for user in self.forbidden_users():
            self.client.force_login(user)
            self.assertEqual(self.unenroll().status_code, 403, user.email)

        self.client.logout()
        self.assertEqual(self.unenroll().status_code, 403)
        self.enrollment.refresh_from_db()
        self.assertTrue(self.enrollment.is_active)

    def test_con_la_carrera_desactivada_no_se_desinscribe(self):
        self.program.is_active = False
        self.program.save()

        self.assertEqual(self.unenroll().status_code, 403)

    def test_solo_acepta_delete(self):
        url = section_student_url(self.section, self.enrollment)

        self.assertEqual(self.client.get(url).status_code, 405)
        self.assertEqual(self.client.put(url, {}, format='json').status_code, 405)
        self.assertEqual(self.client.post(url, {}, format='json').status_code, 405)
