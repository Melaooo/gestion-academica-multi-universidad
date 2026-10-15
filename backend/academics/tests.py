from datetime import date

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase

from accounts.models import Role, RoleAssignment, User
from accounts.scoping import filter_by_university
from institutions.models import University

from .models import AcademicPeriod, Course, Section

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


def add_user(university, name, role):
    user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
    RoleAssignment.objects.create(user=user, role=role)
    return user


class AcademicsTestCase(TestCase):
    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.period = create_period(self.prueba)
        self.course = Course.objects.create(code='ICC4204', name='Introducción a la Ingeniería de Software')


class CourseModelTests(TestCase):
    def test_guarda_la_sigla_en_mayusculas(self):
        course = Course.objects.create(code='icc4204', name='Introducción a la Ingeniería de Software')

        self.assertEqual(course.code, 'ICC4204')

    def test_clean_pasa_la_sigla_a_mayusculas(self):
        course = Course(code='icc4204', name='Introducción a la Ingeniería de Software')

        course.full_clean()

        self.assertEqual(course.code, 'ICC4204')

    def test_se_crea_activo(self):
        course = Course.objects.create(code='ICC4204', name='Introducción a la Ingeniería de Software')

        self.assertTrue(course.is_active)

    def test_se_muestra_con_sigla_y_nombre(self):
        course = Course(code='ICC4204', name='Introducción a la Ingeniería de Software')

        self.assertEqual(str(course), 'ICC4204 · Introducción a la Ingeniería de Software')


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
        other_course = Course.objects.create(code='ICC1001', name='Programación')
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
        course = Course.objects.create(code='ICC1001', name='Programación')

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
        retired_course = Course.objects.create(code='ICC1001', name='Programación', is_active=False)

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
            course=self.course, academic_period=create_period(self.otra), number=1
        )
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)

        self.assertCountEqual(self.visible_sections(superadmin), [self.section, other_section])
