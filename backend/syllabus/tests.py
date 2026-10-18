from datetime import date
from unittest import mock

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from django.utils import timezone

from academics.models import AcademicPeriod, Course, Section
from accounts.models import Role, RoleAssignment, User
from accounts.scoping import filter_by_university
from institutions.models import University
from organization.models import Faculty, Program

from .models import ProposalStatus, ScheduleEntry, SectionStructure, StructureUnit
from .services import ProposalConflict, approve, open_structure, reject, submit

REJECTION_REASON = 'Faltan las fechas de las evaluaciones.'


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
    return Section.objects.create(course=course, academic_period=period, number=number, professor=professor)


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
