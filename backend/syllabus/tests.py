from datetime import UTC, date, datetime
from unittest import mock

from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from academics.models import AcademicPeriod, Course, Section
from accounts.models import Role, RoleAssignment, User
from accounts.scoping import filter_by_university
from institutions.models import University
from organization.models import Faculty, Program

from .models import ProposalStatus, ScheduleEntry, SectionStructure, StructureUnit
from .services import ProposalConflict, approve, open_structure, reject, replace_content, submit

REJECTION_REASON = 'Faltan las fechas de las evaluaciones.'

MY_SECTIONS_URL = '/api/syllabus/my-sections/'


def section_structures_url(section):
    return f'/api/syllabus/sections/{section.pk}/structures/'


def current_structure_url(section):
    return f'/api/syllabus/sections/{section.pk}/current-structure/'


def structure_url(structure, action=''):
    return f'/api/syllabus/structures/{structure.pk}/{action}'


def add_user(university, name, role):
    # Sin contraseña: estas pruebas no inician sesión, y así no se calcula el hash.
    user = User.objects.create_user(f'{name}@{university.domain}', university=university)
    RoleAssignment.objects.create(user=user, role=role)
    return user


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


class SyllabusTestCase(TestCase):
    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)
        self.section = create_section(self.prueba, professor=self.professor)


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

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        self.assertEqual(self.client.get(MY_SECTIONS_URL).status_code, 403)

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

    def test_rechaza_a_un_usuario_sin_el_rol_profesor(self):
        create_structure(self.section, ProposalStatus.APPROVED)
        self.client.force_login(add_user(self.prueba, 'alumno', Role.STUDENT))

        self.assertEqual(self.client.get(current_structure_url(self.section)).status_code, 403)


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
