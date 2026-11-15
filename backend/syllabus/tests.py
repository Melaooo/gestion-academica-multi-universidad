from datetime import UTC, date, datetime
from unittest import mock

from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, connection, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from academics.models import AcademicPeriod, Course, Enrollment, Section
from accounts.models import Role, RoleAssignment, User
from accounts.scoping import filter_by_university
from institutions.models import University
from organization.models import Faculty, Program

from .models import CourseSyllabus, ProposalStatus, ScheduleEntry, SectionStructure, StructureUnit
from .services import (
    ProposalConflict,
    approve,
    open_structure,
    open_syllabus,
    reject,
    replace_content,
    save_syllabus,
    submit,
)

REJECTION_REASON = 'Faltan las fechas de las evaluaciones.'

# Un PDF mínimo: el sistema no revisa lo que dice el syllabus.
PDF_CONTENT = b'%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'

# Un syllabus con su PDF ya subido, para crearlo directo en las pruebas.
WITH_PDF = {'pdf': PDF_CONTENT, 'pdf_name': 'syllabus-icc4204.pdf', 'pdf_size': len(PDF_CONTENT)}

MY_SECTIONS_URL = '/api/syllabus/my-sections/'
MY_COURSES_URL = '/api/syllabus/my-courses/'


def section_structures_url(section):
    return f'/api/syllabus/sections/{section.pk}/structures/'


def current_structure_url(section):
    return f'/api/syllabus/sections/{section.pk}/current-structure/'


def structure_url(structure, action=''):
    return f'/api/syllabus/structures/{structure.pk}/{action}'


def course_syllabi_url(course):
    return f'/api/syllabus/courses/{course.pk}/syllabi/'


def current_syllabus_url(course):
    return f'/api/syllabus/courses/{course.pk}/current-syllabus/'


def syllabus_url(syllabus, action=''):
    return f'/api/syllabus/syllabi/{syllabus.pk}/{action}'


def add_user(university, name, role):
    # Sin contraseña: estas pruebas no inician sesión, y así no se calcula el hash.
    user = User.objects.create_user(f'{name}@{university.domain}', university=university)
    RoleAssignment.objects.create(user=user, role=role)
    return user


def add_program_admin(program, name='admin.carrera'):
    # El rol Admin de Carrera siempre va con su carrera: sin ella, la base de datos no lo acepta.
    university = program.faculty.university
    user = User.objects.create_user(f'{name}@{university.domain}', university=university)
    RoleAssignment.objects.create(user=user, role=Role.PROGRAM_ADMIN, program=program)
    return user


def add_enrolled_student(section, name='alumno'):
    # Un alumno de la universidad de la sección, inscrito en ella (E2-16).
    student = add_user(section.academic_period.university, name, Role.STUDENT)
    Enrollment.objects.create(section=section, student=student)
    return student


def create_section(university, number=1, professor=None):
    """Sección de ICC4204 en el segundo semestre de 2026, que va del 3 de agosto al 11 de diciembre."""
    period, _ = AcademicPeriod.objects.get_or_create(
        university=university,
        year=2026,
        term=AcademicPeriod.Term.SECOND,
        defaults={
            'start_date': date(2026, 8, 3),
            'grades_deadline': date(2026, 12, 4),
            'end_date': date(2026, 12, 11),
        },
    )
    # El curso pertenece a una carrera (E2-05); la universidad se alcanza por su facultad.
    faculty, _ = Faculty.objects.get_or_create(university=university, name='Facultad de Ingeniería')
    program, _ = Program.objects.get_or_create(faculty=faculty, name='Ingeniería Civil en Computación')
    course, _ = Course.objects.get_or_create(
        program=program,
        code='ICC4204',
        defaults={'name': 'Introducción a la Ingeniería de Software'},
    )
    # Los cupos son obligatorios desde E2-11.
    return Section.objects.create(
        course=course, academic_period=period, number=number, capacity=45, professor=professor
    )


def create_structure(section, status=ProposalStatus.DRAFT, **fields):
    # Una propuesta rechazada siempre lleva motivo.
    if status == ProposalStatus.REJECTED:
        fields.setdefault('rejection_reason', REJECTION_REASON)
    return SectionStructure.objects.create(section=section, status=status, **fields)


def create_syllabus(course, status=ProposalStatus.DRAFT, **fields):
    # Una propuesta rechazada siempre lleva motivo.
    if status == ProposalStatus.REJECTED:
        fields.setdefault('rejection_reason', REJECTION_REASON)
    return CourseSyllabus.objects.create(course=course, status=status, **fields)


def create_course_like(course, code):
    """
    Otro curso de la misma universidad o carrera que `course`, con otra sigla. Lo copia
    para no depender de cómo se liga un curso a su universidad, que cambia con E2-05.
    """
    other = Course.objects.get(pk=course.pk)
    other.pk = None
    other._state.adding = True
    other.code = code
    other.save()
    return other


def pdf_upload(name='syllabus-icc4204.pdf', content=PDF_CONTENT):
    """El PDF tal como llega al servidor en una solicitud multipart."""
    return SimpleUploadedFile(name, content, content_type='application/pdf')


class SyllabusTestCase(TestCase):
    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)
        self.section = create_section(self.prueba, professor=self.professor)
        # El curso sale de la sección, para que solo create_section sepa cómo se crea un curso.
        self.course = self.section.course


class SectionStructureModelTests(SyllabusTestCase):
    """Una estructura nueva es un borrador de su sección, sin envío ni revisión."""

    def test_se_crea_en_borrador_sin_envio_ni_revision(self):
        structure = SectionStructure.objects.create(section=self.section)

        self.assertEqual(structure.status, ProposalStatus.DRAFT)
        self.assertEqual(structure.rejection_reason, '')
        self.assertIsNone(structure.submitted_at)
        self.assertIsNone(structure.submitted_by)
        self.assertIsNone(structure.reviewed_at)
        self.assertIsNone(structure.reviewed_by)

    def test_queda_asociada_a_su_seccion(self):
        structure = SectionStructure.objects.create(section=self.section)

        self.assertEqual(list(self.section.structures.all()), [structure])

    def test_se_muestra_con_su_seccion_y_su_estado(self):
        structure = SectionStructure.objects.create(section=self.section)

        self.assertEqual(str(structure), 'ICC4204 · 2026-20 · sección 1 · Borrador')


class OpenStructureTests(SyllabusTestCase):
    """Una sección tiene a lo más una propuesta abierta: en borrador, en revisión o rechazada."""

    def test_la_base_de_datos_rechaza_dos_borradores_en_la_misma_seccion(self):
        create_structure(self.section)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_structure(self.section)

    def test_no_se_crea_un_borrador_si_hay_una_propuesta_en_revision(self):
        create_structure(self.section, ProposalStatus.IN_REVIEW)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_structure(self.section)

    def test_no_se_crea_un_borrador_si_hay_una_propuesta_rechazada(self):
        create_structure(self.section, ProposalStatus.REJECTED)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_structure(self.section)

    def test_full_clean_informa_que_ya_hay_una_propuesta_abierta(self):
        create_structure(self.section)
        structure = SectionStructure(section=self.section)

        with self.assertRaises(ValidationError) as error:
            structure.full_clean()

        self.assertIn('La sección ya tiene una propuesta abierta.', error.exception.messages)

    def test_puede_haber_una_propuesta_abierta_y_una_version_vigente(self):
        create_structure(self.section, ProposalStatus.APPROVED)
        structure = SectionStructure(section=self.section)

        structure.full_clean()
        structure.save()

    def test_puede_haber_varias_versiones_reemplazadas(self):
        create_structure(self.section, ProposalStatus.SUPERSEDED)
        structure = SectionStructure(section=self.section, status=ProposalStatus.SUPERSEDED)

        structure.full_clean()
        structure.save()

    def test_otra_seccion_puede_tener_su_propia_propuesta_abierta(self):
        create_structure(self.section)
        structure = SectionStructure(section=create_section(self.prueba, number=2))

        structure.full_clean()
        structure.save()


class CurrentStructureTests(SyllabusTestCase):
    """Una sección tiene a lo más una versión vigente, que es la aprobada."""

    def test_la_base_de_datos_rechaza_dos_versiones_vigentes_en_la_misma_seccion(self):
        create_structure(self.section, ProposalStatus.APPROVED)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_structure(self.section, ProposalStatus.APPROVED)

    def test_full_clean_informa_que_ya_hay_una_version_vigente(self):
        create_structure(self.section, ProposalStatus.APPROVED)
        structure = SectionStructure(section=self.section, status=ProposalStatus.APPROVED)

        with self.assertRaises(ValidationError) as error:
            structure.full_clean()

        self.assertIn('La sección ya tiene una versión vigente.', error.exception.messages)

    def test_otra_seccion_puede_tener_su_propia_version_vigente(self):
        create_structure(self.section, ProposalStatus.APPROVED)
        structure = SectionStructure(section=create_section(self.prueba, number=2), status=ProposalStatus.APPROVED)

        structure.full_clean()
        structure.save()


class RejectionReasonTests(SyllabusTestCase):
    """Una propuesta rechazada siempre tiene motivo, y el motivo se conserva al reenviarla."""

    def test_la_base_de_datos_rechaza_una_propuesta_rechazada_sin_motivo(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            SectionStructure.objects.create(section=self.section, status=ProposalStatus.REJECTED)

    def test_full_clean_informa_que_falta_el_motivo(self):
        structure = SectionStructure(section=self.section, status=ProposalStatus.REJECTED)

        with self.assertRaises(ValidationError) as error:
            structure.full_clean()

        self.assertIn('Una propuesta rechazada necesita un motivo.', error.exception.messages)

    def test_el_motivo_se_conserva_cuando_vuelve_a_revision(self):
        structure = create_structure(self.section, ProposalStatus.REJECTED)

        structure.status = ProposalStatus.IN_REVIEW
        structure.save()
        structure.refresh_from_db()

        self.assertEqual(structure.rejection_reason, REJECTION_REASON)


class StructureDeleteTests(SyllabusTestCase):
    """
    No se borra una sección con estructuras, ni un usuario que envió o revisó una.
    Al borrar una estructura se borran sus unidades y su cronograma.
    """

    def test_no_se_borra_una_seccion_con_estructuras(self):
        create_structure(self.section)

        with self.assertRaises(ProtectedError):
            self.section.delete()

    def test_no_se_borra_un_usuario_que_envio_una_estructura(self):
        # Un profesor anterior de la sección: ya no está asignado a ella.
        former_professor = add_user(self.prueba, 'profesor.anterior', Role.PROFESSOR)
        create_structure(
            self.section, ProposalStatus.IN_REVIEW, submitted_by=former_professor, submitted_at=timezone.now()
        )

        with self.assertRaises(ProtectedError):
            former_professor.delete()

    def test_no_se_borra_un_usuario_que_reviso_una_estructura(self):
        reviewer = User.objects.create_user('revisor@prueba.cl', university=self.prueba)
        create_structure(self.section, ProposalStatus.APPROVED, reviewed_by=reviewer, reviewed_at=timezone.now())

        with self.assertRaises(ProtectedError):
            reviewer.delete()

    def test_al_borrar_la_estructura_se_borran_sus_unidades_y_su_cronograma(self):
        structure = create_structure(self.section)
        unit = StructureUnit.objects.create(structure=structure, order=1, title='Requisitos')
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 8, 12), activity='Clase', unit=unit)

        structure.delete()

        self.assertFalse(StructureUnit.objects.exists())
        self.assertFalse(ScheduleEntry.objects.exists())


class StructureUnitTests(SyllabusTestCase):
    """El número ordena las unidades y no se repite dentro de una estructura."""

    def setUp(self):
        super().setUp()
        self.structure = create_structure(self.section)

    def test_la_base_de_datos_rechaza_el_mismo_numero_en_la_misma_estructura(self):
        StructureUnit.objects.create(structure=self.structure, order=1, title='Requisitos')

        with self.assertRaises(IntegrityError), transaction.atomic():
            StructureUnit.objects.create(structure=self.structure, order=1, title='Diseño')

    def test_full_clean_informa_el_numero_repetido(self):
        StructureUnit.objects.create(structure=self.structure, order=1, title='Requisitos')
        unit = StructureUnit(structure=self.structure, order=1, title='Diseño')

        with self.assertRaises(ValidationError) as error:
            unit.full_clean()

        self.assertIn('Ya existe una unidad con ese número en esta estructura.', error.exception.messages)

    def test_el_numero_se_puede_repetir_en_otra_estructura(self):
        StructureUnit.objects.create(structure=self.structure, order=1, title='Requisitos')
        other_structure = create_structure(create_section(self.prueba, number=2))
        unit = StructureUnit(structure=other_structure, order=1, title='Requisitos')

        unit.full_clean()
        unit.save()

    def test_el_numero_debe_ser_mayor_que_cero(self):
        unit = StructureUnit(structure=self.structure, order=0, title='Requisitos')

        with self.assertRaises(ValidationError) as error:
            unit.full_clean()

        self.assertIn('order', error.exception.message_dict)

    def test_las_unidades_se_ordenan_por_numero(self):
        design = StructureUnit.objects.create(structure=self.structure, order=2, title='Diseño')
        requirements = StructureUnit.objects.create(structure=self.structure, order=1, title='Requisitos')

        self.assertEqual(list(self.structure.units.all()), [requirements, design])

    def test_se_muestra_con_su_numero_y_su_titulo(self):
        unit = StructureUnit(structure=self.structure, order=1, title='Requisitos')

        self.assertEqual(str(unit), '1. Requisitos')


class ScheduleEntryTests(SyllabusTestCase):
    """Cada fila cae dentro del período de la sección, en una unidad de su estructura o en ninguna."""

    def setUp(self):
        super().setUp()
        self.structure = create_structure(self.section)
        self.unit = StructureUnit.objects.create(structure=self.structure, order=1, title='Requisitos')

    def entry(self, **fields):
        # Fila válida sin guardar; cada test cambia solo lo que quiere probar.
        values = {'structure': self.structure, 'date': date(2026, 8, 12), 'activity': 'Introducción al curso'}
        values.update(fields)
        return ScheduleEntry(**values)

    def test_queda_asociada_a_una_unidad_de_su_estructura(self):
        entry = self.entry(unit=self.unit)

        entry.full_clean()
        entry.save()

        self.assertEqual(list(self.unit.schedule_entries.all()), [entry])

    def test_la_unidad_es_opcional(self):
        entry = self.entry()

        entry.full_clean()
        entry.save()

        self.assertIsNone(entry.unit)

    def test_rechaza_una_unidad_de_otra_estructura(self):
        other_structure = create_structure(create_section(self.prueba, number=2))
        other_unit = StructureUnit.objects.create(structure=other_structure, order=1, title='Requisitos')

        with self.assertRaises(ValidationError) as error:
            self.entry(unit=other_unit).full_clean()

        self.assertEqual(error.exception.message_dict['unit'], ['La unidad debe ser de la misma estructura.'])

    def test_rechaza_una_fecha_antes_del_inicio_del_periodo(self):
        with self.assertRaises(ValidationError) as error:
            self.entry(date=date(2026, 8, 2)).full_clean()

        self.assertEqual(
            error.exception.message_dict['date'],
            ['La fecha debe estar dentro del período: del 2026-08-03 al 2026-12-11.'],
        )

    def test_rechaza_una_fecha_despues_del_termino_del_periodo(self):
        with self.assertRaises(ValidationError) as error:
            self.entry(date=date(2026, 12, 12)).full_clean()

        self.assertIn('date', error.exception.message_dict)

    def test_acepta_las_fechas_de_inicio_y_de_termino_del_periodo(self):
        for day in [date(2026, 8, 3), date(2026, 12, 11)]:
            with self.subTest(day=day):
                self.entry(date=day).full_clean()

    def test_informa_los_dos_errores_juntos(self):
        other_structure = create_structure(create_section(self.prueba, number=2))
        other_unit = StructureUnit.objects.create(structure=other_structure, order=1, title='Requisitos')

        with self.assertRaises(ValidationError) as error:
            self.entry(date=date(2026, 12, 12), unit=other_unit).full_clean()

        self.assertCountEqual(error.exception.message_dict, ['date', 'unit'])

    def test_el_cronograma_se_ordena_por_fecha(self):
        later = ScheduleEntry.objects.create(structure=self.structure, date=date(2026, 8, 19), activity='Historias')
        earlier = ScheduleEntry.objects.create(structure=self.structure, date=date(2026, 8, 12), activity='Clase')

        self.assertEqual(list(self.structure.schedule.all()), [earlier, later])

    def test_en_una_misma_fecha_se_mantiene_el_orden_en_que_se_crearon(self):
        first = ScheduleEntry.objects.create(structure=self.structure, date=date(2026, 8, 12), activity='Clase')
        second = ScheduleEntry.objects.create(structure=self.structure, date=date(2026, 8, 12), activity='Control 1')

        self.assertEqual(list(self.structure.schedule.all()), [first, second])

    def test_al_borrar_la_unidad_la_fila_queda_sin_unidad(self):
        entry = ScheduleEntry.objects.create(
            structure=self.structure, date=date(2026, 8, 12), activity='Clase', unit=self.unit
        )

        self.unit.delete()
        entry.refresh_from_db()

        self.assertIsNone(entry.unit)

    def test_se_muestra_con_su_fecha_y_su_actividad(self):
        self.assertEqual(str(self.entry()), '12/08/2026 · Introducción al curso')


class SectionStructureAdminTests(SyllabusTestCase):
    def setUp(self):
        super().setUp()
        self.structure = create_structure(self.section)
        self.unit = StructureUnit.objects.create(structure=self.structure, order=1, title='Requisitos')
        ScheduleEntry.objects.create(structure=self.structure, date=date(2026, 8, 12), activity='Clase', unit=self.unit)
        self.client.force_login(User.objects.create_superuser('admin@example.com'))

    def change_url(self, structure):
        return f'/admin/syllabus/sectionstructure/{structure.pk}/change/'

    def test_las_paginas_del_admin_cargan(self):
        for url in [
            '/admin/syllabus/sectionstructure/',
            '/admin/syllabus/sectionstructure/add/',
            self.change_url(self.structure),
        ]:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)

    def test_el_cronograma_solo_ofrece_las_unidades_de_su_estructura(self):
        other_structure = create_structure(create_section(self.prueba, number=2))
        StructureUnit.objects.create(structure=other_structure, order=1, title='Unidad de otra sección')

        response = self.client.get(self.change_url(self.structure))

        schedule = next(
            inline.formset for inline in response.context['inline_admin_formsets']
            if inline.formset.model is ScheduleEntry
        )
        self.assertEqual(list(schedule.forms[0].fields['unit'].queryset), [self.unit])


class SectionStructureScopingTests(SyllabusTestCase):
    """Las estructuras se filtran por la universidad del período de su sección."""

    def setUp(self):
        super().setUp()
        self.structure = create_structure(self.section)
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

    def visible_structures(self, user):
        return list(filter_by_university(SectionStructure.objects.all(), user))

    def test_un_usuario_de_la_universidad_ve_la_estructura(self):
        self.assertEqual(self.visible_structures(self.professor), [self.structure])

    def test_un_usuario_de_otra_universidad_no_ve_la_estructura(self):
        user = add_user(self.otra, 'profesor', Role.PROFESSOR)

        self.assertEqual(self.visible_structures(user), [])

    def test_el_superadmin_ve_todas_las_estructuras(self):
        other_structure = create_structure(create_section(self.otra))
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)

        self.assertCountEqual(self.visible_structures(superadmin), [self.structure, other_structure])


class CourseSyllabusModelTests(SyllabusTestCase):
    """
    Un syllabus nuevo es un borrador de su curso, sin PDF hasta que el profesor lo sube.
    Las consultas dejan el PDF fuera. No se borra un curso que tenga syllabus.
    """

    def test_se_crea_en_borrador_sin_pdf_ni_motivo_del_cambio(self):
        syllabus = CourseSyllabus.objects.create(course=self.course)

        self.assertEqual(syllabus.status, ProposalStatus.DRAFT)
        self.assertIsNone(syllabus.pdf)
        self.assertEqual(syllabus.pdf_name, '')
        self.assertIsNone(syllabus.pdf_size)
        self.assertEqual(syllabus.change_reason, '')

    def test_un_borrador_puede_quedar_sin_pdf(self):
        syllabus = CourseSyllabus(course=self.course)

        syllabus.full_clean()
        syllabus.save()

    def test_las_consultas_dejan_el_pdf_fuera_hasta_que_se_usa(self):
        create_syllabus(self.course, **WITH_PDF)

        syllabus = CourseSyllabus.objects.get()

        self.assertIn('pdf', syllabus.get_deferred_fields())
        self.assertEqual(bytes(syllabus.pdf), PDF_CONTENT)

    def test_queda_asociado_a_su_curso(self):
        syllabus = CourseSyllabus.objects.create(course=self.course)

        self.assertEqual(list(self.course.syllabi.all()), [syllabus])

    def test_se_muestra_con_su_curso_y_su_estado(self):
        syllabus = CourseSyllabus.objects.create(course=self.course)

        self.assertEqual(str(syllabus), 'ICC4204 · Introducción a la Ingeniería de Software · Borrador')

    def test_no_se_borra_un_curso_con_syllabus(self):
        create_syllabus(self.course)
        # La sección también protege al curso: sin ella, lo único que impide borrarlo es el syllabus.
        self.section.delete()

        with self.assertRaises(ProtectedError):
            self.course.delete()


class OpenSyllabusTests(SyllabusTestCase):
    """Un curso tiene a lo más una propuesta de syllabus abierta: en borrador, en revisión o rechazada."""

    def test_la_base_de_datos_rechaza_dos_borradores_en_el_mismo_curso(self):
        create_syllabus(self.course)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_syllabus(self.course)

    def test_no_se_crea_un_borrador_si_hay_una_propuesta_en_revision(self):
        create_syllabus(self.course, ProposalStatus.IN_REVIEW)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_syllabus(self.course)

    def test_no_se_crea_un_borrador_si_hay_una_propuesta_rechazada(self):
        create_syllabus(self.course, ProposalStatus.REJECTED)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_syllabus(self.course)

    def test_full_clean_informa_que_ya_hay_una_propuesta_abierta(self):
        create_syllabus(self.course)
        syllabus = CourseSyllabus(course=self.course)

        with self.assertRaises(ValidationError) as error:
            syllabus.full_clean()

        self.assertIn('El curso ya tiene una propuesta abierta.', error.exception.messages)

    def test_puede_haber_una_propuesta_abierta_una_version_vigente_y_varias_reemplazadas(self):
        create_syllabus(self.course, ProposalStatus.SUPERSEDED)
        create_syllabus(self.course, ProposalStatus.SUPERSEDED)
        create_syllabus(self.course, ProposalStatus.APPROVED)
        syllabus = CourseSyllabus(course=self.course)

        syllabus.full_clean()
        syllabus.save()


class CurrentSyllabusTests(SyllabusTestCase):
    """Un curso tiene a lo más una versión vigente del syllabus, que es la aprobada."""

    def test_la_base_de_datos_rechaza_dos_versiones_vigentes_en_el_mismo_curso(self):
        create_syllabus(self.course, ProposalStatus.APPROVED)

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_syllabus(self.course, ProposalStatus.APPROVED)

    def test_full_clean_informa_que_ya_hay_una_version_vigente(self):
        create_syllabus(self.course, ProposalStatus.APPROVED)
        syllabus = CourseSyllabus(course=self.course, status=ProposalStatus.APPROVED)

        with self.assertRaises(ValidationError) as error:
            syllabus.full_clean()

        self.assertIn('El curso ya tiene una versión vigente.', error.exception.messages)


class SyllabusRejectionReasonTests(SyllabusTestCase):
    """Un syllabus rechazado siempre tiene motivo."""

    def test_la_base_de_datos_rechaza_un_syllabus_rechazado_sin_motivo(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            CourseSyllabus.objects.create(course=self.course, status=ProposalStatus.REJECTED)

    def test_full_clean_informa_que_falta_el_motivo(self):
        syllabus = CourseSyllabus(course=self.course, status=ProposalStatus.REJECTED)

        with self.assertRaises(ValidationError) as error:
            syllabus.full_clean()

        self.assertIn('Una propuesta rechazada necesita un motivo.', error.exception.messages)


class CourseSyllabusAdminTests(SyllabusTestCase):
    def setUp(self):
        super().setUp()
        self.syllabus = create_syllabus(self.course)
        self.client.force_login(User.objects.create_superuser('admin@example.com'))

    def test_las_paginas_del_admin_cargan(self):
        for url in [
            '/admin/syllabus/coursesyllabus/',
            '/admin/syllabus/coursesyllabus/?q=ICC4204',
            '/admin/syllabus/coursesyllabus/add/',
            f'/admin/syllabus/coursesyllabus/{self.syllabus.pk}/change/',
        ]:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)


class CourseSyllabusScopingTests(SyllabusTestCase):
    """Los syllabus se filtran por la universidad de su curso."""

    def setUp(self):
        super().setUp()
        self.syllabus = create_syllabus(self.course)
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

    def visible_syllabi(self, user):
        return list(filter_by_university(CourseSyllabus.objects.all(), user))

    def test_un_usuario_de_la_universidad_ve_el_syllabus(self):
        self.assertEqual(self.visible_syllabi(self.professor), [self.syllabus])

    def test_un_usuario_de_otra_universidad_no_ve_el_syllabus(self):
        user = add_user(self.otra, 'profesor', Role.PROFESSOR)

        self.assertEqual(self.visible_syllabi(user), [])

    def test_el_superadmin_ve_todos_los_syllabus(self):
        other_syllabus = create_syllabus(create_section(self.otra).course)
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)

        self.assertCountEqual(self.visible_syllabi(superadmin), [self.syllabus, other_syllabus])


class OpenStructureServiceTests(SyllabusTestCase):
    """Abrir una propuesta crea un borrador; si hay una versión vigente, parte de una copia suya."""

    def approved_structure(self):
        # Versión vigente con dos unidades y dos filas de cronograma, una de ellas sin unidad.
        current = create_structure(self.section, ProposalStatus.APPROVED)
        requirements = StructureUnit.objects.create(
            structure=current, order=1, title='Requisitos', description='Levantamiento y especificación.'
        )
        StructureUnit.objects.create(structure=current, order=2, title='Diseño')
        ScheduleEntry.objects.create(structure=current, date=date(2026, 8, 12), activity='Introducción al curso')
        ScheduleEntry.objects.create(
            structure=current, date=date(2026, 8, 19), activity='Historias de usuario', unit=requirements
        )
        return current

    def test_sin_version_vigente_crea_un_borrador_vacio(self):
        structure = open_structure(self.section)

        self.assertEqual(structure.section, self.section)
        self.assertEqual(structure.status, ProposalStatus.DRAFT)
        self.assertFalse(structure.units.exists())
        self.assertFalse(structure.schedule.exists())

    def test_con_version_vigente_copia_sus_unidades_y_su_cronograma(self):
        self.approved_structure()

        structure = open_structure(self.section)

        self.assertEqual(structure.status, ProposalStatus.DRAFT)
        self.assertEqual(
            list(structure.units.values_list('order', 'title', 'description')),
            [(1, 'Requisitos', 'Levantamiento y especificación.'), (2, 'Diseño', '')],
        )
        self.assertEqual(
            list(structure.schedule.values_list('date', 'activity', 'unit__order')),
            [(date(2026, 8, 12), 'Introducción al curso', None), (date(2026, 8, 19), 'Historias de usuario', 1)],
        )

    def test_la_copia_no_comparte_unidades_ni_filas_con_la_version_vigente(self):
        current = self.approved_structure()

        structure = open_structure(self.section)

        copied_entry = structure.schedule.get(activity='Historias de usuario')
        self.assertEqual(copied_entry.unit.structure, structure)
        self.assertEqual(current.units.count(), 2)
        self.assertEqual(current.schedule.count(), 2)

    def test_la_version_vigente_sigue_vigente(self):
        current = self.approved_structure()

        open_structure(self.section)
        current.refresh_from_db()

        self.assertEqual(current.status, ProposalStatus.APPROVED)

    def test_no_abre_otra_si_la_seccion_ya_tiene_una_propuesta_abierta(self):
        for status in [ProposalStatus.DRAFT, ProposalStatus.IN_REVIEW, ProposalStatus.REJECTED]:
            with self.subTest(status=status):
                existing = create_structure(self.section, status)

                with self.assertRaisesMessage(ProposalConflict, 'La sección ya tiene una propuesta abierta.'):
                    open_structure(self.section)

                existing.delete()

    def test_no_abre_en_una_seccion_desactivada(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        with self.assertRaisesMessage(ProposalConflict, 'La sección está desactivada.'):
            open_structure(self.section)

        self.assertFalse(SectionStructure.objects.exists())

    def test_si_otra_solicitud_abre_al_mismo_tiempo_responde_el_mismo_conflicto(self):
        # Simula la carrera: el chequeo previo no alcanza a ver la otra propuesta, pero la base de datos sí.
        create_structure(self.section)

        with mock.patch('syllabus.services._has_open_proposal', return_value=False):
            with self.assertRaisesMessage(ProposalConflict, 'La sección ya tiene una propuesta abierta.'):
                open_structure(self.section)

        self.assertEqual(SectionStructure.objects.count(), 1)


class SubmitServiceTests(SyllabusTestCase):
    """Se envía a revisión un borrador o una rechazada, con al menos una unidad y una fila de cronograma."""

    def complete_structure(self, status=ProposalStatus.DRAFT):
        structure = create_structure(self.section, status)
        unit = StructureUnit.objects.create(structure=structure, order=1, title='Requisitos')
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 8, 12), activity='Clase', unit=unit)
        return structure

    def test_envia_un_borrador_completo(self):
        structure = self.complete_structure()

        submitted = submit(structure, self.professor)

        self.assertEqual(submitted.status, ProposalStatus.IN_REVIEW)
        self.assertEqual(submitted.submitted_by, self.professor)
        self.assertIsNotNone(submitted.submitted_at)
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.IN_REVIEW)

    def test_reenvia_una_propuesta_rechazada_y_conserva_el_motivo(self):
        structure = self.complete_structure(ProposalStatus.REJECTED)

        submitted = submit(structure, self.professor)

        self.assertEqual(submitted.status, ProposalStatus.IN_REVIEW)
        self.assertEqual(submitted.rejection_reason, REJECTION_REASON)

    def test_no_envia_una_propuesta_sin_unidades(self):
        structure = create_structure(self.section)
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 8, 12), activity='Clase')

        with self.assertRaisesMessage(ProposalConflict, 'la propuesta necesita al menos una unidad y una fila'):
            submit(structure, self.professor)

        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.DRAFT)

    def test_no_envia_una_propuesta_sin_cronograma(self):
        structure = create_structure(self.section)
        StructureUnit.objects.create(structure=structure, order=1, title='Requisitos')

        with self.assertRaisesMessage(ProposalConflict, 'la propuesta necesita al menos una unidad y una fila'):
            submit(structure, self.professor)

    def test_no_envia_una_propuesta_en_revision_aprobada_ni_reemplazada(self):
        for status in [ProposalStatus.IN_REVIEW, ProposalStatus.APPROVED, ProposalStatus.SUPERSEDED]:
            with self.subTest(status=status):
                structure = self.complete_structure(status)

                with self.assertRaisesMessage(ProposalConflict, 'Solo se puede enviar una propuesta en borrador o rechazada.'):
                    submit(structure, self.professor)

                structure.delete()

    def test_no_envia_en_una_seccion_desactivada(self):
        structure = self.complete_structure()
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        with self.assertRaisesMessage(ProposalConflict, 'La sección está desactivada.'):
            submit(structure, self.professor)


class ApproveServiceTests(SyllabusTestCase):
    """Aprobar una propuesta en revisión la deja vigente, y la vigente anterior pasa al historial."""

    def setUp(self):
        super().setUp()
        # Los servicios no revisan roles: cualquier usuario sirve para registrar quién revisó.
        self.reviewer = User.objects.create_user('revisor@prueba.cl', university=self.prueba)

    def test_aprueba_una_propuesta_en_revision(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        approved = approve(structure, self.reviewer)

        self.assertEqual(approved.status, ProposalStatus.APPROVED)
        self.assertEqual(approved.reviewed_by, self.reviewer)
        self.assertIsNotNone(approved.reviewed_at)
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.APPROVED)

    def test_la_version_vigente_anterior_pasa_a_reemplazada(self):
        previous = create_structure(self.section, ProposalStatus.APPROVED)
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        approve(structure, self.reviewer)
        previous.refresh_from_db()

        self.assertEqual(previous.status, ProposalStatus.SUPERSEDED)

    def test_el_historial_se_conserva(self):
        oldest = create_structure(self.section, ProposalStatus.SUPERSEDED)
        create_structure(self.section, ProposalStatus.APPROVED)
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        approve(structure, self.reviewer)
        oldest.refresh_from_db()

        self.assertEqual(oldest.status, ProposalStatus.SUPERSEDED)
        self.assertEqual(self.section.structures.filter(status=ProposalStatus.SUPERSEDED).count(), 2)

    def test_no_aprueba_una_propuesta_que_no_esta_en_revision(self):
        for status in [ProposalStatus.DRAFT, ProposalStatus.REJECTED, ProposalStatus.APPROVED, ProposalStatus.SUPERSEDED]:
            with self.subTest(status=status):
                structure = create_structure(self.section, status)

                with self.assertRaisesMessage(ProposalConflict, 'Solo se puede aprobar o rechazar una propuesta en revisión.'):
                    approve(structure, self.reviewer)

                structure.refresh_from_db()
                self.assertEqual(structure.status, status)
                structure.delete()

    def test_si_no_se_puede_aprobar_la_version_vigente_no_cambia(self):
        current = create_structure(self.section, ProposalStatus.APPROVED)
        draft = create_structure(self.section)

        with self.assertRaises(ProposalConflict):
            approve(draft, self.reviewer)

        current.refresh_from_db()
        self.assertEqual(current.status, ProposalStatus.APPROVED)


class RejectServiceTests(SyllabusTestCase):
    """Rechazar una propuesta en revisión exige un motivo y no toca la versión vigente."""

    def setUp(self):
        super().setUp()
        self.reviewer = User.objects.create_user('revisor@prueba.cl', university=self.prueba)

    def test_rechaza_una_propuesta_en_revision_con_su_motivo(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        rejected = reject(structure, self.reviewer, REJECTION_REASON)

        self.assertEqual(rejected.status, ProposalStatus.REJECTED)
        self.assertEqual(rejected.rejection_reason, REJECTION_REASON)
        self.assertEqual(rejected.reviewed_by, self.reviewer)
        self.assertIsNotNone(rejected.reviewed_at)
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.REJECTED)

    def test_quita_los_espacios_sobrantes_del_motivo(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        rejected = reject(structure, self.reviewer, f'  {REJECTION_REASON}\n')

        self.assertEqual(rejected.rejection_reason, REJECTION_REASON)

    def test_exige_un_motivo(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        for reason in ['', '   ', None]:
            with self.subTest(reason=reason):
                with self.assertRaises(ValidationError) as error:
                    reject(structure, self.reviewer, reason)

                self.assertEqual(error.exception.message_dict, {'reason': ['El motivo de rechazo es obligatorio.']})

        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.IN_REVIEW)

    def test_un_nuevo_rechazo_reemplaza_el_motivo_anterior(self):
        # Una propuesta ya rechazada una vez, corregida y reenviada.
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW, rejection_reason='Falta el cronograma.')

        rejected = reject(structure, self.reviewer, REJECTION_REASON)

        self.assertEqual(rejected.rejection_reason, REJECTION_REASON)

    def test_no_rechaza_una_propuesta_que_no_esta_en_revision(self):
        for status in [ProposalStatus.DRAFT, ProposalStatus.REJECTED, ProposalStatus.APPROVED, ProposalStatus.SUPERSEDED]:
            with self.subTest(status=status):
                structure = create_structure(self.section, status)

                with self.assertRaisesMessage(ProposalConflict, 'Solo se puede aprobar o rechazar una propuesta en revisión.'):
                    reject(structure, self.reviewer, REJECTION_REASON)

                structure.delete()

    def test_la_version_vigente_no_cambia_al_rechazar(self):
        current = create_structure(self.section, ProposalStatus.APPROVED)
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        reject(structure, self.reviewer, REJECTION_REASON)
        current.refresh_from_db()

        self.assertEqual(current.status, ProposalStatus.APPROVED)


class ProposalCycleTests(SyllabusTestCase):
    """El ciclo completo de una estructura, desde el primer borrador hasta un cambio aprobado."""

    def setUp(self):
        super().setUp()
        self.reviewer = User.objects.create_user('revisor@prueba.cl', university=self.prueba)

    def add_unit(self, structure, title):
        # Lo que el profesor guarda en el borrador; el endpoint para guardar llega con la API del profesor.
        unit = StructureUnit.objects.create(structure=structure, order=structure.units.count() + 1, title=title)
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 8, 12), activity=f'Clase de {title}', unit=unit)

    def test_de_un_borrador_a_un_cambio_aprobado(self):
        first = open_structure(self.section)
        self.add_unit(first, 'Requisitos')
        submit(first, self.professor)
        reject(first, self.reviewer, 'Falta la unidad de diseño.')

        # El profesor corrige la misma propuesta y la vuelve a enviar.
        self.add_unit(first, 'Diseño')
        submit(first, self.professor)
        approve(first, self.reviewer)

        # Un cambio sobre lo aprobado parte de una copia de la versión vigente.
        change = open_structure(self.section)
        self.assertEqual(list(change.units.values_list('title', flat=True)), ['Requisitos', 'Diseño'])
        submit(change, self.professor)
        approve(change, self.reviewer)

        first.refresh_from_db()
        change.refresh_from_db()
        self.assertEqual(first.status, ProposalStatus.SUPERSEDED)
        self.assertEqual(change.status, ProposalStatus.APPROVED)


class SyllabusApiTestCase(SyllabusTestCase):
    """Base de las pruebas de la API: el profesor de la sección tiene la sesión iniciada."""

    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_login(self.professor)


class MySectionsApiTests(SyllabusApiTestCase):
    """GET my-sections/: las secciones del profesor, con el estado de su estructura."""

    def test_muestra_las_secciones_del_profesor_con_su_curso_y_su_periodo(self):
        response = self.client.get(MY_SECTIONS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [{
            'id': self.section.pk,
            'number': 1,
            'is_active': True,
            'course': {
                'id': self.section.course_id,
                'code': 'ICC4204',
                'name': 'Introducción a la Ingeniería de Software',
            },
            'period': {
                'id': self.section.academic_period_id,
                'code': '2026-20',
                'start_date': '2026-08-03',
                'end_date': '2026-12-11',
            },
            'current_structure': None,
            'open_structure': None,
        }])

    def test_incluye_la_version_vigente_y_la_propuesta_abierta(self):
        current = create_structure(self.section, ProposalStatus.APPROVED, reviewed_at=timezone.now())
        proposal = create_structure(self.section, ProposalStatus.REJECTED)

        section = self.client.get(MY_SECTIONS_URL).json()[0]

        self.assertEqual(section['current_structure']['id'], current.pk)
        self.assertIsNotNone(section['current_structure']['reviewed_at'])
        self.assertEqual(section['open_structure'], {'id': proposal.pk, 'status': 'rejected'})

    def test_no_muestra_las_versiones_reemplazadas(self):
        create_structure(self.section, ProposalStatus.SUPERSEDED)

        section = self.client.get(MY_SECTIONS_URL).json()[0]

        self.assertIsNone(section['current_structure'])
        self.assertIsNone(section['open_structure'])

    def test_incluye_las_secciones_desactivadas(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        section = self.client.get(MY_SECTIONS_URL).json()[0]

        self.assertFalse(section['is_active'])

    def test_no_muestra_las_secciones_de_otros_profesores(self):
        create_section(self.prueba, number=2, professor=add_user(self.prueba, 'otro.profesor', Role.PROFESSOR))
        create_section(self.prueba, number=3)

        response = self.client.get(MY_SECTIONS_URL)

        self.assertEqual([section['id'] for section in response.json()], [self.section.pk])

    def test_un_profesor_de_otra_universidad_no_ve_las_secciones_de_esta(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        response = self.client.get(MY_SECTIONS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_rechaza_a_un_usuario_sin_el_rol_profesor_ni_alumno(self):
        self.client.force_login(add_program_admin(self.course.program))

        self.assertEqual(self.client.get(MY_SECTIONS_URL).status_code, 403)

    def test_muestra_al_alumno_sus_secciones_con_la_version_vigente(self):
        current = create_structure(self.section, ProposalStatus.APPROVED, reviewed_at=timezone.now())
        # El alumno no ve propuestas: la abierta de la sección no aparece.
        create_structure(self.section, ProposalStatus.IN_REVIEW)
        self.client.force_login(add_enrolled_student(self.section))

        response = self.client.get(MY_SECTIONS_URL)

        self.assertEqual(response.status_code, 200)
        section = response.json()[0]
        self.assertEqual(section['id'], self.section.pk)
        self.assertEqual(section['current_structure']['id'], current.pk)
        self.assertIsNone(section['open_structure'])

    def test_al_alumno_solo_le_muestra_las_secciones_donde_esta_inscrito(self):
        enrolled = create_section(self.prueba, number=2)
        left = create_section(self.prueba, number=3)
        student = add_enrolled_student(enrolled)
        # De la sección 3 se desinscribió, así que ya no aparece (E2-17).
        Enrollment.objects.create(section=left, student=student, is_active=False)
        self.client.force_login(student)

        response = self.client.get(MY_SECTIONS_URL)

        self.assertEqual([section['id'] for section in response.json()], [enrolled.pk])

    def test_un_alumno_sin_inscripciones_recibe_una_lista_vacia(self):
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        response = self.client.get(MY_SECTIONS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_rechaza_sin_sesion(self):
        self.client.logout()

        self.assertEqual(self.client.get(MY_SECTIONS_URL).status_code, 403)

    def test_la_cantidad_de_consultas_no_crece_con_las_secciones(self):
        with CaptureQueriesContext(connection) as with_one_section:
            self.client.get(MY_SECTIONS_URL)
        for number in [2, 3]:
            section = create_section(self.prueba, number=number, professor=self.professor)
            create_structure(section, ProposalStatus.APPROVED)
            create_structure(section, ProposalStatus.IN_REVIEW)

        with CaptureQueriesContext(connection) as with_three_sections:
            response = self.client.get(MY_SECTIONS_URL)

        self.assertEqual(len(response.json()), 3)
        self.assertEqual(len(with_three_sections), len(with_one_section))


class CreateStructureApiTests(SyllabusApiTestCase):
    """POST sections/<id>/structures/: abre una propuesta en borrador."""

    def test_abre_un_borrador_con_el_formato_del_contrato(self):
        response = self.client.post(section_structures_url(self.section))

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertCountEqual(data, [
            'id', 'section', 'status', 'rejection_reason', 'units', 'schedule',
            'updated_at', 'submitted_at', 'submitted_by', 'reviewed_at', 'reviewed_by',
        ])
        self.assertEqual(data['id'], SectionStructure.objects.get().pk)
        self.assertEqual(data['section']['id'], self.section.pk)
        self.assertEqual(data['status'], 'draft')
        self.assertEqual(data['units'], [])
        self.assertEqual(data['schedule'], [])
        for field in ['rejection_reason', 'submitted_at', 'submitted_by', 'reviewed_at', 'reviewed_by']:
            self.assertIsNone(data[field], field)

    def test_parte_de_una_copia_de_la_version_vigente(self):
        current = create_structure(self.section, ProposalStatus.APPROVED)
        unit = StructureUnit.objects.create(structure=current, order=1, title='Requisitos')
        ScheduleEntry.objects.create(structure=current, date=date(2026, 8, 12), activity='Clase', unit=unit)

        data = self.client.post(section_structures_url(self.section)).json()

        self.assertEqual(data['units'], [{'order': 1, 'title': 'Requisitos', 'description': ''}])
        self.assertEqual(data['schedule'], [{'date': '2026-08-12', 'activity': 'Clase', 'unit': 1}])

    def test_responde_409_si_ya_hay_una_propuesta_abierta(self):
        create_structure(self.section, ProposalStatus.IN_REVIEW)

        response = self.client.post(section_structures_url(self.section))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La sección ya tiene una propuesta abierta.'})

    def test_responde_409_si_la_seccion_esta_desactivada(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        response = self.client.post(section_structures_url(self.section))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La sección está desactivada.'})

    def test_responde_404_si_la_seccion_es_de_otro_profesor(self):
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        other_section = create_section(self.prueba, number=2, professor=other_professor)

        response = self.client.post(section_structures_url(other_section))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La sección no existe.'})
        self.assertFalse(SectionStructure.objects.exists())

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        response = self.client.post(section_structures_url(self.section))

        self.assertEqual(response.status_code, 404)

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        response = self.client.post(section_structures_url(self.section))

        self.assertEqual(response.status_code, 403)
        self.assertFalse(SectionStructure.objects.exists())


class StructureDetailApiTests(SyllabusApiTestCase):
    """GET structures/<id>/: el detalle de una propuesta de una sección del profesor."""

    def test_muestra_la_propuesta_con_sus_unidades_su_cronograma_y_su_revision(self):
        reviewer = User.objects.create_user('revisor@prueba.cl', university=self.prueba)
        structure = create_structure(
            self.section,
            ProposalStatus.REJECTED,
            submitted_by=self.professor,
            submitted_at=datetime(2026, 10, 16, 14, 20, tzinfo=UTC),
            reviewed_by=reviewer,
            reviewed_at=datetime(2026, 10, 16, 18, 2, tzinfo=UTC),
        )
        StructureUnit.objects.create(structure=structure, order=2, title='Diseño')
        requirements = StructureUnit.objects.create(
            structure=structure, order=1, title='Requisitos', description='Levantamiento.'
        )
        ScheduleEntry.objects.create(
            structure=structure, date=date(2026, 8, 19), activity='Historias de usuario', unit=requirements
        )
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 8, 12), activity='Introducción al curso')

        response = self.client.get(structure_url(structure))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'rejected')
        self.assertEqual(data['rejection_reason'], REJECTION_REASON)
        self.assertEqual(data['units'], [
            {'order': 1, 'title': 'Requisitos', 'description': 'Levantamiento.'},
            {'order': 2, 'title': 'Diseño', 'description': ''},
        ])
        self.assertEqual(data['schedule'], [
            {'date': '2026-08-12', 'activity': 'Introducción al curso', 'unit': None},
            {'date': '2026-08-19', 'activity': 'Historias de usuario', 'unit': 1},
        ])
        # Las fechas con hora salen en la zona horaria de Chile.
        self.assertEqual(data['submitted_by'], 'profesor@prueba.cl')
        self.assertEqual(data['submitted_at'], '2026-10-16T11:20:00-03:00')
        self.assertEqual(data['reviewed_by'], 'revisor@prueba.cl')
        self.assertEqual(data['reviewed_at'], '2026-10-16T15:02:00-03:00')

    def test_el_profesor_ve_sus_propuestas_en_cualquier_estado(self):
        for status in ProposalStatus.values:
            with self.subTest(status=status):
                structure = create_structure(self.section, status)

                self.assertEqual(self.client.get(structure_url(structure)).status_code, 200)

                structure.delete()

    def test_responde_404_si_la_propuesta_es_de_otro_profesor(self):
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        structure = create_structure(create_section(self.prueba, number=2, professor=other_professor))

        response = self.client.get(structure_url(structure))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La propuesta no existe.'})

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        structure = create_structure(self.section)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        self.assertEqual(self.client.get(structure_url(structure)).status_code, 404)

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        structure = create_structure(self.section)
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        self.assertEqual(self.client.get(structure_url(structure)).status_code, 403)

    def test_la_cantidad_de_consultas_no_crece_con_el_contenido(self):
        structure = create_structure(self.section)
        unit = StructureUnit.objects.create(structure=structure, order=1, title='Unidad 1')
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 8, 12), activity='Clase 1', unit=unit)
        with CaptureQueriesContext(connection) as with_one_row:
            self.client.get(structure_url(structure))
        for number in range(2, 6):
            unit = StructureUnit.objects.create(structure=structure, order=number, title=f'Unidad {number}')
            ScheduleEntry.objects.create(
                structure=structure, date=date(2026, 8, 12 + number), activity=f'Clase {number}', unit=unit
            )

        with CaptureQueriesContext(connection) as with_five_rows:
            response = self.client.get(structure_url(structure))

        self.assertEqual(len(response.json()['schedule']), 5)
        self.assertEqual(len(with_five_rows), len(with_one_row))


class SubmitStructureApiTests(SyllabusApiTestCase):
    """POST structures/<id>/submit/: envía a revisión un borrador o una rechazada ya corregida."""

    def complete_structure(self, status=ProposalStatus.DRAFT, section=None):
        structure = create_structure(section or self.section, status)
        unit = StructureUnit.objects.create(structure=structure, order=1, title='Requisitos')
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 8, 12), activity='Clase', unit=unit)
        return structure

    def test_envia_la_propuesta_a_revision(self):
        structure = self.complete_structure()

        response = self.client.post(structure_url(structure, 'submit/'))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'in_review')
        self.assertEqual(data['submitted_by'], 'profesor@prueba.cl')
        self.assertIsNotNone(data['submitted_at'])
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.IN_REVIEW)

    def test_reenvia_una_propuesta_rechazada_y_mantiene_el_motivo(self):
        structure = self.complete_structure(ProposalStatus.REJECTED)

        response = self.client.post(structure_url(structure, 'submit/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'in_review')
        self.assertEqual(response.json()['rejection_reason'], REJECTION_REASON)

    def test_responde_409_si_la_propuesta_esta_incompleta(self):
        structure = create_structure(self.section)

        response = self.client.post(structure_url(structure, 'submit/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {
            'detail': 'Para enviarla, la propuesta necesita al menos una unidad y una fila en el cronograma.',
        })

    def test_responde_409_si_ya_esta_en_revision(self):
        structure = self.complete_structure(ProposalStatus.IN_REVIEW)

        response = self.client.post(structure_url(structure, 'submit/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede enviar una propuesta en borrador o rechazada.'})

    def test_responde_409_si_la_seccion_esta_desactivada(self):
        structure = self.complete_structure()
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        response = self.client.post(structure_url(structure, 'submit/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La sección está desactivada.'})

    def test_responde_404_si_la_propuesta_es_de_otro_profesor(self):
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        structure = self.complete_structure(section=create_section(self.prueba, number=2, professor=other_professor))

        response = self.client.post(structure_url(structure, 'submit/'))

        self.assertEqual(response.status_code, 404)
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.DRAFT)

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        structure = self.complete_structure()
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        self.assertEqual(self.client.post(structure_url(structure, 'submit/')).status_code, 404)

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        structure = self.complete_structure()
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        response = self.client.post(structure_url(structure, 'submit/'))

        self.assertEqual(response.status_code, 403)
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.DRAFT)

    def test_el_profesor_abre_guarda_y_envia_su_estructura_por_la_api(self):
        structure_id = self.client.post(section_structures_url(self.section)).json()['id']
        self.client.put(f'/api/syllabus/structures/{structure_id}/', {
            'units': [{'title': 'Requisitos'}],
            'schedule': [{'date': '2026-08-12', 'activity': 'Introducción al curso', 'unit': 1}],
        }, format='json')

        response = self.client.post(f'/api/syllabus/structures/{structure_id}/submit/')

        self.assertEqual(response.status_code, 200)
        section = self.client.get(MY_SECTIONS_URL).json()[0]
        self.assertEqual(section['open_structure'], {'id': structure_id, 'status': 'in_review'})


class CurrentStructureApiTests(SyllabusApiTestCase):
    """GET sections/<id>/current-structure/: la versión vigente de la sección."""

    def test_muestra_la_version_vigente(self):
        current = create_structure(self.section, ProposalStatus.APPROVED)
        # Una propuesta abierta no reemplaza a la vigente hasta que se aprueba.
        create_structure(self.section)

        response = self.client.get(current_structure_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], current.pk)
        self.assertEqual(response.json()['status'], 'approved')

    def test_responde_404_si_la_seccion_no_tiene_version_vigente(self):
        create_structure(self.section, ProposalStatus.IN_REVIEW)

        response = self.client.get(current_structure_url(self.section))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La sección todavía no tiene una estructura aprobada.'})

    def test_responde_404_si_la_seccion_es_de_otro_profesor(self):
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        other_section = create_section(self.prueba, number=2, professor=other_professor)
        create_structure(other_section, ProposalStatus.APPROVED)

        response = self.client.get(current_structure_url(other_section))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La sección no existe.'})

    def test_rechaza_a_un_usuario_sin_el_rol_profesor_ni_alumno(self):
        create_structure(self.section, ProposalStatus.APPROVED)
        self.client.force_login(add_program_admin(self.course.program))

        self.assertEqual(self.client.get(current_structure_url(self.section)).status_code, 403)

    def test_el_alumno_inscrito_ve_la_version_vigente(self):
        current = create_structure(self.section, ProposalStatus.APPROVED)
        # Mientras un cambio está en revisión, el alumno sigue viendo la versión aprobada.
        create_structure(self.section, ProposalStatus.IN_REVIEW)
        self.client.force_login(add_enrolled_student(self.section))

        response = self.client.get(current_structure_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], current.pk)
        self.assertEqual(response.json()['status'], 'approved')

    def test_el_alumno_no_ve_las_propuestas(self):
        self.client.force_login(add_enrolled_student(self.section))

        for status in [ProposalStatus.DRAFT, ProposalStatus.IN_REVIEW, ProposalStatus.REJECTED]:
            with self.subTest(status=status):
                structure = create_structure(self.section, status)

                response = self.client.get(current_structure_url(self.section))

                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), {'detail': 'La sección todavía no tiene una estructura aprobada.'})
                structure.delete()

    def test_el_alumno_no_ve_los_datos_internos_de_la_revision(self):
        # Una versión que se rechazó, se corrigió y se aprobó conserva el motivo del rechazo, que es
        # para el profesor, igual que quién la envió y la aprobó.
        create_structure(
            self.section,
            ProposalStatus.APPROVED,
            rejection_reason=REJECTION_REASON,
            submitted_by=self.professor,
            submitted_at=timezone.now(),
            reviewed_by=add_program_admin(self.course.program),
            reviewed_at=timezone.now(),
        )
        professor_view = self.client.get(current_structure_url(self.section)).json()
        self.client.force_login(add_enrolled_student(self.section))

        student_view = self.client.get(current_structure_url(self.section)).json()

        self.assertEqual(professor_view['rejection_reason'], REJECTION_REASON)
        self.assertEqual(list(student_view), ['id', 'section', 'status', 'units', 'schedule', 'reviewed_at'])
        self.assertIsNotNone(student_view['reviewed_at'])

    def test_responde_404_a_un_alumno_de_otra_seccion(self):
        create_structure(self.section, ProposalStatus.APPROVED)
        # Inscrito en otra sección del mismo curso: solo ve la suya.
        self.client.force_login(add_enrolled_student(create_section(self.prueba, number=2)))

        response = self.client.get(current_structure_url(self.section))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La sección no existe.'})

    def test_responde_404_si_el_alumno_se_desinscribio(self):
        create_structure(self.section, ProposalStatus.APPROVED)
        student = add_enrolled_student(self.section)
        # Desinscribir desactiva la inscripción en vez de borrarla (E2-17).
        Enrollment.objects.filter(student=student).update(is_active=False)
        self.client.force_login(student)

        self.assertEqual(self.client.get(current_structure_url(self.section)).status_code, 404)

    def test_responde_404_a_un_alumno_de_otra_universidad(self):
        create_structure(self.section, ProposalStatus.APPROVED)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        student = add_user(otra, 'alumno', Role.STUDENT)
        # La base de datos lo permite; lo impide Enrollment.clean(), que aquí se salta a propósito.
        Enrollment.objects.create(section=self.section, student=student)
        self.client.force_login(student)

        self.assertEqual(self.client.get(current_structure_url(self.section)).status_code, 404)


class StructureReviewApiTestCase(SyllabusApiTestCase):
    """Base de las pruebas de revisión: el Admin de Carrera de la carrera del curso tiene la sesión iniciada."""

    LIST_URL = '/api/syllabus/structures/'

    def setUp(self):
        super().setUp()
        self.program = self.section.course.program
        self.program_admin = add_program_admin(self.program)
        self.client.force_login(self.program_admin)

    def other_program_section(self):
        # Una sección de un curso de otra carrera, en la misma facultad y universidad.
        program = Program.objects.create(faculty=self.program.faculty, name='Ingeniería Civil Industrial')
        course = Course.objects.create(program=program, code='ICN1001', name='Introducción a la Economía')
        return Section.objects.create(
            course=course, academic_period=self.section.academic_period, number=1, capacity=45
        )

    def set_active(self, instance, is_active):
        # Para desactivar la carrera, la facultad o la universidad del curso, y volver a activarla.
        instance.is_active = is_active
        instance.save(update_fields=['is_active'])

    def login_superadmin(self):
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)


class StructureListApiTests(StructureReviewApiTestCase):
    """GET structures/: las propuestas de la carrera del Admin de Carrera, sin los borradores."""

    def test_lista_las_propuestas_en_revision_con_el_formato_del_contrato(self):
        structure = create_structure(
            self.section,
            ProposalStatus.IN_REVIEW,
            submitted_by=self.professor,
            submitted_at=datetime(2026, 10, 16, 14, 20, tzinfo=UTC),
        )

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [{
            'id': structure.pk,
            'section': {
                'id': self.section.pk,
                'number': 1,
                'is_active': True,
                'course': {
                    'id': self.section.course_id,
                    'code': 'ICC4204',
                    'name': 'Introducción a la Ingeniería de Software',
                },
                'period': {
                    'id': self.section.academic_period_id,
                    'code': '2026-20',
                    'start_date': '2026-08-03',
                    'end_date': '2026-12-11',
                },
            },
            'status': 'in_review',
            # Las fechas con hora salen en la zona horaria de Chile.
            'submitted_at': '2026-10-16T11:20:00-03:00',
            'submitted_by': 'profesor@prueba.cl',
        }])

    def test_ordena_de_la_mas_antigua_a_la_mas_nueva(self):
        newest = create_structure(self.section, ProposalStatus.IN_REVIEW, submitted_at=datetime(2026, 10, 17, tzinfo=UTC))
        second_section = create_section(self.prueba, number=2)
        oldest = create_structure(second_section, ProposalStatus.IN_REVIEW, submitted_at=datetime(2026, 10, 15, tzinfo=UTC))

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertEqual([item['id'] for item in response.json()], [oldest.pk, newest.pk])

    def test_sin_filtro_muestra_todas_menos_los_borradores(self):
        create_structure(self.section)
        in_review = create_structure(create_section(self.prueba, number=2), ProposalStatus.IN_REVIEW)
        approved = create_structure(create_section(self.prueba, number=3), ProposalStatus.APPROVED)

        response = self.client.get(self.LIST_URL)

        self.assertCountEqual([item['id'] for item in response.json()], [in_review.pk, approved.pk])

    def test_filtra_por_estado(self):
        create_structure(self.section, ProposalStatus.IN_REVIEW)
        approved = create_structure(self.section, ProposalStatus.APPROVED)

        response = self.client.get(self.LIST_URL, {'status': 'approved'})

        self.assertEqual([item['id'] for item in response.json()], [approved.pk])

    def test_rechaza_un_estado_que_no_se_puede_filtrar(self):
        for value in ['draft', 'cualquiera', '']:
            with self.subTest(status=value):
                response = self.client.get(self.LIST_URL, {'status': value})

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {
                    'status': ['Solo se puede filtrar por in_review, approved, rejected o superseded.'],
                })

    def test_no_muestra_las_propuestas_de_otra_carrera(self):
        create_structure(self.other_program_section(), ProposalStatus.IN_REVIEW)

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertEqual(response.json(), [])

    def test_un_admin_de_carrera_de_otra_universidad_no_ve_las_de_esta(self):
        create_structure(self.section, ProposalStatus.IN_REVIEW)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_program_admin(create_section(otra).course.program))

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_el_superadmin_ve_las_de_todas_las_carreras(self):
        mine = create_structure(self.section, ProposalStatus.IN_REVIEW)
        other = create_structure(self.other_program_section(), ProposalStatus.IN_REVIEW)
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertCountEqual([item['id'] for item in response.json()], [mine.pk, other.pk])

    def test_rechaza_al_profesor_y_al_alumno(self):
        for user in [self.professor, add_user(self.prueba, 'alumno', Role.STUDENT)]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.client.get(self.LIST_URL).status_code, 403)

    def test_la_cantidad_de_consultas_no_crece_con_las_propuestas(self):
        create_structure(self.section, ProposalStatus.IN_REVIEW, submitted_by=self.professor)
        with CaptureQueriesContext(connection) as with_one:
            self.client.get(self.LIST_URL)
        for number in [2, 3]:
            section = create_section(self.prueba, number=number)
            create_structure(section, ProposalStatus.IN_REVIEW, submitted_by=self.professor)

        with CaptureQueriesContext(connection) as with_three:
            response = self.client.get(self.LIST_URL)

        self.assertEqual(len(response.json()), 3)
        self.assertEqual(len(with_three), len(with_one))


class StructureReviewDetailApiTests(StructureReviewApiTestCase):
    """GET structures/<id>/ para el Admin de Carrera: el mismo detalle que el profesor, sin los borradores."""

    def test_ve_el_detalle_de_una_propuesta_de_su_carrera(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW, submitted_by=self.professor)
        unit = StructureUnit.objects.create(structure=structure, order=1, title='Requisitos')
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 8, 12), activity='Clase', unit=unit)

        response = self.client.get(structure_url(structure))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'in_review')
        self.assertEqual(data['submitted_by'], 'profesor@prueba.cl')
        self.assertEqual(data['units'], [{'order': 1, 'title': 'Requisitos', 'description': ''}])
        self.assertEqual(data['schedule'], [{'date': '2026-08-12', 'activity': 'Clase', 'unit': 1}])

    def test_ve_las_propuestas_en_revision_aprobadas_rechazadas_y_reemplazadas(self):
        for proposal_status in [
            ProposalStatus.IN_REVIEW, ProposalStatus.APPROVED, ProposalStatus.REJECTED, ProposalStatus.SUPERSEDED,
        ]:
            with self.subTest(status=proposal_status):
                structure = create_structure(self.section, proposal_status)

                self.assertEqual(self.client.get(structure_url(structure)).status_code, 200)

                structure.delete()

    def test_no_ve_los_borradores(self):
        structure = create_structure(self.section)

        response = self.client.get(structure_url(structure))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La propuesta no existe.'})

    def test_responde_404_si_la_propuesta_es_de_otra_carrera(self):
        structure = create_structure(self.other_program_section(), ProposalStatus.IN_REVIEW)

        self.assertEqual(self.client.get(structure_url(structure)).status_code, 404)

    def test_no_puede_guardar_la_propuesta(self):
        structure = create_structure(self.section, ProposalStatus.REJECTED)

        response = self.client.put(
            structure_url(structure), {'units': [{'title': 'Requisitos'}], 'schedule': []}, format='json'
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(structure.units.exists())

    def test_un_profesor_no_ve_las_propuestas_en_revision_de_otras_secciones(self):
        # Ver lo de la carrera es del Admin de Carrera: el profesor sigue viendo solo lo de sus secciones.
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        other_section = create_section(self.prueba, number=2, professor=other_professor)
        structure = create_structure(other_section, ProposalStatus.IN_REVIEW)
        self.client.force_login(self.professor)

        self.assertEqual(self.client.get(structure_url(structure)).status_code, 404)


class ApproveStructureApiTests(StructureReviewApiTestCase):
    """POST structures/<id>/approve/: la propuesta en revisión pasa a ser la versión vigente de su sección."""

    def test_aprueba_una_propuesta_en_revision(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        response = self.client.post(structure_url(structure, 'approve/'))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'approved')
        self.assertEqual(data['reviewed_by'], 'admin.carrera@prueba.cl')
        self.assertIsNotNone(data['reviewed_at'])
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.APPROVED)

    def test_la_version_vigente_anterior_pasa_a_reemplazada(self):
        previous = create_structure(self.section, ProposalStatus.APPROVED)
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        self.client.post(structure_url(structure, 'approve/'))
        previous.refresh_from_db()

        self.assertEqual(previous.status, ProposalStatus.SUPERSEDED)

    def test_el_profesor_ve_la_version_aprobada_como_vigente(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)
        self.client.post(structure_url(structure, 'approve/'))
        self.client.force_login(self.professor)

        response = self.client.get(current_structure_url(self.section))

        self.assertEqual(response.json()['id'], structure.pk)

    def test_responde_409_si_ya_no_esta_en_revision(self):
        structure = create_structure(self.section, ProposalStatus.REJECTED)

        response = self.client.post(structure_url(structure, 'approve/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede aprobar o rechazar una propuesta en revisión.'})

    def test_responde_404_a_un_borrador_y_a_una_propuesta_de_otra_carrera(self):
        draft = create_structure(self.section)
        other = create_structure(self.other_program_section(), ProposalStatus.IN_REVIEW)

        for structure in [draft, other]:
            with self.subTest(structure=structure.pk):
                self.assertEqual(self.client.post(structure_url(structure, 'approve/')).status_code, 404)

        other.refresh_from_db()
        self.assertEqual(other.status, ProposalStatus.IN_REVIEW)

    def test_el_superadmin_tambien_puede_aprobar(self):
        structure = create_structure(self.other_program_section(), ProposalStatus.IN_REVIEW)
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        self.assertEqual(self.client.post(structure_url(structure, 'approve/')).status_code, 200)

    def test_rechaza_al_profesor(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)
        self.client.force_login(self.professor)

        response = self.client.post(structure_url(structure, 'approve/'))

        self.assertEqual(response.status_code, 403)
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.IN_REVIEW)

    def test_responde_409_si_la_seccion_la_carrera_o_la_facultad_estan_desactivadas(self):
        for target, message in [
            (self.section, 'La sección está desactivada.'),
            (self.program, 'La carrera está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
        ]:
            with self.subTest(message=message):
                structure = create_structure(self.section, ProposalStatus.IN_REVIEW)
                self.set_active(target, False)

                response = self.client.post(structure_url(structure, 'approve/'))

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': message})
                structure.refresh_from_db()
                self.assertEqual(structure.status, ProposalStatus.IN_REVIEW)
                self.set_active(target, True)
                structure.delete()

    def test_el_superadmin_no_aprueba_en_una_universidad_desactivada(self):
        # El resto de las cuentas de una universidad desactivada ni siquiera inicia sesión.
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)
        self.login_superadmin()
        self.set_active(self.prueba, False)

        response = self.client.post(structure_url(structure, 'approve/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})


class RejectStructureApiTests(StructureReviewApiTestCase):
    """POST structures/<id>/reject/: la propuesta en revisión vuelve al profesor con un motivo."""

    def post_reject(self, structure, body):
        return self.client.post(structure_url(structure, 'reject/'), body, format='json')

    def test_rechaza_una_propuesta_en_revision_con_su_motivo(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        response = self.post_reject(structure, {'reason': REJECTION_REASON})

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'rejected')
        self.assertEqual(data['rejection_reason'], REJECTION_REASON)
        self.assertEqual(data['reviewed_by'], 'admin.carrera@prueba.cl')
        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.REJECTED)

    def test_exige_el_motivo(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)

        for body in [{}, {'reason': ''}, {'reason': '   '}, {'reason': None}, {'reason': 5}]:
            with self.subTest(body=body):
                response = self.post_reject(structure, body)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'reason': ['El motivo de rechazo es obligatorio.']})

        structure.refresh_from_db()
        self.assertEqual(structure.status, ProposalStatus.IN_REVIEW)

    def test_responde_409_si_ya_no_esta_en_revision_aunque_falte_el_motivo(self):
        structure = create_structure(self.section, ProposalStatus.APPROVED)

        response = self.post_reject(structure, {})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede aprobar o rechazar una propuesta en revisión.'})

    def test_el_profesor_ve_el_rechazo_y_su_motivo(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)
        self.post_reject(structure, {'reason': REJECTION_REASON})
        self.client.force_login(self.professor)

        data = self.client.get(structure_url(structure)).json()

        self.assertEqual(data['status'], 'rejected')
        self.assertEqual(data['rejection_reason'], REJECTION_REASON)

    def test_responde_404_si_es_de_otra_carrera(self):
        structure = create_structure(self.other_program_section(), ProposalStatus.IN_REVIEW)

        self.assertEqual(self.post_reject(structure, {'reason': REJECTION_REASON}).status_code, 404)

    def test_rechaza_al_profesor(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)
        self.client.force_login(self.professor)

        self.assertEqual(self.post_reject(structure, {'reason': REJECTION_REASON}).status_code, 403)

    def test_responde_409_si_la_seccion_la_carrera_o_la_facultad_estan_desactivadas_aunque_falte_el_motivo(self):
        for target, message in [
            (self.section, 'La sección está desactivada.'),
            (self.program, 'La carrera está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
        ]:
            with self.subTest(message=message):
                structure = create_structure(self.section, ProposalStatus.IN_REVIEW)
                self.set_active(target, False)

                response = self.post_reject(structure, {})

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': message})
                structure.refresh_from_db()
                self.assertEqual(structure.status, ProposalStatus.IN_REVIEW)
                self.set_active(target, True)
                structure.delete()

    def test_el_superadmin_no_rechaza_en_una_universidad_desactivada(self):
        structure = create_structure(self.section, ProposalStatus.IN_REVIEW)
        self.login_superadmin()
        self.set_active(self.prueba, False)

        response = self.post_reject(structure, {'reason': REJECTION_REASON})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})


class ReplaceContentServiceTests(SyllabusTestCase):
    """Guardar reemplaza todo el contenido de una propuesta en borrador o rechazada."""

    UNITS = [
        {'title': 'Requisitos', 'description': 'Levantamiento y especificación.'},
        {'title': 'Diseño', 'description': ''},
    ]
    SCHEDULE = [
        {'date': date(2026, 8, 19), 'activity': 'Historias de usuario', 'unit': 1},
        {'date': date(2026, 8, 12), 'activity': 'Introducción al curso', 'unit': None},
    ]

    def test_reemplaza_las_unidades_y_el_cronograma(self):
        structure = create_structure(self.section)
        old_unit = StructureUnit.objects.create(structure=structure, order=1, title='Unidad anterior')
        ScheduleEntry.objects.create(structure=structure, date=date(2026, 9, 1), activity='Clase anterior', unit=old_unit)

        replace_content(structure, self.UNITS, self.SCHEDULE)

        self.assertEqual(
            list(structure.units.values_list('order', 'title', 'description')),
            [(1, 'Requisitos', 'Levantamiento y especificación.'), (2, 'Diseño', '')],
        )
        self.assertEqual(
            list(structure.schedule.values_list('date', 'activity', 'unit__order')),
            [(date(2026, 8, 12), 'Introducción al curso', None), (date(2026, 8, 19), 'Historias de usuario', 1)],
        )

    def test_acepta_una_propuesta_sin_contenido(self):
        structure = create_structure(self.section)
        StructureUnit.objects.create(structure=structure, order=1, title='Requisitos')

        replace_content(structure, [], [])

        self.assertFalse(structure.units.exists())
        self.assertFalse(structure.schedule.exists())

    def test_una_propuesta_rechazada_sigue_rechazada_y_conserva_el_motivo(self):
        structure = create_structure(self.section, ProposalStatus.REJECTED)

        saved = replace_content(structure, self.UNITS, self.SCHEDULE)

        self.assertEqual(saved.status, ProposalStatus.REJECTED)
        self.assertEqual(saved.rejection_reason, REJECTION_REASON)

    def test_actualiza_la_fecha_de_modificacion(self):
        structure = create_structure(self.section)
        long_ago = datetime(2026, 1, 1, tzinfo=UTC)
        SectionStructure.objects.filter(pk=structure.pk).update(updated_at=long_ago)

        saved = replace_content(structure, self.UNITS, self.SCHEDULE)

        self.assertGreater(saved.updated_at, long_ago)

    def test_no_edita_una_propuesta_en_revision_aprobada_ni_reemplazada(self):
        for status in [ProposalStatus.IN_REVIEW, ProposalStatus.APPROVED, ProposalStatus.SUPERSEDED]:
            with self.subTest(status=status):
                structure = create_structure(self.section, status)
                StructureUnit.objects.create(structure=structure, order=1, title='Requisitos')

                with self.assertRaisesMessage(ProposalConflict, 'Solo se puede editar una propuesta en borrador o rechazada.'):
                    replace_content(structure, self.UNITS, self.SCHEDULE)

                self.assertEqual(list(structure.units.values_list('title', flat=True)), ['Requisitos'])
                structure.delete()

    def test_no_edita_en_una_seccion_desactivada(self):
        structure = create_structure(self.section)
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        with self.assertRaisesMessage(ProposalConflict, 'La sección está desactivada.'):
            replace_content(structure, self.UNITS, self.SCHEDULE)


class SaveStructureApiTests(SyllabusApiTestCase):
    """PUT structures/<id>/: guarda todo el contenido de la propuesta."""

    def setUp(self):
        super().setUp()
        self.structure = create_structure(self.section)

    def payload(self, units=None, schedule=None):
        # Contenido válido; cada test cambia solo lo que quiere probar.
        if units is None:
            units = [
                {'title': 'Requisitos', 'description': 'Levantamiento y especificación.'},
                {'title': 'Diseño', 'description': ''},
            ]
        if schedule is None:
            schedule = [
                {'date': '2026-08-19', 'activity': 'Historias de usuario', 'unit': 1},
                {'date': '2026-08-12', 'activity': 'Introducción al curso', 'unit': None},
            ]
        return {'units': units, 'schedule': schedule}

    def put(self, body, structure=None):
        return self.client.put(structure_url(structure or self.structure), body, format='json')

    def test_guarda_el_contenido_y_devuelve_la_propuesta(self):
        response = self.put(self.payload())

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'draft')
        self.assertEqual(data['units'], [
            {'order': 1, 'title': 'Requisitos', 'description': 'Levantamiento y especificación.'},
            {'order': 2, 'title': 'Diseño', 'description': ''},
        ])
        self.assertEqual(data['schedule'], [
            {'date': '2026-08-12', 'activity': 'Introducción al curso', 'unit': None},
            {'date': '2026-08-19', 'activity': 'Historias de usuario', 'unit': 1},
        ])
        self.assertEqual(self.structure.units.count(), 2)

    def test_la_descripcion_y_la_unidad_son_opcionales(self):
        response = self.put(self.payload(
            units=[{'title': 'Requisitos'}],
            schedule=[{'date': '2026-08-12', 'activity': 'Clase'}],
        ))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['units'], [{'order': 1, 'title': 'Requisitos', 'description': ''}])
        self.assertEqual(response.json()['schedule'], [{'date': '2026-08-12', 'activity': 'Clase', 'unit': None}])

    def test_informa_el_error_de_cada_unidad_en_su_posicion(self):
        response = self.put(self.payload(units=[{'title': 'Requisitos'}, {'title': '   '}]))

        self.assertEqual(response.status_code, 400)
        # Solo aparece la posición de la unidad con error.
        errors = response.json()['units']
        self.assertEqual(list(errors), ['1'])
        self.assertIn('title', errors['1'])
        self.assertFalse(self.structure.units.exists())

    def test_informa_una_fecha_fuera_del_periodo_en_su_fila(self):
        response = self.put(self.payload(schedule=[
            {'date': '2026-08-12', 'activity': 'Clase', 'unit': None},
            {'date': '2026-12-12', 'activity': 'Examen', 'unit': None},
        ]))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'schedule': {
            '1': {'date': ['La fecha debe estar dentro del período: del 2026-08-03 al 2026-12-11.']},
        }})

    def test_informa_una_unidad_que_no_esta_en_la_lista(self):
        response = self.put(self.payload(
            units=[{'title': 'Requisitos'}],
            schedule=[{'date': '2026-08-12', 'activity': 'Clase', 'unit': 2}],
        ))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'schedule': {'0': {'unit': ['No existe la unidad 2.']}}})

    def test_informa_la_unidad_inexistente_junto_con_los_errores_de_otros_campos(self):
        response = self.put(self.payload(
            units=[{'title': ''}],
            schedule=[{'date': '2026-08-12', 'activity': 'Clase', 'unit': 2}],
        ))

        self.assertEqual(response.status_code, 400)
        self.assertIn('title', response.json()['units']['0'])
        self.assertEqual(response.json()['schedule'], {'0': {'unit': ['No existe la unidad 2.']}})

    def test_una_fila_informa_su_fecha_y_su_unidad_a_la_vez(self):
        response = self.put(self.payload(
            units=[{'title': 'Requisitos'}],
            schedule=[{'date': '2026-12-12', 'activity': 'Examen', 'unit': 3}],
        ))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'schedule': {'0': {
            'date': ['La fecha debe estar dentro del período: del 2026-08-03 al 2026-12-11.'],
            'unit': ['No existe la unidad 3.'],
        }}})

    def test_exige_las_unidades_y_el_cronograma(self):
        response = self.put({})

        self.assertEqual(response.status_code, 400)
        self.assertCountEqual(response.json(), ['units', 'schedule'])

    def test_responde_409_si_la_propuesta_esta_en_revision(self):
        self.structure.status = ProposalStatus.IN_REVIEW
        self.structure.save(update_fields=['status'])

        response = self.put(self.payload())

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede editar una propuesta en borrador o rechazada.'})

    def test_responde_409_si_la_seccion_esta_desactivada(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        response = self.put(self.payload())

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La sección está desactivada.'})

    def test_responde_409_si_esta_en_revision_aunque_los_datos_tengan_errores(self):
        self.structure.status = ProposalStatus.IN_REVIEW
        self.structure.save(update_fields=['status'])

        response = self.put({'units': [{'title': ''}], 'schedule': [{'date': '2030-01-01'}]})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede editar una propuesta en borrador o rechazada.'})

    def test_responde_409_si_la_seccion_esta_desactivada_aunque_los_datos_tengan_errores(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        response = self.put({})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La sección está desactivada.'})

    def test_responde_404_si_la_propuesta_es_de_otro_profesor(self):
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        other = create_structure(create_section(self.prueba, number=2, professor=other_professor))

        response = self.put(self.payload(), structure=other)

        self.assertEqual(response.status_code, 404)
        self.assertFalse(other.units.exists())

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        self.assertEqual(self.put(self.payload()).status_code, 403)

    def test_la_cantidad_de_consultas_no_crece_con_el_contenido(self):
        one_unit = [{'title': 'Unidad 1'}]
        one_row = [{'date': '2026-08-11', 'activity': 'Clase 1', 'unit': 1}]
        self.put(self.payload(units=one_unit, schedule=one_row))
        with CaptureQueriesContext(connection) as with_one_row:
            self.put(self.payload(units=one_unit, schedule=one_row))
        five_units = [{'title': f'Unidad {number}'} for number in range(1, 6)]
        five_rows = [{'date': f'2026-08-1{number}', 'activity': f'Clase {number}', 'unit': number} for number in range(1, 6)]

        with CaptureQueriesContext(connection) as with_five_rows:
            response = self.put(self.payload(units=five_units, schedule=five_rows))

        self.assertEqual(len(response.json()['schedule']), 5)
        self.assertEqual(len(with_five_rows), len(with_one_row))


class OpenSyllabusServiceTests(SyllabusTestCase):
    """Abrir un syllabus crea un borrador; si hay una versión vigente, parte de una copia de su PDF."""

    def test_sin_version_vigente_crea_un_borrador_sin_pdf(self):
        syllabus = open_syllabus(self.course)

        self.assertEqual(syllabus.course, self.course)
        self.assertEqual(syllabus.status, ProposalStatus.DRAFT)
        self.assertIsNone(syllabus.pdf_size)

    def test_con_version_vigente_copia_su_pdf_pero_no_el_motivo_del_cambio(self):
        create_syllabus(self.course, ProposalStatus.APPROVED, change_reason='Se actualizó la bibliografía.', **WITH_PDF)

        syllabus = CourseSyllabus.objects.get(pk=open_syllabus(self.course).pk)

        self.assertEqual(bytes(syllabus.pdf), PDF_CONTENT)
        self.assertEqual(syllabus.pdf_name, 'syllabus-icc4204.pdf')
        self.assertEqual(syllabus.pdf_size, len(PDF_CONTENT))
        self.assertEqual(syllabus.change_reason, '')

    def test_la_version_vigente_sigue_vigente(self):
        current = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)

        open_syllabus(self.course)
        current.refresh_from_db()

        self.assertEqual(current.status, ProposalStatus.APPROVED)

    def test_no_abre_otra_si_el_curso_ya_tiene_una_propuesta_abierta(self):
        for status in [ProposalStatus.DRAFT, ProposalStatus.IN_REVIEW, ProposalStatus.REJECTED]:
            with self.subTest(status=status):
                existing = create_syllabus(self.course, status)

                with self.assertRaisesMessage(ProposalConflict, 'El curso ya tiene una propuesta abierta.'):
                    open_syllabus(self.course)

                existing.delete()

    def test_no_abre_en_un_curso_desactivado(self):
        self.course.is_active = False
        self.course.save(update_fields=['is_active'])

        with self.assertRaisesMessage(ProposalConflict, 'El curso está desactivado.'):
            open_syllabus(self.course)

        self.assertFalse(CourseSyllabus.objects.exists())

    def test_si_otra_solicitud_abre_al_mismo_tiempo_responde_el_mismo_conflicto(self):
        # Simula la carrera: el chequeo previo no alcanza a ver la otra propuesta, pero la base de datos sí.
        create_syllabus(self.course)

        with mock.patch('syllabus.services._has_open_proposal', return_value=False):
            with self.assertRaisesMessage(ProposalConflict, 'El curso ya tiene una propuesta abierta.'):
                open_syllabus(self.course)

        self.assertEqual(CourseSyllabus.objects.count(), 1)


class SaveSyllabusServiceTests(SyllabusTestCase):
    """Guardar cambia el motivo del cambio y, si viene un PDF nuevo, reemplaza el anterior."""

    REASON = 'Se agregan las pruebas automatizadas.'

    def test_guarda_el_pdf_y_el_motivo_del_cambio(self):
        syllabus = create_syllabus(self.course)

        save_syllabus(syllabus, self.REASON, pdf_upload())
        syllabus = CourseSyllabus.objects.get(pk=syllabus.pk)

        self.assertEqual(bytes(syllabus.pdf), PDF_CONTENT)
        self.assertEqual(syllabus.pdf_name, 'syllabus-icc4204.pdf')
        self.assertEqual(syllabus.pdf_size, len(PDF_CONTENT))
        self.assertEqual(syllabus.change_reason, self.REASON)

    def test_un_pdf_nuevo_reemplaza_al_anterior(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        new_content = PDF_CONTENT + b'% version 2\n'

        save_syllabus(syllabus, '', pdf_upload('syllabus-v2.pdf', new_content))
        syllabus = CourseSyllabus.objects.get(pk=syllabus.pk)

        self.assertEqual(bytes(syllabus.pdf), new_content)
        self.assertEqual(syllabus.pdf_name, 'syllabus-v2.pdf')
        self.assertEqual(syllabus.pdf_size, len(new_content))

    def test_sin_pdf_nuevo_el_anterior_queda_igual(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)

        save_syllabus(syllabus, self.REASON)
        syllabus = CourseSyllabus.objects.get(pk=syllabus.pk)

        self.assertEqual(bytes(syllabus.pdf), PDF_CONTENT)
        self.assertEqual(syllabus.change_reason, self.REASON)

    def test_una_propuesta_rechazada_sigue_rechazada_y_conserva_el_motivo(self):
        syllabus = create_syllabus(self.course, ProposalStatus.REJECTED)

        saved = save_syllabus(syllabus, self.REASON, pdf_upload())

        self.assertEqual(saved.status, ProposalStatus.REJECTED)
        self.assertEqual(saved.rejection_reason, REJECTION_REASON)

    def test_actualiza_la_fecha_de_modificacion(self):
        syllabus = create_syllabus(self.course)
        long_ago = datetime(2026, 1, 1, tzinfo=UTC)
        CourseSyllabus.objects.filter(pk=syllabus.pk).update(updated_at=long_ago)

        saved = save_syllabus(syllabus, self.REASON)

        self.assertGreater(saved.updated_at, long_ago)

    def test_no_edita_una_propuesta_en_revision_aprobada_ni_reemplazada(self):
        for status in [ProposalStatus.IN_REVIEW, ProposalStatus.APPROVED, ProposalStatus.SUPERSEDED]:
            with self.subTest(status=status):
                syllabus = create_syllabus(self.course, status, change_reason='Motivo enviado.')

                with self.assertRaisesMessage(ProposalConflict, 'Solo se puede editar una propuesta en borrador o rechazada.'):
                    save_syllabus(syllabus, self.REASON, pdf_upload())

                syllabus.refresh_from_db()
                self.assertEqual(syllabus.change_reason, 'Motivo enviado.')
                self.assertIsNone(syllabus.pdf_size)
                syllabus.delete()

    def test_no_edita_en_un_curso_desactivado(self):
        syllabus = create_syllabus(self.course)
        self.course.is_active = False
        self.course.save(update_fields=['is_active'])

        with self.assertRaisesMessage(ProposalConflict, 'El curso está desactivado.'):
            save_syllabus(syllabus, self.REASON, pdf_upload())


class SubmitSyllabusServiceTests(SyllabusTestCase):
    """
    Se envía a revisión un syllabus en borrador o rechazado, con su PDF. Un cambio sobre
    la versión vigente también necesita su motivo (E3-12).
    """

    def test_envia_un_borrador_con_su_pdf(self):
        # Sin una versión vigente, no hace falta el motivo del cambio.
        syllabus = create_syllabus(self.course, **WITH_PDF)

        submitted = submit(syllabus, self.professor)

        self.assertEqual(submitted.status, ProposalStatus.IN_REVIEW)
        self.assertEqual(submitted.submitted_by, self.professor)
        self.assertIsNotNone(submitted.submitted_at)
        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.IN_REVIEW)

    def test_no_envia_un_borrador_sin_pdf(self):
        syllabus = create_syllabus(self.course)

        with self.assertRaisesMessage(ProposalConflict, 'Para enviarla, falta adjuntar el PDF o redactar el syllabus.'):
            submit(syllabus, self.professor)

        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.DRAFT)

    def test_un_cambio_sobre_la_version_vigente_necesita_su_motivo(self):
        create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        change = create_syllabus(self.course, **WITH_PDF)

        with self.assertRaisesMessage(ProposalConflict, 'falta indicar el motivo del cambio'):
            submit(change, self.professor)

    def test_envia_un_cambio_con_su_motivo(self):
        create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        change = create_syllabus(self.course, change_reason='Se agregan las pruebas automatizadas.', **WITH_PDF)

        submitted = submit(change, self.professor)

        self.assertEqual(submitted.status, ProposalStatus.IN_REVIEW)

    def test_reenvia_una_propuesta_rechazada_y_conserva_el_motivo(self):
        syllabus = create_syllabus(self.course, ProposalStatus.REJECTED, **WITH_PDF)

        submitted = submit(syllabus, self.professor)

        self.assertEqual(submitted.status, ProposalStatus.IN_REVIEW)
        self.assertEqual(submitted.rejection_reason, REJECTION_REASON)

    def test_no_envia_una_propuesta_en_revision_aprobada_ni_reemplazada(self):
        for status in [ProposalStatus.IN_REVIEW, ProposalStatus.APPROVED, ProposalStatus.SUPERSEDED]:
            with self.subTest(status=status):
                syllabus = create_syllabus(self.course, status, **WITH_PDF)

                with self.assertRaisesMessage(ProposalConflict, 'Solo se puede enviar una propuesta en borrador o rechazada.'):
                    submit(syllabus, self.professor)

                syllabus.delete()

    def test_no_envia_en_un_curso_desactivado(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        self.course.is_active = False
        self.course.save(update_fields=['is_active'])

        with self.assertRaisesMessage(ProposalConflict, 'El curso está desactivado.'):
            submit(syllabus, self.professor)


class ReviewSyllabusServiceTests(SyllabusTestCase):
    """Aprobar y rechazar funcionan igual con un syllabus, sin tocar las estructuras de sus secciones."""

    def setUp(self):
        super().setUp()
        self.reviewer = User.objects.create_user('revisor@prueba.cl', university=self.prueba)

    def test_al_aprobar_queda_vigente_y_la_anterior_pasa_a_reemplazada(self):
        previous = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        approved = approve(syllabus, self.reviewer)
        previous.refresh_from_db()

        self.assertEqual(approved.status, ProposalStatus.APPROVED)
        self.assertEqual(approved.reviewed_by, self.reviewer)
        self.assertEqual(previous.status, ProposalStatus.SUPERSEDED)

    def test_aprobar_un_syllabus_no_reemplaza_la_estructura_vigente_de_una_seccion(self):
        structure = create_structure(self.section, ProposalStatus.APPROVED)
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        approve(syllabus, self.reviewer)
        structure.refresh_from_db()

        self.assertEqual(structure.status, ProposalStatus.APPROVED)

    def test_al_rechazar_guarda_el_motivo_y_la_vigente_no_cambia(self):
        current = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        rejected = reject(syllabus, self.reviewer, REJECTION_REASON)
        current.refresh_from_db()

        self.assertEqual(rejected.status, ProposalStatus.REJECTED)
        self.assertEqual(rejected.rejection_reason, REJECTION_REASON)
        self.assertEqual(current.status, ProposalStatus.APPROVED)


class SyllabusCycleTests(SyllabusTestCase):
    """El ciclo completo de un syllabus, desde el primer borrador hasta un cambio aprobado."""

    def setUp(self):
        super().setUp()
        self.reviewer = User.objects.create_user('revisor@prueba.cl', university=self.prueba)

    def test_de_un_borrador_a_un_cambio_aprobado(self):
        first = open_syllabus(self.course)
        save_syllabus(first, '', pdf_upload('syllabus-v1.pdf'))
        submit(first, self.professor)
        reject(first, self.reviewer, 'Falta detallar la evaluación.')

        # El profesor corrige la misma propuesta con un PDF nuevo y la vuelve a enviar.
        save_syllabus(first, '', pdf_upload('syllabus-v2.pdf'))
        submit(first, self.professor)
        approve(first, self.reviewer)

        # Un cambio sobre lo aprobado parte de una copia de la versión vigente y lleva su motivo (E3-12).
        change = open_syllabus(self.course)
        self.assertEqual(change.pdf_name, 'syllabus-v2.pdf')
        save_syllabus(change, 'Se agrega un libro a la bibliografía.', pdf_upload('syllabus-v3.pdf'))
        submit(change, self.professor)
        approve(change, self.reviewer)

        first.refresh_from_db()
        change.refresh_from_db()
        self.assertEqual(first.status, ProposalStatus.SUPERSEDED)
        self.assertEqual(change.status, ProposalStatus.APPROVED)
        self.assertEqual(change.pdf_name, 'syllabus-v3.pdf')


class MyCoursesApiTests(SyllabusApiTestCase):
    """GET my-courses/: los cursos donde el profesor tiene secciones, con el estado de su syllabus."""

    def teach(self, code):
        # Otro curso de la universidad, con una sección del profesor.
        course = create_course_like(self.course, code)
        Section.objects.create(
            course=course, academic_period=self.section.academic_period, number=1, capacity=45, professor=self.professor
        )
        return course

    def test_muestra_los_cursos_del_profesor_con_el_estado_de_su_syllabus(self):
        response = self.client.get(MY_COURSES_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [{
            'id': self.course.pk,
            'code': 'ICC4204',
            'name': 'Introducción a la Ingeniería de Software',
            'is_active': True,
            'current_syllabus': None,
            'open_syllabus': None,
        }])

    def test_un_curso_aparece_una_vez_aunque_tenga_varias_secciones_del_profesor(self):
        create_section(self.prueba, number=2, professor=self.professor)

        response = self.client.get(MY_COURSES_URL)

        self.assertEqual([course['id'] for course in response.json()], [self.course.pk])

    def test_incluye_la_version_vigente_y_la_propuesta_abierta(self):
        current = create_syllabus(self.course, ProposalStatus.APPROVED, reviewed_at=timezone.now())
        proposal = create_syllabus(self.course, ProposalStatus.REJECTED)

        course = self.client.get(MY_COURSES_URL).json()[0]

        self.assertEqual(course['current_syllabus']['id'], current.pk)
        self.assertIsNotNone(course['current_syllabus']['reviewed_at'])
        self.assertEqual(course['open_syllabus'], {'id': proposal.pk, 'status': 'rejected'})

    def test_no_muestra_las_versiones_reemplazadas(self):
        create_syllabus(self.course, ProposalStatus.SUPERSEDED)

        course = self.client.get(MY_COURSES_URL).json()[0]

        self.assertIsNone(course['current_syllabus'])
        self.assertIsNone(course['open_syllabus'])

    def test_incluye_los_cursos_de_sus_secciones_desactivadas(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        response = self.client.get(MY_COURSES_URL)

        self.assertEqual([course['id'] for course in response.json()], [self.course.pk])

    def test_no_muestra_los_cursos_donde_no_tiene_secciones(self):
        create_course_like(self.course, 'ICC5130')

        response = self.client.get(MY_COURSES_URL)

        self.assertEqual([course['id'] for course in response.json()], [self.course.pk])

    def test_un_profesor_de_otra_universidad_no_ve_los_cursos_de_esta(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        response = self.client.get(MY_COURSES_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_rechaza_a_un_usuario_sin_el_rol_profesor_ni_alumno(self):
        self.client.force_login(add_program_admin(self.course.program))

        self.assertEqual(self.client.get(MY_COURSES_URL).status_code, 403)

    def test_muestra_al_alumno_los_cursos_de_sus_secciones_con_la_version_vigente(self):
        current = create_syllabus(self.course, ProposalStatus.APPROVED, reviewed_at=timezone.now())
        # El alumno no ve propuestas: la abierta del curso no aparece.
        create_syllabus(self.course, ProposalStatus.IN_REVIEW)
        self.client.force_login(add_enrolled_student(self.section))

        response = self.client.get(MY_COURSES_URL)

        self.assertEqual(response.status_code, 200)
        course = response.json()[0]
        self.assertEqual(course['id'], self.course.pk)
        self.assertEqual(course['current_syllabus']['id'], current.pk)
        self.assertIsNone(course['open_syllabus'])

    def test_al_alumno_solo_le_muestra_los_cursos_donde_esta_inscrito(self):
        # Inscrito en dos secciones de otro curso: ese curso aparece una vez, y el del profesor no.
        other_course = create_course_like(self.course, 'ICC5130')
        student = add_user(self.prueba, 'alumno', Role.STUDENT)
        for number in [1, 2]:
            section = Section.objects.create(
                course=other_course, academic_period=self.section.academic_period, number=number, capacity=45
            )
            Enrollment.objects.create(section=section, student=student)
        self.client.force_login(student)

        response = self.client.get(MY_COURSES_URL)

        self.assertEqual([course['id'] for course in response.json()], [other_course.pk])

    def test_al_alumno_desinscrito_no_le_muestra_el_curso(self):
        student = add_enrolled_student(self.section)
        Enrollment.objects.filter(student=student).update(is_active=False)
        self.client.force_login(student)

        self.assertEqual(self.client.get(MY_COURSES_URL).json(), [])

    def test_rechaza_sin_sesion(self):
        self.client.logout()

        self.assertEqual(self.client.get(MY_COURSES_URL).status_code, 403)

    def test_la_cantidad_de_consultas_no_crece_con_los_cursos(self):
        with CaptureQueriesContext(connection) as with_one_course:
            self.client.get(MY_COURSES_URL)
        for code in ['ICC5130', 'ICC5140']:
            course = self.teach(code)
            create_syllabus(course, ProposalStatus.APPROVED)
            create_syllabus(course, ProposalStatus.IN_REVIEW)

        with CaptureQueriesContext(connection) as with_three_courses:
            response = self.client.get(MY_COURSES_URL)

        self.assertEqual(len(response.json()), 3)
        self.assertEqual(len(with_three_courses), len(with_one_course))


class CreateSyllabusApiTests(SyllabusApiTestCase):
    """POST courses/<id>/syllabi/: abre una propuesta de syllabus en borrador."""

    def test_abre_un_borrador_con_el_formato_del_contrato(self):
        response = self.client.post(course_syllabi_url(self.course))

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertCountEqual(data, [
            'id', 'course', 'status', 'rejection_reason', 'file', 'content', 'change_reason',
            'updated_at', 'submitted_at', 'submitted_by', 'reviewed_at', 'reviewed_by',
        ])
        self.assertEqual(data['id'], CourseSyllabus.objects.get().pk)
        self.assertEqual(data['course'], {
            'id': self.course.pk,
            'code': 'ICC4204',
            'name': 'Introducción a la Ingeniería de Software',
            'is_active': True,
        })
        self.assertEqual(data['status'], 'draft')
        self.assertEqual(data['change_reason'], '')
        for field in ['file', 'rejection_reason', 'submitted_at', 'submitted_by', 'reviewed_at', 'reviewed_by']:
            self.assertIsNone(data[field], field)

    def test_parte_de_una_copia_de_la_version_vigente(self):
        create_syllabus(self.course, ProposalStatus.APPROVED, change_reason='Se actualizó la bibliografía.', **WITH_PDF)

        data = self.client.post(course_syllabi_url(self.course)).json()

        self.assertEqual(data['file'], {
            'name': 'syllabus-icc4204.pdf',
            'size': len(PDF_CONTENT),
            'url': f'/api/syllabus/syllabi/{data["id"]}/file/',
        })
        self.assertEqual(data['change_reason'], '')

    def test_otro_profesor_del_curso_tambien_puede_abrirla(self):
        # El syllabus es del curso y no de un profesor: lo abre cualquiera que lo dicte.
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        create_section(self.prueba, number=2, professor=other_professor)
        self.client.force_login(other_professor)

        response = self.client.post(course_syllabi_url(self.course))

        self.assertEqual(response.status_code, 201)

    def test_responde_403_si_su_seccion_del_curso_esta_desactivada(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        response = self.client.post(course_syllabi_url(self.course))

        self.assertEqual(response.status_code, 403)
        self.assertIn('Solo puede cambiar el syllabus quien dicta el curso', response.json()['detail'])
        self.assertFalse(CourseSyllabus.objects.exists())

    def test_responde_403_si_su_seccion_es_de_un_periodo_desactivado(self):
        period = self.section.academic_period
        period.is_active = False
        period.save(update_fields=['is_active'])

        self.assertEqual(self.client.post(course_syllabi_url(self.course)).status_code, 403)

    def test_basta_una_seccion_vigente_aunque_tenga_otras_antiguas(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])
        create_section(self.prueba, number=2, professor=self.professor)

        self.assertEqual(self.client.post(course_syllabi_url(self.course)).status_code, 201)

    def test_responde_409_si_ya_hay_una_propuesta_abierta(self):
        create_syllabus(self.course, ProposalStatus.IN_REVIEW)

        response = self.client.post(course_syllabi_url(self.course))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'El curso ya tiene una propuesta abierta.'})

    def test_responde_409_si_el_curso_esta_desactivado(self):
        self.course.is_active = False
        self.course.save(update_fields=['is_active'])

        response = self.client.post(course_syllabi_url(self.course))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'El curso está desactivado.'})

    def test_responde_404_a_un_profesor_sin_secciones_del_curso(self):
        self.client.force_login(add_user(self.prueba, 'otro.profesor', Role.PROFESSOR))

        response = self.client.post(course_syllabi_url(self.course))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El curso no existe.'})
        self.assertFalse(CourseSyllabus.objects.exists())

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        self.assertEqual(self.client.post(course_syllabi_url(self.course)).status_code, 404)

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        response = self.client.post(course_syllabi_url(self.course))

        self.assertEqual(response.status_code, 403)
        self.assertFalse(CourseSyllabus.objects.exists())


class SyllabusDetailApiTests(SyllabusApiTestCase):
    """GET syllabi/<id>/: el detalle de una propuesta de syllabus de un curso del profesor."""

    def test_muestra_la_propuesta_con_su_pdf_y_su_revision(self):
        reviewer = User.objects.create_user('revisor@prueba.cl', university=self.prueba)
        syllabus = create_syllabus(
            self.course,
            ProposalStatus.REJECTED,
            change_reason='Se agregan las pruebas automatizadas.',
            submitted_by=self.professor,
            submitted_at=datetime(2026, 10, 16, 14, 20, tzinfo=UTC),
            reviewed_by=reviewer,
            reviewed_at=datetime(2026, 10, 16, 18, 2, tzinfo=UTC),
            **WITH_PDF,
        )

        response = self.client.get(syllabus_url(syllabus))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['course']['id'], self.course.pk)
        self.assertEqual(data['status'], 'rejected')
        self.assertEqual(data['rejection_reason'], REJECTION_REASON)
        self.assertEqual(data['file'], {
            'name': 'syllabus-icc4204.pdf',
            'size': len(PDF_CONTENT),
            'url': f'/api/syllabus/syllabi/{syllabus.pk}/file/',
        })
        self.assertEqual(data['change_reason'], 'Se agregan las pruebas automatizadas.')
        # Las fechas con hora salen en la zona horaria de Chile.
        self.assertEqual(data['submitted_by'], 'profesor@prueba.cl')
        self.assertEqual(data['submitted_at'], '2026-10-16T11:20:00-03:00')
        self.assertEqual(data['reviewed_by'], 'revisor@prueba.cl')
        self.assertEqual(data['reviewed_at'], '2026-10-16T15:02:00-03:00')

    def test_no_lee_el_pdf_para_mostrar_la_propuesta(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)

        with CaptureQueriesContext(connection) as queries:
            self.client.get(syllabus_url(syllabus))

        self.assertFalse(any('."pdf"' in query['sql'] for query in queries))

    def test_el_profesor_ve_las_propuestas_en_cualquier_estado(self):
        for status in ProposalStatus.values:
            with self.subTest(status=status):
                syllabus = create_syllabus(self.course, status)

                self.assertEqual(self.client.get(syllabus_url(syllabus)).status_code, 200)

                syllabus.delete()

    def test_otro_profesor_del_curso_tambien_la_ve(self):
        syllabus = create_syllabus(self.course)
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        create_section(self.prueba, number=2, professor=other_professor)
        self.client.force_login(other_professor)

        self.assertEqual(self.client.get(syllabus_url(syllabus)).status_code, 200)

    def test_quien_ya_no_dicta_el_curso_igual_lo_consulta(self):
        # Dictar el curso ahora se exige para cambiar el syllabus, no para consultarlo.
        syllabus = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        for url in [syllabus_url(syllabus), syllabus_url(syllabus, 'file/'), current_syllabus_url(self.course)]:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)

    def test_responde_404_a_un_profesor_sin_secciones_del_curso(self):
        syllabus = create_syllabus(self.course)
        self.client.force_login(add_user(self.prueba, 'otro.profesor', Role.PROFESSOR))

        response = self.client.get(syllabus_url(syllabus))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La propuesta no existe.'})

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        syllabus = create_syllabus(self.course)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        self.assertEqual(self.client.get(syllabus_url(syllabus)).status_code, 404)

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        syllabus = create_syllabus(self.course)
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        self.assertEqual(self.client.get(syllabus_url(syllabus)).status_code, 403)


class CurrentSyllabusApiTests(SyllabusApiTestCase):
    """GET courses/<id>/current-syllabus/: la versión vigente del syllabus del curso."""

    def test_muestra_la_version_vigente(self):
        current = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        # Una propuesta abierta no reemplaza a la vigente hasta que se aprueba.
        create_syllabus(self.course)

        response = self.client.get(current_syllabus_url(self.course))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], current.pk)
        self.assertEqual(response.json()['status'], 'approved')

    def test_responde_404_si_el_curso_no_tiene_version_vigente(self):
        create_syllabus(self.course, ProposalStatus.IN_REVIEW)

        response = self.client.get(current_syllabus_url(self.course))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El curso todavía no tiene un syllabus aprobado.'})

    def test_responde_404_a_un_profesor_sin_secciones_del_curso(self):
        create_syllabus(self.course, ProposalStatus.APPROVED)
        self.client.force_login(add_user(self.prueba, 'otro.profesor', Role.PROFESSOR))

        response = self.client.get(current_syllabus_url(self.course))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El curso no existe.'})

    def test_rechaza_a_un_usuario_sin_el_rol_profesor_ni_alumno(self):
        create_syllabus(self.course, ProposalStatus.APPROVED)
        self.client.force_login(add_program_admin(self.course.program))

        self.assertEqual(self.client.get(current_syllabus_url(self.course)).status_code, 403)

    def test_el_alumno_inscrito_ve_el_syllabus_vigente(self):
        current = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        # Mientras un cambio está en revisión, el alumno sigue viendo la versión aprobada.
        create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)
        self.client.force_login(add_enrolled_student(self.section))

        response = self.client.get(current_syllabus_url(self.course))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], current.pk)
        self.assertEqual(response.json()['file']['url'], syllabus_url(current, 'file/'))

    def test_el_alumno_no_ve_las_propuestas(self):
        self.client.force_login(add_enrolled_student(self.section))

        for status in [ProposalStatus.DRAFT, ProposalStatus.IN_REVIEW, ProposalStatus.REJECTED]:
            with self.subTest(status=status):
                syllabus = create_syllabus(self.course, status)

                response = self.client.get(current_syllabus_url(self.course))

                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), {'detail': 'El curso todavía no tiene un syllabus aprobado.'})
                syllabus.delete()

    def test_el_alumno_no_ve_los_datos_internos_de_la_revision(self):
        # Un syllabus que se rechazó, se corrigió y se aprobó conserva el motivo del rechazo; ese motivo,
        # el del cambio y quién lo envió y lo aprobó son para los profesores y el Admin de Carrera.
        create_syllabus(
            self.course,
            ProposalStatus.APPROVED,
            rejection_reason=REJECTION_REASON,
            change_reason='Se actualizó la bibliografía.',
            submitted_by=self.professor,
            submitted_at=timezone.now(),
            reviewed_by=add_program_admin(self.course.program),
            reviewed_at=timezone.now(),
            **WITH_PDF,
        )
        professor_view = self.client.get(current_syllabus_url(self.course)).json()
        self.client.force_login(add_enrolled_student(self.section))

        student_view = self.client.get(current_syllabus_url(self.course)).json()

        self.assertEqual(professor_view['rejection_reason'], REJECTION_REASON)
        self.assertEqual(professor_view['change_reason'], 'Se actualizó la bibliografía.')
        self.assertEqual(list(student_view), ['id', 'course', 'status', 'file', 'content', 'reviewed_at'])

    def test_responde_404_a_un_alumno_de_otro_curso(self):
        create_syllabus(self.course, ProposalStatus.APPROVED)
        other_course = create_course_like(self.course, 'ICC4205')
        other_section = Section.objects.create(
            course=other_course, academic_period=self.section.academic_period, number=1, capacity=45
        )
        self.client.force_login(add_enrolled_student(other_section))

        response = self.client.get(current_syllabus_url(self.course))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El curso no existe.'})

    def test_responde_404_si_el_alumno_se_desinscribio(self):
        create_syllabus(self.course, ProposalStatus.APPROVED)
        student = add_enrolled_student(self.section)
        Enrollment.objects.filter(student=student).update(is_active=False)
        self.client.force_login(student)

        self.assertEqual(self.client.get(current_syllabus_url(self.course)).status_code, 404)


class SaveSyllabusApiTests(SyllabusApiTestCase):
    """PUT syllabi/<id>/, en multipart/form-data: el motivo del cambio y, si viene, un PDF nuevo."""

    def setUp(self):
        super().setUp()
        self.syllabus = create_syllabus(self.course)

    def put(self, body, syllabus=None):
        return self.client.put(syllabus_url(syllabus or self.syllabus), body, format='multipart')

    def test_sube_el_pdf_y_devuelve_la_propuesta(self):
        response = self.put({'change_reason': 'Se agregan las pruebas automatizadas.', 'file': pdf_upload()})

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'draft')
        self.assertEqual(data['file']['name'], 'syllabus-icc4204.pdf')
        self.assertEqual(data['file']['size'], len(PDF_CONTENT))
        self.assertEqual(data['change_reason'], 'Se agregan las pruebas automatizadas.')
        self.assertEqual(bytes(CourseSyllabus.objects.get().pdf), PDF_CONTENT)

    def test_sin_pdf_cambia_solo_el_motivo_y_el_pdf_queda_igual(self):
        CourseSyllabus.objects.filter(pk=self.syllabus.pk).update(**WITH_PDF)

        response = self.put({'change_reason': 'Otro motivo.'})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['change_reason'], 'Otro motivo.')
        self.assertEqual(response.json()['file']['name'], 'syllabus-icc4204.pdf')

    def test_acepta_el_motivo_vacio(self):
        response = self.put({'change_reason': ''})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['change_reason'], '')

    def test_exige_el_motivo_del_cambio_aunque_vaya_vacio(self):
        response = self.put({'file': pdf_upload()})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.json()), ['change_reason'])
        self.assertIsNone(CourseSyllabus.objects.get().pdf_size)

    def test_rechaza_un_archivo_que_no_es_pdf_aunque_se_llame_pdf(self):
        response = self.put({'change_reason': '', 'file': pdf_upload('syllabus.pdf', b'Esto no es un PDF.')})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'file': ['El archivo debe ser un PDF.']})
        self.assertIsNone(CourseSyllabus.objects.get().pdf_size)

    def test_rechaza_un_pdf_de_mas_de_10_mb(self):
        content = PDF_CONTENT + b'0' * (10 * 1024 * 1024)

        response = self.put({'change_reason': '', 'file': pdf_upload('grande.pdf', content)})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'file': ['El archivo no puede pesar más de 10 MB.']})

    def test_acepta_un_pdf_de_10_mb_justos(self):
        content = PDF_CONTENT + b'0' * (10 * 1024 * 1024 - len(PDF_CONTENT))

        response = self.put({'change_reason': '', 'file': pdf_upload('justo.pdf', content)})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['file']['size'], 10 * 1024 * 1024)

    def test_rechaza_un_archivo_vacio(self):
        response = self.put({'change_reason': '', 'file': pdf_upload('vacio.pdf', b'')})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.json()), ['file'])

    def test_responde_409_si_la_propuesta_esta_en_revision(self):
        self.syllabus.status = ProposalStatus.IN_REVIEW
        self.syllabus.save(update_fields=['status'])

        response = self.put({'change_reason': '', 'file': pdf_upload()})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede editar una propuesta en borrador o rechazada.'})

    def test_responde_409_si_esta_en_revision_aunque_los_datos_tengan_errores(self):
        self.syllabus.status = ProposalStatus.IN_REVIEW
        self.syllabus.save(update_fields=['status'])

        response = self.put({})

        self.assertEqual(response.status_code, 409)

    def test_responde_409_si_esta_en_revision_aunque_el_archivo_no_sea_pdf(self):
        self.syllabus.status = ProposalStatus.IN_REVIEW
        self.syllabus.save(update_fields=['status'])

        response = self.put({'change_reason': '', 'file': pdf_upload('syllabus.pdf', b'Esto no es un PDF.')})

        self.assertEqual(response.status_code, 409)

    def test_responde_409_si_el_curso_esta_desactivado(self):
        self.course.is_active = False
        self.course.save(update_fields=['is_active'])

        response = self.put({'change_reason': ''})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'El curso está desactivado.'})

    def test_otro_profesor_del_curso_tambien_puede_guardarla(self):
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        create_section(self.prueba, number=2, professor=other_professor)
        self.client.force_login(other_professor)

        self.assertEqual(self.put({'change_reason': ''}).status_code, 200)

    def test_responde_403_si_ya_no_dicta_el_curso(self):
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        response = self.put({'change_reason': '', 'file': pdf_upload()})

        self.assertEqual(response.status_code, 403)
        self.assertIsNone(CourseSyllabus.objects.get().pdf_size)

    def test_responde_404_a_un_profesor_sin_secciones_del_curso(self):
        self.client.force_login(add_user(self.prueba, 'otro.profesor', Role.PROFESSOR))

        response = self.put({'change_reason': '', 'file': pdf_upload()})

        self.assertEqual(response.status_code, 404)
        self.assertIsNone(CourseSyllabus.objects.get().pdf_size)

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        self.assertEqual(self.put({'change_reason': ''}).status_code, 403)


class SubmitSyllabusApiTests(SyllabusApiTestCase):
    """POST syllabi/<id>/submit/: envía a revisión un syllabus en borrador o uno rechazado ya corregido."""

    def test_envia_la_propuesta_a_revision(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)

        response = self.client.post(syllabus_url(syllabus, 'submit/'))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'in_review')
        self.assertEqual(data['submitted_by'], 'profesor@prueba.cl')
        self.assertIsNotNone(data['submitted_at'])
        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.IN_REVIEW)

    def test_reenvia_una_propuesta_rechazada_y_mantiene_el_motivo(self):
        syllabus = create_syllabus(self.course, ProposalStatus.REJECTED, **WITH_PDF)

        response = self.client.post(syllabus_url(syllabus, 'submit/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'in_review')
        self.assertEqual(response.json()['rejection_reason'], REJECTION_REASON)

    def test_responde_409_si_falta_el_pdf(self):
        syllabus = create_syllabus(self.course)

        response = self.client.post(syllabus_url(syllabus, 'submit/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Para enviarla, falta adjuntar el PDF o redactar el syllabus.'})

    def test_responde_409_si_un_cambio_no_indica_su_motivo(self):
        create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        change = create_syllabus(self.course, **WITH_PDF)

        response = self.client.post(syllabus_url(change, 'submit/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {
            'detail': 'Para enviar un cambio al syllabus vigente, falta indicar el motivo del cambio.',
        })

    def test_responde_409_si_ya_esta_en_revision(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        response = self.client.post(syllabus_url(syllabus, 'submit/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede enviar una propuesta en borrador o rechazada.'})

    def test_responde_409_si_el_curso_esta_desactivado(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        self.course.is_active = False
        self.course.save(update_fields=['is_active'])

        response = self.client.post(syllabus_url(syllabus, 'submit/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'El curso está desactivado.'})

    def test_responde_403_si_ya_no_dicta_el_curso(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        self.section.is_active = False
        self.section.save(update_fields=['is_active'])

        response = self.client.post(syllabus_url(syllabus, 'submit/'))

        self.assertEqual(response.status_code, 403)
        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.DRAFT)

    def test_responde_404_a_un_profesor_sin_secciones_del_curso(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        self.client.force_login(add_user(self.prueba, 'otro.profesor', Role.PROFESSOR))

        response = self.client.post(syllabus_url(syllabus, 'submit/'))

        self.assertEqual(response.status_code, 404)
        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.DRAFT)

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        self.assertEqual(self.client.post(syllabus_url(syllabus, 'submit/')).status_code, 404)

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        response = self.client.post(syllabus_url(syllabus, 'submit/'))

        self.assertEqual(response.status_code, 403)
        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.DRAFT)

    def test_el_profesor_abre_sube_y_envia_su_syllabus_por_la_api(self):
        syllabus_id = self.client.post(course_syllabi_url(self.course)).json()['id']
        self.client.put(
            f'/api/syllabus/syllabi/{syllabus_id}/', {'change_reason': '', 'file': pdf_upload()}, format='multipart'
        )

        response = self.client.post(f'/api/syllabus/syllabi/{syllabus_id}/submit/')

        self.assertEqual(response.status_code, 200)
        course = self.client.get(MY_COURSES_URL).json()[0]
        self.assertEqual(course['open_syllabus'], {'id': syllabus_id, 'status': 'in_review'})


class SyllabusFileApiTests(SyllabusApiTestCase):
    """GET syllabi/<id>/file/: el PDF de una propuesta de syllabus de un curso del profesor."""

    def test_entrega_el_pdf_para_abrirlo_en_el_navegador(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)

        response = self.client.get(syllabus_url(syllabus, 'file/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertEqual(response['Content-Disposition'], 'inline; filename="syllabus-icc4204.pdf"')
        self.assertEqual(response.getvalue(), PDF_CONTENT)

    def test_responde_404_si_la_propuesta_no_tiene_pdf(self):
        syllabus = create_syllabus(self.course)

        response = self.client.get(syllabus_url(syllabus, 'file/'))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La propuesta todavía no tiene PDF.'})

    def test_otro_profesor_del_curso_tambien_lo_descarga(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        other_professor = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR)
        create_section(self.prueba, number=2, professor=other_professor)
        self.client.force_login(other_professor)

        self.assertEqual(self.client.get(syllabus_url(syllabus, 'file/')).status_code, 200)

    def test_responde_404_a_un_profesor_sin_secciones_del_curso(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        self.client.force_login(add_user(self.prueba, 'otro.profesor', Role.PROFESSOR))

        response = self.client.get(syllabus_url(syllabus, 'file/'))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La propuesta no existe.'})

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_user(otra, 'profesor', Role.PROFESSOR))

        self.assertEqual(self.client.get(syllabus_url(syllabus, 'file/')).status_code, 404)

    def test_rechaza_a_un_admin_de_universidad(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)
        self.client.force_login(add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN))

        self.assertEqual(self.client.get(syllabus_url(syllabus, 'file/')).status_code, 403)

    def test_el_alumno_inscrito_descarga_el_pdf_vigente(self):
        syllabus = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        self.client.force_login(add_enrolled_student(self.section))

        response = self.client.get(syllabus_url(syllabus, 'file/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.getvalue(), PDF_CONTENT)

    def test_el_alumno_no_descarga_otras_versiones(self):
        # Ni la propuesta en revisión ni una versión reemplazada: solo la vigente.
        in_review = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)
        superseded = create_syllabus(self.course, ProposalStatus.SUPERSEDED, **WITH_PDF)
        self.client.force_login(add_enrolled_student(self.section))

        for syllabus in [in_review, superseded]:
            with self.subTest(status=syllabus.status):
                response = self.client.get(syllabus_url(syllabus, 'file/'))

                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), {'detail': 'La propuesta no existe.'})

    def test_responde_404_a_un_alumno_no_inscrito(self):
        syllabus = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        response = self.client.get(syllabus_url(syllabus, 'file/'))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La propuesta no existe.'})


class SyllabusReviewApiTestCase(StructureReviewApiTestCase):
    """Base de las pruebas de revisión del syllabus: lo mismo que en la estructura, con los cursos."""

    LIST_URL = '/api/syllabus/syllabi/'

    def other_program_course(self):
        # Un curso de otra carrera, en la misma facultad y universidad.
        return self.other_program_section().course


class SyllabusListApiTests(SyllabusReviewApiTestCase):
    """GET syllabi/: las propuestas de syllabus de los cursos de la carrera del Admin de Carrera, sin los borradores."""

    def test_lista_las_propuestas_en_revision_con_el_formato_del_contrato(self):
        syllabus = create_syllabus(
            self.course,
            ProposalStatus.IN_REVIEW,
            submitted_by=self.professor,
            submitted_at=datetime(2026, 10, 16, 14, 20, tzinfo=UTC),
            **WITH_PDF,
        )

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [{
            'id': syllabus.pk,
            'course': {
                'id': self.course.pk,
                'code': 'ICC4204',
                'name': 'Introducción a la Ingeniería de Software',
                'is_active': True,
            },
            'status': 'in_review',
            # Las fechas con hora salen en la zona horaria de Chile.
            'submitted_at': '2026-10-16T11:20:00-03:00',
            'submitted_by': 'profesor@prueba.cl',
        }])

    def test_ordena_de_la_mas_antigua_a_la_mas_nueva(self):
        newest = create_syllabus(self.course, ProposalStatus.IN_REVIEW, submitted_at=datetime(2026, 10, 17, tzinfo=UTC))
        other_course = create_course_like(self.course, 'ICC5130')
        oldest = create_syllabus(other_course, ProposalStatus.IN_REVIEW, submitted_at=datetime(2026, 10, 15, tzinfo=UTC))

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertEqual([item['id'] for item in response.json()], [oldest.pk, newest.pk])

    def test_sin_filtro_muestra_todas_menos_los_borradores(self):
        create_syllabus(self.course)
        approved = create_syllabus(self.course, ProposalStatus.APPROVED)
        rejected = create_syllabus(create_course_like(self.course, 'ICC5130'), ProposalStatus.REJECTED)

        response = self.client.get(self.LIST_URL)

        self.assertCountEqual([item['id'] for item in response.json()], [approved.pk, rejected.pk])

    def test_filtra_por_estado(self):
        create_syllabus(self.course, ProposalStatus.IN_REVIEW)
        approved = create_syllabus(self.course, ProposalStatus.APPROVED)

        response = self.client.get(self.LIST_URL, {'status': 'approved'})

        self.assertEqual([item['id'] for item in response.json()], [approved.pk])

    def test_rechaza_un_estado_que_no_se_puede_filtrar(self):
        response = self.client.get(self.LIST_URL, {'status': 'draft'})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {
            'status': ['Solo se puede filtrar por in_review, approved, rejected o superseded.'],
        })

    def test_no_muestra_las_propuestas_de_otra_carrera(self):
        create_syllabus(self.other_program_course(), ProposalStatus.IN_REVIEW)

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertEqual(response.json(), [])

    def test_un_admin_de_carrera_de_otra_universidad_no_ve_las_de_esta(self):
        create_syllabus(self.course, ProposalStatus.IN_REVIEW)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.client.force_login(add_program_admin(create_section(otra).course.program))

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_el_superadmin_ve_las_de_todas_las_carreras(self):
        mine = create_syllabus(self.course, ProposalStatus.IN_REVIEW)
        other = create_syllabus(self.other_program_course(), ProposalStatus.IN_REVIEW)
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        response = self.client.get(self.LIST_URL, {'status': 'in_review'})

        self.assertCountEqual([item['id'] for item in response.json()], [mine.pk, other.pk])

    def test_rechaza_al_profesor_y_al_alumno(self):
        for user in [self.professor, add_user(self.prueba, 'alumno', Role.STUDENT)]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.client.get(self.LIST_URL).status_code, 403)

    def test_no_lee_los_pdf_para_armar_la_lista(self):
        create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        with CaptureQueriesContext(connection) as queries:
            self.client.get(self.LIST_URL)

        self.assertFalse(any('."pdf"' in query['sql'] for query in queries))

    def test_la_cantidad_de_consultas_no_crece_con_las_propuestas(self):
        create_syllabus(self.course, ProposalStatus.IN_REVIEW, submitted_by=self.professor)
        with CaptureQueriesContext(connection) as with_one:
            self.client.get(self.LIST_URL)
        for code in ['ICC5130', 'ICC5140']:
            course = create_course_like(self.course, code)
            create_syllabus(course, ProposalStatus.IN_REVIEW, submitted_by=self.professor)

        with CaptureQueriesContext(connection) as with_three:
            response = self.client.get(self.LIST_URL)

        self.assertEqual(len(response.json()), 3)
        self.assertEqual(len(with_three), len(with_one))


class SyllabusReviewDetailApiTests(SyllabusReviewApiTestCase):
    """GET syllabi/<id>/ y su PDF para el Admin de Carrera: lo mismo que ve el profesor, sin los borradores."""

    def test_ve_el_detalle_de_una_propuesta_de_su_carrera(self):
        syllabus = create_syllabus(
            self.course,
            ProposalStatus.IN_REVIEW,
            change_reason='Se agregan las pruebas automatizadas.',
            submitted_by=self.professor,
            **WITH_PDF,
        )

        response = self.client.get(syllabus_url(syllabus))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'in_review')
        self.assertEqual(data['change_reason'], 'Se agregan las pruebas automatizadas.')
        self.assertEqual(data['submitted_by'], 'profesor@prueba.cl')
        self.assertEqual(data['file']['name'], 'syllabus-icc4204.pdf')

    def test_ve_las_propuestas_en_revision_aprobadas_rechazadas_y_reemplazadas(self):
        for proposal_status in [
            ProposalStatus.IN_REVIEW, ProposalStatus.APPROVED, ProposalStatus.REJECTED, ProposalStatus.SUPERSEDED,
        ]:
            with self.subTest(status=proposal_status):
                syllabus = create_syllabus(self.course, proposal_status)

                self.assertEqual(self.client.get(syllabus_url(syllabus)).status_code, 200)

                syllabus.delete()

    def test_no_ve_los_borradores(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)

        response = self.client.get(syllabus_url(syllabus))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La propuesta no existe.'})

    def test_responde_404_si_la_propuesta_es_de_otra_carrera(self):
        syllabus = create_syllabus(self.other_program_course(), ProposalStatus.IN_REVIEW)

        self.assertEqual(self.client.get(syllabus_url(syllabus)).status_code, 404)

    def test_descarga_el_pdf_para_revisarlo(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        response = self.client.get(syllabus_url(syllabus, 'file/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertEqual(response.getvalue(), PDF_CONTENT)

    def test_no_descarga_el_pdf_de_un_borrador(self):
        syllabus = create_syllabus(self.course, **WITH_PDF)

        self.assertEqual(self.client.get(syllabus_url(syllabus, 'file/')).status_code, 404)

    def test_no_puede_guardar_la_propuesta(self):
        syllabus = create_syllabus(self.course, ProposalStatus.REJECTED)

        response = self.client.put(
            syllabus_url(syllabus), {'change_reason': 'Otro motivo.', 'file': pdf_upload()}, format='multipart'
        )

        self.assertEqual(response.status_code, 403)
        syllabus.refresh_from_db()
        self.assertIsNone(syllabus.pdf_size)

    def test_un_profesor_no_ve_las_propuestas_en_revision_de_cursos_donde_no_tiene_secciones(self):
        # Ver lo de la carrera es del Admin de Carrera: el profesor sigue viendo solo lo de sus cursos.
        syllabus = create_syllabus(self.other_program_course(), ProposalStatus.IN_REVIEW, **WITH_PDF)
        self.client.force_login(self.professor)

        self.assertEqual(self.client.get(syllabus_url(syllabus)).status_code, 404)
        self.assertEqual(self.client.get(syllabus_url(syllabus, 'file/')).status_code, 404)


class ApproveSyllabusApiTests(SyllabusReviewApiTestCase):
    """POST syllabi/<id>/approve/: la propuesta en revisión pasa a ser el syllabus vigente del curso."""

    def test_aprueba_una_propuesta_en_revision(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        response = self.client.post(syllabus_url(syllabus, 'approve/'))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'approved')
        self.assertEqual(data['reviewed_by'], 'admin.carrera@prueba.cl')
        self.assertIsNotNone(data['reviewed_at'])
        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.APPROVED)

    def test_la_version_vigente_anterior_pasa_a_reemplazada(self):
        previous = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        self.client.post(syllabus_url(syllabus, 'approve/'))
        previous.refresh_from_db()

        self.assertEqual(previous.status, ProposalStatus.SUPERSEDED)

    def test_el_profesor_ve_la_version_aprobada_como_vigente(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)
        self.client.post(syllabus_url(syllabus, 'approve/'))
        self.client.force_login(self.professor)

        response = self.client.get(current_syllabus_url(self.course))

        self.assertEqual(response.json()['id'], syllabus.pk)

    def test_responde_409_si_ya_no_esta_en_revision(self):
        syllabus = create_syllabus(self.course, ProposalStatus.REJECTED)

        response = self.client.post(syllabus_url(syllabus, 'approve/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede aprobar o rechazar una propuesta en revisión.'})

    def test_responde_404_a_un_borrador_y_a_una_propuesta_de_otra_carrera(self):
        draft = create_syllabus(self.course)
        other = create_syllabus(self.other_program_course(), ProposalStatus.IN_REVIEW)

        for syllabus in [draft, other]:
            with self.subTest(syllabus=syllabus.pk):
                self.assertEqual(self.client.post(syllabus_url(syllabus, 'approve/')).status_code, 404)

        other.refresh_from_db()
        self.assertEqual(other.status, ProposalStatus.IN_REVIEW)

    def test_el_superadmin_tambien_puede_aprobar(self):
        syllabus = create_syllabus(self.other_program_course(), ProposalStatus.IN_REVIEW)
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        self.assertEqual(self.client.post(syllabus_url(syllabus, 'approve/')).status_code, 200)

    def test_rechaza_al_profesor(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW)
        self.client.force_login(self.professor)

        response = self.client.post(syllabus_url(syllabus, 'approve/'))

        self.assertEqual(response.status_code, 403)
        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.IN_REVIEW)

    def test_responde_409_si_el_curso_la_carrera_o_la_facultad_estan_desactivados(self):
        for target, message in [
            (self.course, 'El curso está desactivado.'),
            (self.program, 'La carrera está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
        ]:
            with self.subTest(message=message):
                syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW)
                self.set_active(target, False)

                response = self.client.post(syllabus_url(syllabus, 'approve/'))

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': message})
                syllabus.refresh_from_db()
                self.assertEqual(syllabus.status, ProposalStatus.IN_REVIEW)
                self.set_active(target, True)
                syllabus.delete()

    def test_el_superadmin_no_aprueba_en_una_universidad_desactivada(self):
        # El resto de las cuentas de una universidad desactivada ni siquiera inicia sesión.
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW)
        self.login_superadmin()
        self.set_active(self.prueba, False)

        response = self.client.post(syllabus_url(syllabus, 'approve/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})

    def test_el_ciclo_completo_por_la_api(self):
        # El profesor abre, sube y envía el syllabus; el Admin de Carrera lo ve pendiente y lo aprueba.
        self.client.force_login(self.professor)
        syllabus_id = self.client.post(course_syllabi_url(self.course)).json()['id']
        url = f'/api/syllabus/syllabi/{syllabus_id}/'
        self.client.put(url, {'change_reason': '', 'file': pdf_upload()}, format='multipart')
        self.client.post(f'{url}submit/')

        self.client.force_login(self.program_admin)
        pending = self.client.get(self.LIST_URL, {'status': 'in_review'}).json()
        self.client.post(f'{url}approve/')

        self.assertEqual([item['id'] for item in pending], [syllabus_id])
        self.client.force_login(self.professor)
        course = self.client.get(MY_COURSES_URL).json()[0]
        self.assertEqual(course['current_syllabus']['id'], syllabus_id)
        self.assertIsNone(course['open_syllabus'])


class RejectSyllabusApiTests(SyllabusReviewApiTestCase):
    """POST syllabi/<id>/reject/: la propuesta en revisión vuelve a los profesores del curso con un motivo."""

    def post_reject(self, syllabus, body):
        return self.client.post(syllabus_url(syllabus, 'reject/'), body, format='json')

    def test_rechaza_una_propuesta_en_revision_con_su_motivo(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)

        response = self.post_reject(syllabus, {'reason': REJECTION_REASON})

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['status'], 'rejected')
        self.assertEqual(data['rejection_reason'], REJECTION_REASON)
        self.assertEqual(data['reviewed_by'], 'admin.carrera@prueba.cl')
        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.REJECTED)

    def test_exige_el_motivo(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW)

        for body in [{}, {'reason': ''}, {'reason': '   '}, {'reason': None}, {'reason': 5}]:
            with self.subTest(body=body):
                response = self.post_reject(syllabus, body)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'reason': ['El motivo de rechazo es obligatorio.']})

        syllabus.refresh_from_db()
        self.assertEqual(syllabus.status, ProposalStatus.IN_REVIEW)

    def test_responde_409_si_ya_no_esta_en_revision_aunque_falte_el_motivo(self):
        syllabus = create_syllabus(self.course, ProposalStatus.APPROVED)

        response = self.post_reject(syllabus, {})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Solo se puede aprobar o rechazar una propuesta en revisión.'})

    def test_el_profesor_ve_el_rechazo_y_su_motivo(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, **WITH_PDF)
        self.post_reject(syllabus, {'reason': REJECTION_REASON})
        self.client.force_login(self.professor)

        data = self.client.get(syllabus_url(syllabus)).json()

        self.assertEqual(data['status'], 'rejected')
        self.assertEqual(data['rejection_reason'], REJECTION_REASON)

    def test_responde_404_si_es_de_otra_carrera(self):
        syllabus = create_syllabus(self.other_program_course(), ProposalStatus.IN_REVIEW)

        self.assertEqual(self.post_reject(syllabus, {'reason': REJECTION_REASON}).status_code, 404)

    def test_rechaza_al_profesor(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW)
        self.client.force_login(self.professor)

        self.assertEqual(self.post_reject(syllabus, {'reason': REJECTION_REASON}).status_code, 403)

    def test_responde_409_si_el_curso_la_carrera_o_la_facultad_estan_desactivados_aunque_falte_el_motivo(self):
        for target, message in [
            (self.course, 'El curso está desactivado.'),
            (self.program, 'La carrera está desactivada.'),
            (self.program.faculty, 'La facultad está desactivada.'),
        ]:
            with self.subTest(message=message):
                syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW)
                self.set_active(target, False)

                response = self.post_reject(syllabus, {})

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json(), {'detail': message})
                syllabus.refresh_from_db()
                self.assertEqual(syllabus.status, ProposalStatus.IN_REVIEW)
                self.set_active(target, True)
                syllabus.delete()

    def test_el_superadmin_no_rechaza_en_una_universidad_desactivada(self):
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW)
        self.login_superadmin()
        self.set_active(self.prueba, False)

        response = self.post_reject(syllabus, {'reason': REJECTION_REASON})

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})


class WrittenSyllabusTests(SyllabusApiTestCase):
    """E3-14 · Redactar syllabus manualmente: el syllabus como texto en Markdown, en vez de un PDF."""

    TEXT = '## Objetivos\n\n- Comprender el proceso de desarrollo de software.\n'

    def setUp(self):
        super().setUp()
        self.syllabus = create_syllabus(self.course)

    def put(self, body, syllabus=None, client=None):
        return (client or self.client).put(syllabus_url(syllabus or self.syllabus), body, format='multipart')

    def write(self, content, syllabus=None, client=None):
        return self.put({'change_reason': '', 'content': content}, syllabus, client)

    def approve_as_program_admin(self, syllabus):
        admin_client = APIClient()
        admin_client.force_login(add_program_admin(self.course.program))
        return admin_client.post(syllabus_url(syllabus, 'approve/'))

    def test_redacta_el_syllabus_sin_subir_un_archivo(self):
        response = self.write(self.TEXT)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['content'], self.TEXT)
        self.assertIsNone(response.json()['file'])
        self.assertEqual(response.json()['status'], 'draft')

    def test_el_borrador_redactado_sigue_disponible_al_volver_a_consultarlo(self):
        self.write(self.TEXT)

        response = self.client.get(syllabus_url(self.syllabus))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['content'], self.TEXT)
        self.assertEqual(response.json()['course']['id'], self.course.pk)

    def test_modifica_el_texto_mientras_la_propuesta_es_editable(self):
        for status in [ProposalStatus.DRAFT, ProposalStatus.REJECTED]:
            with self.subTest(status=status):
                CourseSyllabus.objects.all().delete()
                syllabus = create_syllabus(self.course, status, content='Primera versión.')

                response = self.write('Segunda versión.', syllabus)

                self.assertEqual(response.status_code, 200)
                self.assertEqual(CourseSyllabus.objects.get(pk=syllabus.pk).content, 'Segunda versión.')

    def test_no_modifica_el_texto_en_revision(self):
        self.syllabus.delete()
        syllabus = create_syllabus(self.course, ProposalStatus.IN_REVIEW, content='En revisión.')

        response = self.write('Cambiado.', syllabus)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(CourseSyllabus.objects.get(pk=syllabus.pk).content, 'En revisión.')

    def test_sin_texto_ni_pdf_el_contenido_queda_igual(self):
        CourseSyllabus.objects.filter(pk=self.syllabus.pk).update(content=self.TEXT)

        response = self.put({'change_reason': 'Otro motivo.'})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['content'], self.TEXT)

    def test_guardar_el_texto_quita_el_pdf_de_la_propuesta(self):
        CourseSyllabus.objects.filter(pk=self.syllabus.pk).update(**WITH_PDF)

        response = self.write(self.TEXT)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()['file'])
        saved = CourseSyllabus.objects.get(pk=self.syllabus.pk)
        self.assertIsNone(saved.pdf_size)
        self.assertEqual(saved.pdf_name, '')
        self.assertEqual(saved.content, self.TEXT)

    def test_subir_un_pdf_borra_el_texto(self):
        CourseSyllabus.objects.filter(pk=self.syllabus.pk).update(content=self.TEXT)

        response = self.put({'change_reason': '', 'file': pdf_upload()})

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()['content'])
        self.assertEqual(response.json()['file']['name'], 'syllabus-icc4204.pdf')

    def test_un_texto_vacio_o_de_espacios_no_quita_el_pdf(self):
        CourseSyllabus.objects.filter(pk=self.syllabus.pk).update(**WITH_PDF)

        for content in ['', '   \n  ']:
            with self.subTest(content=content):
                response = self.write(content)

                self.assertEqual(response.status_code, 200)
                self.assertIsNone(response.json()['content'])
                self.assertEqual(response.json()['file']['name'], 'syllabus-icc4204.pdf')

    def test_rechaza_un_pdf_y_un_texto_en_la_misma_solicitud(self):
        response = self.put({'change_reason': '', 'file': pdf_upload(), 'content': self.TEXT})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'content': ['Un syllabus es un PDF o un texto redactado, no los dos.']})
        saved = CourseSyllabus.objects.get(pk=self.syllabus.pk)
        self.assertIsNone(saved.pdf_size)
        self.assertEqual(saved.content, '')

    def test_acepta_50000_caracteres_y_rechaza_uno_mas(self):
        self.assertEqual(self.write('a' * 50_000).status_code, 200)

        response = self.write('a' * 50_001)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'content': ['El syllabus redactado no puede tener más de 50.000 caracteres.']})
        self.assertEqual(len(CourseSyllabus.objects.get(pk=self.syllabus.pk).content), 50_000)

    def test_guarda_los_saltos_de_linea_del_navegador_como_un_solo_caracter(self):
        # Al enviar un formulario multipart, el navegador manda cada salto de línea como \r\n.
        for sent in ['Línea 1\r\nLínea 2', 'Línea 1\rLínea 2']:
            with self.subTest(sent=sent):
                response = self.write(sent)

                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()['content'], 'Línea 1\nLínea 2')
                self.assertEqual(CourseSyllabus.objects.get(pk=self.syllabus.pk).content, 'Línea 1\nLínea 2')

    def test_cuenta_los_saltos_de_linea_como_la_pantalla(self):
        # 500 líneas que la pantalla cuenta como 50.000 caracteres llegan con 50.500, por los \r\n.
        text = ('a' * 99 + '\n') * 500
        self.assertEqual(len(text), 50_000)

        response = self.write(text.replace('\n', '\r\n'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(CourseSyllabus.objects.get(pk=self.syllabus.pk).content, text)

    def test_la_base_de_datos_no_acepta_pdf_y_texto_a_la_vez(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            CourseSyllabus.objects.filter(pk=self.syllabus.pk).update(content=self.TEXT, **WITH_PDF)

    def test_envia_a_revision_un_syllabus_redactado(self):
        self.write(self.TEXT)

        response = self.client.post(syllabus_url(self.syllabus, 'submit/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'in_review')

    def test_no_envia_un_texto_de_solo_espacios(self):
        CourseSyllabus.objects.filter(pk=self.syllabus.pk).update(content='   ')

        response = self.client.post(syllabus_url(self.syllabus, 'submit/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Para enviarla, falta adjuntar el PDF o redactar el syllabus.'})

    def test_el_admin_de_carrera_revisa_el_texto_y_lo_aprueba(self):
        self.write(self.TEXT)
        self.client.post(syllabus_url(self.syllabus, 'submit/'))
        admin_client = APIClient()
        admin_client.force_login(add_program_admin(self.course.program))

        detail = admin_client.get(syllabus_url(self.syllabus))
        approved = admin_client.post(syllabus_url(self.syllabus, 'approve/'))

        self.assertEqual(detail.json()['content'], self.TEXT)
        self.assertEqual(approved.status_code, 200)
        self.assertEqual(approved.json()['status'], 'approved')

    def test_el_alumno_no_ve_el_texto_hasta_que_se_aprueba(self):
        student_client = APIClient()
        student_client.force_login(add_enrolled_student(self.section))
        self.write(self.TEXT)
        self.client.post(syllabus_url(self.syllabus, 'submit/'))

        self.assertEqual(student_client.get(current_syllabus_url(self.course)).status_code, 404)
        self.assertEqual(student_client.get(syllabus_url(self.syllabus)).status_code, 403)

        self.approve_as_program_admin(self.syllabus)
        response = student_client.get(current_syllabus_url(self.course))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['content'], self.TEXT)
        self.assertIsNone(response.json()['file'])

    def test_una_propuesta_redactada_no_reemplaza_la_vigente_hasta_aprobarse(self):
        CourseSyllabus.objects.all().delete()
        current = create_syllabus(self.course, ProposalStatus.APPROVED, **WITH_PDF)
        change = open_syllabus(self.course)
        self.put({'change_reason': 'Se redacta en la plataforma.', 'content': self.TEXT}, change)
        self.client.post(syllabus_url(change, 'submit/'))

        before = self.client.get(current_syllabus_url(self.course)).json()
        self.approve_as_program_admin(change)
        after = self.client.get(current_syllabus_url(self.course)).json()

        self.assertEqual(before['id'], current.pk)
        self.assertEqual(before['file']['name'], 'syllabus-icc4204.pdf')
        self.assertEqual(after['id'], change.pk)
        self.assertEqual(after['content'], self.TEXT)
        self.assertIsNone(after['file'])
        # La versión anterior conserva su PDF en el historial.
        self.assertEqual(CourseSyllabus.objects.get(pk=current.pk).pdf_size, len(PDF_CONTENT))

    def test_proponer_un_cambio_copia_el_texto_vigente(self):
        CourseSyllabus.objects.all().delete()
        create_syllabus(self.course, ProposalStatus.APPROVED, content=self.TEXT)

        change = CourseSyllabus.objects.get(pk=open_syllabus(self.course).pk)

        self.assertEqual(change.content, self.TEXT)
        self.assertIsNone(change.pdf_size)

    def test_un_profesor_de_otra_universidad_no_redacta_el_syllabus(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        other_client = APIClient()
        other_client.force_login(add_user(ensayo, 'profesor', Role.PROFESSOR))

        response = self.write(self.TEXT, client=other_client)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(CourseSyllabus.objects.get(pk=self.syllabus.pk).content, '')

    def test_un_alumno_no_redacta_el_syllabus(self):
        student_client = APIClient()
        student_client.force_login(add_enrolled_student(self.section))

        self.assertEqual(self.write(self.TEXT, client=student_client).status_code, 403)
        self.assertEqual(CourseSyllabus.objects.get(pk=self.syllabus.pk).content, '')
