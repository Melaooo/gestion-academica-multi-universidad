from datetime import date, timedelta
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from academics.models import AcademicPeriod, Course, Enrollment, Section, SectionSupportStaffMember
from accounts.models import Role, RoleAssignment, User
from accounts.scoping import filter_by_university
from institutions.models import University
from organization.models import Faculty, Program
from user_management.models import UserProfile
from user_management.services import SUPPORT_ROLES_DISABLED

from .files import CSV_NOT_UTF8, TOO_LARGE, TYPE_NOT_ALLOWED
from .models import Material, MaterialAction, MaterialEvent
from .services import (
    COURSE_INACTIVE,
    FACULTY_INACTIVE,
    PERIOD_INACTIVE,
    PROGRAM_INACTIVE,
    SECTION_INACTIVE,
    UNIVERSITY_INACTIVE,
    MaterialGone,
    available_name,
    delete_material,
    replace_material,
    upload_blocker,
    upload_material,
)

ASSISTANT = SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
GRADER = SectionSupportStaffMember.SupportRole.GRADER

# Un archivo mínimo de cada tipo: el sistema revisa sus primeros bytes, no lo que dice.
PDF = b'%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'
PNG = b'\x89PNG\r\n\x1a\n' + b'\x00' * 16
JPEG = b'\xff\xd8\xff\xe0' + b'\x00' * 16
WEBP = b'RIFF\x24\x00\x00\x00WEBPVP8 ' + b'\x00' * 16
# Word, PowerPoint, Excel y ZIP empiezan igual.
ZIP = b'PK\x03\x04' + b'\x00' * 26
CSV = 'nombre,nota\nAndrés,6.5\nMaría José,7.0\n'.encode()


def section_url(section):
    return f'/api/materials/sections/{section.pk}/'


def file_url(material):
    return f'/api/materials/{material.pk}/file/'


def material_url(material):
    return f'/api/materials/{material.pk}/'


def vanish(material):
    """
    Reemplaza a change_blocker para simular otra solicitud que elimina el material justo después de
    que la vista lo leyó: lo borra y deja pasar.
    """

    def side_effect(*args):
        Material.objects.filter(pk=material.pk).delete()

    return side_effect


def upload(name='guia.pdf', content=PDF, content_type='application/pdf'):
    """El archivo tal como llega al servidor en una solicitud multipart."""
    return SimpleUploadedFile(name, content, content_type=content_type)


def add_user(university, name, role, rut='99999999-9'):
    # Un usuario como el que deja E1-25 (registrar usuario): con perfil y su rol.
    user = User.objects.create_user(f'{name}@{university.domain}', university=university)
    RoleAssignment.objects.create(user=user, role=role)
    UserProfile.objects.create(user=user, full_name=name.title(), nationality='Chilena', rut=rut, address='Calle 1')
    return user


def create_section(university, number=1, professor=None, year=2026, term=AcademicPeriod.Term.SECOND):
    """Sección de ICC4204, por defecto en el segundo semestre de 2026."""
    period, _ = AcademicPeriod.objects.get_or_create(
        university=university,
        year=year,
        term=term,
        defaults={
            'start_date': date(year, 8, 3),
            'grades_deadline': date(year, 12, 4),
            'end_date': date(year, 12, 11),
        },
    )
    faculty, _ = Faculty.objects.get_or_create(university=university, name='Facultad de Ingeniería')
    program, _ = Program.objects.get_or_create(faculty=faculty, name='Ingeniería Civil en Computación')
    course, _ = Course.objects.get_or_create(
        program=program,
        code='ICC4204',
        defaults={'name': 'Introducción a la Ingeniería de Software'},
    )
    return Section.objects.create(
        course=course, academic_period=period, number=number, capacity=45, professor=professor
    )


def create_material(section, user, name='guia.pdf', content=PDF, content_type='application/pdf', **fields):
    # Directo en la base, sin pasar por la API ni dejar registro.
    fields.setdefault('base_name', name)
    return Material.objects.create(
        section=section,
        name=name,
        content_type=content_type,
        size=len(content),
        content=content,
        uploaded_by=user,
        **fields,
    )


class MaterialsTestCase(TestCase):
    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)
        self.section = create_section(self.prueba, professor=self.professor)
        self.assistant = add_user(self.prueba, 'ayudante', Role.TEACHING_ASSISTANT, rut='11111111-1')
        SectionSupportStaffMember.objects.create(section=self.section, user=self.assistant, role=ASSISTANT)


class MaterialModelTests(MaterialsTestCase):
    def test_el_nombre_no_se_repite_en_la_seccion_sin_distinguir_mayusculas(self):
        create_material(self.section, self.professor, 'guia.pdf')

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_material(self.section, self.professor, 'GUIA.PDF')

    def test_el_mismo_nombre_puede_estar_en_otra_seccion(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        create_material(self.section, self.professor, 'guia.pdf')

        create_material(other, self.professor, 'guia.pdf')

        self.assertEqual(Material.objects.filter(name='guia.pdf').count(), 2)

    def test_no_se_puede_borrar_una_seccion_con_material(self):
        # Otra sección, sin ayudante: la asignación también protege la sección.
        section = create_section(self.prueba, number=2, professor=self.professor)
        material = create_material(section, self.professor)

        with self.assertRaises(ProtectedError) as error:
            section.delete()

        self.assertEqual(list(error.exception.protected_objects), [material])

    def test_las_consultas_no_traen_el_contenido(self):
        create_material(self.section, self.professor)

        material = Material.objects.get()

        self.assertIn('content', material.get_deferred_fields())
        self.assertEqual(bytes(material.content), PDF)

    def test_filtra_por_la_universidad_de_la_seccion(self):
        create_material(self.section, self.professor)
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')

        self.assertEqual(filter_by_university(Material.objects.all(), self.professor).count(), 1)
        self.assertFalse(filter_by_university(Material.objects.all(), add_user(ensayo, 'profesor', Role.PROFESSOR)))


class MaterialEventModelTests(MaterialsTestCase):
    def setUp(self):
        super().setUp()
        # Una sección sin ayudante y alguien sin secciones, para que solo el registro los proteja.
        self.other_section = create_section(self.prueba, number=2, professor=self.professor)
        self.uploader = add_user(self.prueba, 'otro.profesor', Role.PROFESSOR, rut='44444444-4')
        self.material = upload_material(self.other_section, upload(), self.uploader)
        self.material.delete()
        self.event = MaterialEvent.objects.get()

    def test_el_registro_queda_sin_material_cuando_este_se_elimina(self):
        self.event.refresh_from_db()

        self.assertIsNone(self.event.material)
        self.assertEqual(self.event.name, 'guia.pdf')

    def test_una_seccion_con_registro_no_se_puede_borrar_aunque_ya_no_tenga_material(self):
        with self.assertRaises(ProtectedError) as error:
            self.other_section.delete()

        self.assertEqual(list(error.exception.protected_objects), [self.event])

    def test_una_cuenta_con_registro_no_se_puede_borrar(self):
        with self.assertRaises(ProtectedError) as error:
            self.uploader.delete()

        self.assertEqual(list(error.exception.protected_objects), [self.event])


class UploadBlockerTests(MaterialsTestCase):
    def blocker(self):
        section = Section.objects.select_related('course__program__faculty__university', 'academic_period').get(
            pk=self.section.pk
        )
        return upload_blocker(section)

    def test_una_seccion_activa_de_un_periodo_activo_recibe_material(self):
        self.assertIsNone(self.blocker())

    def test_lo_desactivado_no_recibe_material_y_responde_el_primero_en_orden(self):
        # De lo más general a lo más particular: universidad, facultad, carrera, curso, período y sección.
        section = self.section
        program = section.course.program
        steps = [
            (section, SECTION_INACTIVE),
            (section.academic_period, PERIOD_INACTIVE),
            (section.course, COURSE_INACTIVE),
            (program, PROGRAM_INACTIVE),
            (program.faculty, FACULTY_INACTIVE),
            (self.prueba, UNIVERSITY_INACTIVE),
        ]
        for instance, message in steps:
            with self.subTest(message=message):
                type(instance).objects.filter(pk=instance.pk).update(is_active=False)
                self.assertEqual(self.blocker(), message)


class AvailableNameTests(MaterialsTestCase):
    def name(self, name):
        return available_name(self.section, name)

    def test_un_nombre_libre_queda_igual(self):
        self.assertEqual(self.name('guia.pdf'), ('guia.pdf', 'guia.pdf'))

    def test_un_nombre_ocupado_recibe_el_primer_numero_libre(self):
        create_material(self.section, self.professor, 'guia.pdf')
        self.assertEqual(self.name('guia.pdf'), ('guia-1.pdf', 'guia.pdf'))

        create_material(self.section, self.professor, 'guia-1.pdf', base_name='guia.pdf')
        self.assertEqual(self.name('guia.pdf'), ('guia-2.pdf', 'guia.pdf'))

    def test_una_copia_descargada_y_vuelta_a_subir_sigue_la_numeracion(self):
        create_material(self.section, self.professor, 'guia.pdf')
        create_material(self.section, self.professor, 'guia-1.pdf', base_name='guia.pdf')

        self.assertEqual(self.name('guia-1.pdf'), ('guia-2.pdf', 'guia.pdf'))

    def test_un_numero_que_venia_en_el_nombre_se_respeta(self):
        create_material(self.section, self.professor, 'clase-3.pdf')

        self.assertEqual(self.name('clase-3.pdf'), ('clase-3-1.pdf', 'clase-3.pdf'))

    def test_compara_sin_distinguir_mayusculas_y_conserva_las_del_archivo_nuevo(self):
        create_material(self.section, self.professor, 'guia.pdf')

        self.assertEqual(self.name('Guia.PDF'), ('Guia-1.PDF', 'Guia.PDF'))

    def test_reutiliza_el_numero_de_una_copia_eliminada(self):
        create_material(self.section, self.professor, 'guia.pdf')
        create_material(self.section, self.professor, 'guia-2.pdf', base_name='guia.pdf')

        self.assertEqual(self.name('guia.pdf'), ('guia-1.pdf', 'guia.pdf'))

    def test_salta_un_nombre_real_que_coincide_con_una_copia(self):
        create_material(self.section, self.professor, 'guia.pdf')
        create_material(self.section, self.professor, 'guia-1.pdf')

        self.assertEqual(self.name('guia.pdf'), ('guia-2.pdf', 'guia.pdf'))

    def test_no_cuenta_los_nombres_de_otras_secciones(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        create_material(other, self.professor, 'guia.pdf')

        self.assertEqual(self.name('guia.pdf'), ('guia.pdf', 'guia.pdf'))

    def test_al_reemplazar_no_cuenta_el_nombre_del_propio_material(self):
        create_material(self.section, self.professor, 'guia.pdf')
        copy = create_material(self.section, self.professor, 'guia-1.pdf', base_name='guia.pdf')

        self.assertEqual(available_name(self.section, 'guia.pdf', exclude=copy), ('guia-1.pdf', 'guia.pdf'))

    def test_acorta_el_nombre_y_no_la_extension_si_el_numero_no_cabe(self):
        long_name = 'a' * 251 + '.pdf'
        create_material(self.section, self.professor, long_name)

        name, _ = self.name(long_name)

        self.assertEqual(len(name), 255)
        self.assertEqual(name, 'a' * 249 + '-1.pdf')


class UploadMaterialServiceTests(MaterialsTestCase):
    def test_guarda_el_archivo_con_su_tipo_tamano_y_quien_lo_subio(self):
        material = upload_material(self.section, upload('guia.pdf'), self.professor)

        material = Material.objects.get(pk=material.pk)
        self.assertEqual(material.name, 'guia.pdf')
        self.assertEqual(material.content_type, 'application/pdf')
        self.assertEqual(material.size, len(PDF))
        self.assertEqual(bytes(material.content), PDF)
        self.assertEqual(material.uploaded_by, self.professor)

    def test_el_tipo_sale_de_la_extension_y_no_del_navegador(self):
        material = upload_material(self.section, upload('foto.PNG', PNG, 'text/html'), self.professor)

        self.assertEqual(material.content_type, 'image/png')

    def test_deja_el_registro_de_la_subida(self):
        material = upload_material(self.section, upload(), self.assistant)

        event = MaterialEvent.objects.get()
        self.assertEqual(event.material, material)
        self.assertEqual(event.section, self.section)
        self.assertEqual(event.action, MaterialAction.UPLOADED)
        self.assertEqual((event.name, event.content_type, event.size), ('guia.pdf', 'application/pdf', len(PDF)))
        self.assertEqual(event.user, self.assistant)

    def test_registra_el_nombre_con_que_quedo(self):
        upload_material(self.section, upload(), self.professor)
        upload_material(self.section, upload(), self.professor)

        self.assertEqual(list(MaterialEvent.objects.values_list('name', flat=True)), ['guia.pdf', 'guia-1.pdf'])

    def test_si_falla_el_registro_no_queda_el_material(self):
        with mock.patch.object(MaterialEvent.objects, 'create', side_effect=IntegrityError), self.assertRaises(
            IntegrityError
        ):
            upload_material(self.section, upload(), self.professor)

        self.assertFalse(Material.objects.exists())


class ReplaceMaterialServiceTests(MaterialsTestCase):
    def setUp(self):
        super().setUp()
        self.material = upload_material(self.section, upload('guia.pdf'), self.professor)

    def test_cambia_el_archivo_en_la_misma_fila(self):
        replace_material(self.material, upload('informe.docx', ZIP), self.assistant)

        material = Material.objects.get()
        self.assertEqual(material.pk, self.material.pk)
        self.assertEqual(material.name, 'informe.docx')
        self.assertEqual(
            material.content_type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        )
        self.assertEqual(material.size, len(ZIP))
        self.assertEqual(bytes(material.content), ZIP)

    def test_conserva_quien_lo_publico_y_cuando_y_guarda_quien_lo_reemplazo(self):
        published_at = self.material.created_at

        replace_material(self.material, upload('guia-v2.pdf'), self.assistant)

        material = Material.objects.get()
        self.assertEqual((material.uploaded_by, material.created_at), (self.professor, published_at))
        self.assertEqual(material.replaced_by, self.assistant)
        self.assertIsNotNone(material.replaced_at)

    def test_con_el_mismo_nombre_no_le_agrega_numero(self):
        replace_material(self.material, upload('GUIA.pdf'), self.professor)

        self.assertEqual(Material.objects.get().name, 'guia.pdf')

    def test_una_copia_reemplazada_con_su_mismo_nombre_sigue_siendo_copia(self):
        copy = upload_material(self.section, upload('guia.pdf'), self.professor)

        replace_material(copy, upload('guia-1.pdf'), self.professor)

        copy.refresh_from_db()
        self.assertEqual((copy.name, copy.base_name), ('guia-1.pdf', 'guia.pdf'))

    def test_un_nombre_ocupado_por_otro_material_recibe_numero(self):
        other = upload_material(self.section, upload('clase.pdf'), self.professor)

        replace_material(other, upload('guia.pdf'), self.professor)

        other.refresh_from_db()
        self.assertEqual(other.name, 'guia-1.pdf')

    def test_deja_el_reemplazo_en_el_registro(self):
        replace_material(self.material, upload('guia-v2.pdf'), self.assistant)

        event = MaterialEvent.objects.get(action=MaterialAction.REPLACED)
        self.assertEqual(event.material, self.material)
        self.assertEqual((event.name, event.size, event.user), ('guia-v2.pdf', len(PDF), self.assistant))

    def test_si_otra_solicitud_lo_elimino_antes_lanza_material_gone_sin_registrar_nada(self):
        Material.objects.filter(pk=self.material.pk).delete()

        with self.assertRaises(MaterialGone):
            replace_material(self.material, upload('guia-v2.pdf'), self.professor)

        self.assertFalse(MaterialEvent.objects.filter(action=MaterialAction.REPLACED).exists())

    def test_no_cambia_los_demas_materiales(self):
        other = upload_material(self.section, upload('clase.pdf'), self.professor)

        replace_material(self.material, upload('guia-v2.pdf'), self.professor)

        other.refresh_from_db()
        self.assertEqual((other.name, bytes(other.content)), ('clase.pdf', PDF))
        self.assertIsNone(other.replaced_at)


class DeleteMaterialServiceTests(MaterialsTestCase):
    def setUp(self):
        super().setUp()
        self.material = upload_material(self.section, upload('guia.pdf'), self.professor)
        self.other = upload_material(self.section, upload('clase.pdf'), self.professor)

    def test_borra_solo_ese_material(self):
        delete_material(self.material, self.assistant)

        self.assertEqual(list(Material.objects.values_list('name', flat=True)), ['clase.pdf'])

    def test_deja_en_el_registro_que_archivo_se_elimino(self):
        delete_material(self.material, self.assistant)

        event = MaterialEvent.objects.get(action=MaterialAction.DELETED)
        self.assertIsNone(event.material)
        self.assertEqual(event.section, self.section)
        self.assertEqual((event.name, event.content_type, event.size), ('guia.pdf', 'application/pdf', len(PDF)))
        self.assertEqual(event.user, self.assistant)

    def test_si_otra_solicitud_lo_elimino_antes_lanza_material_gone_sin_registrar_nada(self):
        Material.objects.filter(pk=self.material.pk).delete()

        with self.assertRaises(MaterialGone):
            delete_material(self.material, self.professor)

        self.assertFalse(MaterialEvent.objects.filter(action=MaterialAction.DELETED).exists())

    def test_libera_el_nombre(self):
        delete_material(self.material, self.professor)

        self.assertEqual(available_name(self.section, 'guia.pdf'), ('guia.pdf', 'guia.pdf'))


class MaterialsApiTestCase(MaterialsTestCase):
    """Base de las pruebas de la API: el profesor de la sección tiene la sesión iniciada."""

    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_login(self.professor)

    def post(self, file, section=None):
        return self.client.post(section_url(section or self.section), {'file': file}, format='multipart')

    def login_as(self, role, name='otro', university=None, rut='22222222-2'):
        user = add_user(university or self.prueba, name, role, rut=rut)
        self.client.force_login(user)
        return user


class SectionMaterialsApiTests(MaterialsApiTestCase):
    """GET sections/<id>/: el material publicado en la sección (E4-02)."""

    def test_muestra_la_seccion_si_recibe_material_y_su_material(self):
        material = create_material(self.section, self.professor)

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['section'], {
            'id': self.section.pk,
            'number': 1,
            'course': {
                'id': self.section.course_id,
                'code': 'ICC4204',
                'name': 'Introducción a la Ingeniería de Software',
            },
            'period': {'id': self.section.academic_period_id, 'code': '2026-20'},
        })
        self.assertEqual(data['viewer'], 'staff')
        self.assertIs(data['can_upload'], True)
        self.assertEqual(data['materials'], [{
            'id': material.pk,
            'name': 'guia.pdf',
            'content_type': 'application/pdf',
            'size': len(PDF),
            'uploaded_by': {'id': self.professor.pk, 'email': 'profesor@prueba.cl', 'full_name': 'Profesor'},
            'created_at': timezone.localtime(material.created_at).isoformat(),
            'replaced_by': None,
            'replaced_at': None,
            'url': f'/api/materials/{material.pk}/file/',
        }])

    def test_una_seccion_sin_material_responde_la_lista_vacia(self):
        self.assertEqual(self.client.get(section_url(self.section)).json()['materials'], [])

    def test_ordena_del_mas_nuevo_al_mas_antiguo(self):
        older = create_material(self.section, self.professor, 'antiguo.pdf')
        newer = create_material(self.section, self.professor, 'nuevo.pdf')
        Material.objects.filter(pk=older.pk).update(created_at=timezone.now() - timedelta(days=1))

        materials = self.client.get(section_url(self.section)).json()['materials']

        self.assertEqual([m['id'] for m in materials], [newer.pk, older.pk])

    def test_no_muestra_el_material_de_otras_secciones(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        create_material(other, self.professor)

        self.assertEqual(self.client.get(section_url(self.section)).json()['materials'], [])

    def test_el_profesor_ve_el_material_de_una_seccion_de_un_periodo_anterior(self):
        past = create_section(self.prueba, professor=self.professor, term=AcademicPeriod.Term.FIRST)
        create_material(past, self.professor)
        AcademicPeriod.objects.filter(pk=past.academic_period_id).update(is_active=False)

        data = self.client.get(section_url(past)).json()

        self.assertEqual(len(data['materials']), 1)
        self.assertIs(data['can_upload'], False)

    def test_una_seccion_desactivada_no_recibe_material(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        self.assertIs(self.client.get(section_url(self.section)).json()['can_upload'], False)

    def test_el_ayudante_de_la_seccion_ve_su_material(self):
        create_material(self.section, self.professor)
        self.client.force_login(self.assistant)

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()['materials']), 1)

    def test_el_ayudante_no_ve_una_seccion_donde_no_esta_asignado(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        self.client.force_login(self.assistant)

        self.assertEqual(self.client.get(section_url(other)).status_code, 404)

    def test_el_ayudante_que_perdio_el_rol_deja_de_ver_la_seccion(self):
        # La asignación sigue, pero la cuenta ya no es ayudante, como en my_support_sections.
        RoleAssignment.objects.filter(user=self.assistant).delete()
        RoleAssignment.objects.create(user=self.assistant, role=Role.PROFESSOR)
        self.client.force_login(self.assistant)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_rechaza_al_corrector_de_la_seccion(self):
        grader = self.login_as(Role.GRADER, 'corrector')
        SectionSupportStaffMember.objects.create(section=self.section, user=grader, role=GRADER)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 403)

    def test_el_ayudante_que_tambien_es_corrector_solo_ve_donde_es_ayudante(self):
        RoleAssignment.objects.create(user=self.assistant, role=Role.GRADER)
        other = create_section(self.prueba, number=2, professor=self.professor)
        SectionSupportStaffMember.objects.create(section=other, user=self.assistant, role=GRADER)
        self.client.force_login(self.assistant)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 200)
        self.assertEqual(self.client.get(section_url(other)).status_code, 404)

    def test_responde_404_a_otro_profesor(self):
        self.login_as(Role.PROFESSOR)

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La sección no existe.'})

    def test_el_profesor_anterior_deja_de_verla_despues_de_un_traspaso(self):
        # E2-22: el material es de la sección, así que el profesor nuevo sigue con él.
        create_material(self.section, self.professor)
        new_professor = add_user(self.prueba, 'nuevo.profesor', Role.PROFESSOR, rut='33333333-3')
        Section.objects.filter(pk=self.section.pk).update(professor=new_professor)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)
        self.client.force_login(new_professor)
        self.assertEqual(len(self.client.get(section_url(self.section)).json()['materials']), 1)

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, 'profesor', university=ensayo)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_responde_404_al_superadmin(self):
        # Como en el syllabus: pasa el permiso, pero no tiene secciones propias.
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_rechaza_al_admin_de_carrera(self):
        admin = User.objects.create_user('admin.carrera@prueba.cl', university=self.prueba)
        RoleAssignment.objects.create(user=admin, role=Role.PROGRAM_ADMIN, program=self.section.course.program)
        self.client.force_login(admin)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 403)

    def test_responde_403_sin_sesion(self):
        self.client.logout()

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 403)


class UploadMaterialApiTests(MaterialsApiTestCase):
    """POST sections/<id>/: publica un archivo en la sección (E4-01)."""

    def test_publica_el_archivo_y_responde_el_material(self):
        response = self.post(upload('guia.pdf'))

        self.assertEqual(response.status_code, 201)
        material = Material.objects.get()
        self.assertEqual(response.json(), {
            'id': material.pk,
            'name': 'guia.pdf',
            'content_type': 'application/pdf',
            'size': len(PDF),
            'uploaded_by': {'id': self.professor.pk, 'email': 'profesor@prueba.cl', 'full_name': 'Profesor'},
            'created_at': timezone.localtime(material.created_at).isoformat(),
            'replaced_by': None,
            'replaced_at': None,
            'url': f'/api/materials/{material.pk}/file/',
        })
        self.assertEqual(material.section, self.section)
        self.assertEqual(bytes(material.content), PDF)
        self.assertEqual(MaterialEvent.objects.get().action, MaterialAction.UPLOADED)

    def test_el_material_queda_en_la_lista_de_la_seccion(self):
        self.post(upload('guia.pdf'))

        materials = self.client.get(section_url(self.section)).json()['materials']

        self.assertEqual([m['name'] for m in materials], ['guia.pdf'])

    def test_un_nombre_repetido_queda_con_numero(self):
        self.post(upload('guia.pdf'))

        response = self.post(upload('guia.pdf'))

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['name'], 'guia-1.pdf')

    def test_acepta_cada_tipo_permitido(self):
        files = [
            ('guia.pdf', PDF, 'application/pdf'),
            ('informe.docx', ZIP, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
            ('clase.pptx', ZIP, 'application/vnd.openxmlformats-officedocument.presentationml.presentation'),
            ('notas.xlsx', ZIP, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            ('datos.csv', CSV, 'text/csv'),
            ('diagrama.png', PNG, 'image/png'),
            ('foto.jpg', JPEG, 'image/jpeg'),
            ('foto.jpeg', JPEG, 'image/jpeg'),
            ('figura.webp', WEBP, 'image/webp'),
            ('codigo.zip', ZIP, 'application/zip'),
        ]
        for name, content, content_type in files:
            with self.subTest(name=name):
                response = self.post(upload(name, content, 'application/octet-stream'))

                self.assertEqual(response.status_code, 201)
                self.assertEqual(response.json()['content_type'], content_type)

    def test_acepta_la_extension_en_mayusculas(self):
        self.assertEqual(self.post(upload('GUIA.PDF')).status_code, 201)

    def test_acepta_un_csv_utf8_con_bom(self):
        # Excel guarda así la opción «CSV UTF-8 (delimitado por comas)».
        self.assertEqual(self.post(upload('datos.csv', b'\xef\xbb\xbf' + CSV, 'text/csv')).status_code, 201)

    def test_rechaza_los_tipos_no_permitidos(self):
        for name in ['pagina.html', 'dibujo.svg', 'notas.txt', 'antiguo.doc', 'video.mp4', 'programa.exe', 'sin-extension']:
            with self.subTest(name=name):
                response = self.post(upload(name, PDF))

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {'file': [TYPE_NOT_ALLOWED]})
        self.assertFalse(Material.objects.exists())

    def test_rechaza_un_archivo_cuyo_contenido_no_corresponde_a_su_extension(self):
        files = [('guia.pdf', ZIP), ('foto.png', PDF), ('foto.jpg', PNG), ('figura.webp', PNG), ('informe.docx', PDF)]
        for name, content in files:
            with self.subTest(name=name):
                response = self.post(upload(name, content))

                self.assertEqual(response.status_code, 400)
                extension = name.rsplit('.', 1)[1]
                self.assertEqual(response.json(), {'file': [f'El contenido no corresponde a un archivo .{extension}.']})

    def test_rechaza_un_csv_que_no_esta_en_utf8(self):
        # Lo que deja Excel con «CSV (delimitado por comas)»: Windows-1252.
        response = self.post(upload('datos.csv', 'nombre\nAndrés\n'.encode('cp1252'), 'text/csv'))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'file': [CSV_NOT_UTF8]})

    def test_rechaza_un_archivo_de_mas_de_10_mb(self):
        response = self.post(upload('grande.pdf', PDF + b'0' * (10 * 1024 * 1024)))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'file': [TOO_LARGE]})

    def test_acepta_un_archivo_de_10_mb_justos(self):
        response = self.post(upload('grande.pdf', PDF + b'0' * (10 * 1024 * 1024 - len(PDF))))

        self.assertEqual(response.status_code, 201)

    def test_rechaza_un_archivo_vacio(self):
        response = self.post(upload('vacio.csv', b'', 'text/csv'))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.json()), ['file'])

    def test_exige_el_archivo(self):
        response = self.client.post(section_url(self.section), {}, format='multipart')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.json()), ['file'])

    def test_el_ayudante_de_la_seccion_publica_material(self):
        self.client.force_login(self.assistant)

        response = self.post(upload())

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['uploaded_by']['email'], 'ayudante@prueba.cl')

    def test_una_seccion_desactivada_responde_409_antes_de_revisar_el_archivo(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.post(upload('pagina.html', b'<script></script>'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})
        self.assertFalse(Material.objects.exists())

    def test_una_seccion_de_un_periodo_desactivado_no_recibe_material(self):
        AcademicPeriod.objects.filter(pk=self.section.academic_period_id).update(is_active=False)

        response = self.post(upload())

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': PERIOD_INACTIVE})

    def test_un_curso_desactivado_no_recibe_material(self):
        Course.objects.filter(pk=self.section.course_id).update(is_active=False)

        response = self.post(upload())

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': COURSE_INACTIVE})

    def test_rechaza_a_otro_profesor(self):
        self.login_as(Role.PROFESSOR)

        self.assertEqual(self.post(upload()).status_code, 404)
        self.assertFalse(Material.objects.exists())

    def test_rechaza_a_un_profesor_de_otra_universidad(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, 'profesor', university=ensayo)

        self.assertEqual(self.post(upload()).status_code, 404)

    def test_rechaza_al_alumno_inscrito(self):
        student = self.login_as(Role.STUDENT, 'alumno')
        Enrollment.objects.create(section=self.section, student=student)

        self.assertEqual(self.post(upload()).status_code, 403)

    def test_rechaza_al_corrector_de_la_seccion(self):
        grader = self.login_as(Role.GRADER, 'corrector')
        SectionSupportStaffMember.objects.create(section=self.section, user=grader, role=GRADER)

        self.assertEqual(self.post(upload()).status_code, 403)


class ReplaceMaterialApiTests(MaterialsApiTestCase):
    """PUT <id>/: reemplaza el archivo de un material de la sección (E4-03)."""

    def setUp(self):
        super().setUp()
        self.material = upload_material(self.section, upload('guia.pdf'), self.professor)

    def put(self, file, material=None):
        return self.client.put(material_url(material or self.material), {'file': file}, format='multipart')

    def test_reemplaza_el_archivo_y_responde_el_material(self):
        response = self.put(upload('guia-v2.pdf'))

        self.assertEqual(response.status_code, 200)
        material = Material.objects.get()
        data = response.json()
        self.assertEqual(data['id'], self.material.pk)
        self.assertEqual(data['name'], 'guia-v2.pdf')
        self.assertEqual(data['uploaded_by']['email'], 'profesor@prueba.cl')
        self.assertEqual(
            data['replaced_by'], {'id': self.professor.pk, 'email': 'profesor@prueba.cl', 'full_name': 'Profesor'}
        )
        self.assertEqual(data['replaced_at'], timezone.localtime(material.replaced_at).isoformat())

    def test_la_descarga_entrega_el_archivo_nuevo(self):
        self.put(upload('datos.csv', CSV, 'text/csv'))

        response = self.client.get(file_url(self.material))

        self.assertEqual(response.getvalue(), CSV)
        self.assertEqual(response['Content-Disposition'], 'attachment; filename="datos.csv"')

    def test_la_lista_muestra_el_reemplazo(self):
        self.put(upload('guia-v2.pdf'))

        materials = self.client.get(section_url(self.section)).json()['materials']

        self.assertEqual(
            [(m['name'], m['replaced_by']['email']) for m in materials], [('guia-v2.pdf', 'profesor@prueba.cl')]
        )

    def test_el_ayudante_de_la_seccion_reemplaza(self):
        self.client.force_login(self.assistant)

        response = self.put(upload('guia-v2.pdf'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['replaced_by']['email'], 'ayudante@prueba.cl')

    def test_rechaza_un_archivo_no_valido_y_deja_el_anterior(self):
        response = self.put(upload('pagina.html', b'<html></html>'))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'file': [TYPE_NOT_ALLOWED]})
        material = Material.objects.get()
        self.assertEqual((material.name, bytes(material.content)), ('guia.pdf', PDF))
        self.assertIsNone(material.replaced_at)

    def test_exige_el_archivo(self):
        response = self.client.put(material_url(self.material), {}, format='multipart')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(list(response.json()), ['file'])

    def test_una_seccion_desactivada_responde_409_antes_de_revisar_el_archivo(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.put(upload('pagina.html', b'<html></html>'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})

    def test_el_material_de_un_periodo_desactivado_no_se_reemplaza(self):
        AcademicPeriod.objects.filter(pk=self.section.academic_period_id).update(is_active=False)

        response = self.put(upload('guia-v2.pdf'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': PERIOD_INACTIVE})

    def test_si_otra_solicitud_lo_elimina_mientras_tanto_responde_404(self):
        with mock.patch('materials.views.change_blocker', side_effect=vanish(self.material)):
            response = self.put(upload('guia-v2.pdf'))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El material no existe.'})

    def test_responde_404_a_otro_profesor(self):
        self.login_as(Role.PROFESSOR)

        response = self.put(upload('guia-v2.pdf'))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El material no existe.'})

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, 'profesor', university=ensayo)

        self.assertEqual(self.put(upload('guia-v2.pdf')).status_code, 404)

    def test_rechaza_al_alumno_inscrito(self):
        student = self.login_as(Role.STUDENT, 'alumno')
        Enrollment.objects.create(section=self.section, student=student)

        self.assertEqual(self.put(upload('guia-v2.pdf')).status_code, 403)

    def test_rechaza_al_corrector_de_la_seccion(self):
        grader = self.login_as(Role.GRADER, 'corrector')
        SectionSupportStaffMember.objects.create(section=self.section, user=grader, role=GRADER)

        self.assertEqual(self.put(upload('guia-v2.pdf')).status_code, 403)


class DeleteMaterialApiTests(MaterialsApiTestCase):
    """DELETE <id>/: elimina un material de la sección (E4-04)."""

    def setUp(self):
        super().setUp()
        self.material = upload_material(self.section, upload('guia.pdf'), self.professor)
        self.other = upload_material(self.section, upload('clase.pdf'), self.professor)

    def test_elimina_el_material_y_responde_204(self):
        response = self.client.delete(material_url(self.material))

        self.assertEqual(response.status_code, 204)
        self.assertEqual(list(Material.objects.values_list('name', flat=True)), ['clase.pdf'])

    def test_deja_de_aparecer_en_la_lista_y_ya_no_se_descarga(self):
        # E4-02, criterio 4: los eliminados dejan de aparecer como material vigente.
        self.client.delete(material_url(self.material))

        materials = self.client.get(section_url(self.section)).json()['materials']

        self.assertEqual([m['name'] for m in materials], ['clase.pdf'])
        self.assertEqual(self.client.get(file_url(self.material)).status_code, 404)

    def test_el_ayudante_de_la_seccion_elimina(self):
        self.client.force_login(self.assistant)

        self.assertEqual(self.client.delete(material_url(self.material)).status_code, 204)

    def test_una_seccion_desactivada_responde_409(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.client.delete(material_url(self.material))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': SECTION_INACTIVE})
        self.assertEqual(Material.objects.count(), 2)

    def test_un_profesor_no_elimina_material_de_una_seccion_que_no_tiene_asignada(self):
        # E4-04, criterio 4.
        self.login_as(Role.PROFESSOR)

        response = self.client.delete(material_url(self.material))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(Material.objects.count(), 2)

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, 'profesor', university=ensayo)

        self.assertEqual(self.client.delete(material_url(self.material)).status_code, 404)

    def test_rechaza_al_alumno_inscrito(self):
        student = self.login_as(Role.STUDENT, 'alumno')
        Enrollment.objects.create(section=self.section, student=student)

        self.assertEqual(self.client.delete(material_url(self.material)).status_code, 403)

    def test_responde_404_si_ya_se_elimino(self):
        self.client.delete(material_url(self.material))

        self.assertEqual(self.client.delete(material_url(self.material)).status_code, 404)

    def test_si_otra_solicitud_lo_elimina_mientras_tanto_responde_404(self):
        with mock.patch('materials.views.change_blocker', side_effect=vanish(self.material)):
            response = self.client.delete(material_url(self.material))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(MaterialEvent.objects.filter(action=MaterialAction.DELETED).count(), 0)


class SupportRolesDisabledApiTests(MaterialsApiTestCase):
    """
    Si la universidad no usa roles de apoyo (E1-09), el ayudante consulta y descarga el material,
    pero no lo sube, reemplaza ni elimina (409), igual que al ingresar notas. El profesor sigue igual.
    """

    def setUp(self):
        super().setUp()
        self.material = upload_material(self.section, upload('guia.pdf'), self.professor)
        University.objects.filter(pk=self.prueba.pk).update(uses_support_roles=False)
        self.client.force_login(self.assistant)

    def test_el_ayudante_consulta_y_descarga_pero_no_puede_subir(self):
        data = self.client.get(section_url(self.section)).json()

        self.assertIs(data['can_upload'], False)
        self.assertEqual(len(data['materials']), 1)
        self.assertEqual(self.client.get(file_url(self.material)).status_code, 200)

    def test_el_ayudante_no_sube_reemplaza_ni_elimina(self):
        responses = [
            self.post(upload('clase.pdf')),
            self.client.put(material_url(self.material), {'file': upload('guia-v2.pdf')}, format='multipart'),
            self.client.delete(material_url(self.material)),
        ]

        for response in responses:
            self.assertEqual(response.status_code, 409)
            self.assertEqual(response.json(), {'detail': SUPPORT_ROLES_DISABLED})
        material = Material.objects.get()
        self.assertEqual((material.name, material.replaced_at), ('guia.pdf', None))

    def test_el_profesor_sigue_subiendo_y_cambiando_material(self):
        self.client.force_login(self.professor)

        self.assertIs(self.client.get(section_url(self.section)).json()['can_upload'], True)
        self.assertEqual(self.post(upload('clase.pdf')).status_code, 201)
        self.assertEqual(self.client.delete(material_url(self.material)).status_code, 204)


class MaterialFileApiTests(MaterialsApiTestCase):
    """GET <id>/file/: el archivo de un material de la sección, para abrirlo o descargarlo."""

    def test_un_pdf_se_abre_en_el_navegador(self):
        material = create_material(self.section, self.professor, 'guia.pdf')

        response = self.client.get(file_url(material))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertEqual(response['Content-Disposition'], 'inline; filename="guia.pdf"')
        self.assertEqual(response.getvalue(), PDF)

    def test_una_imagen_se_abre_en_el_navegador(self):
        material = create_material(self.section, self.professor, 'foto.png', PNG, 'image/png')

        response = self.client.get(file_url(material))

        self.assertEqual(response['Content-Type'], 'image/png')
        self.assertEqual(response['Content-Disposition'], 'inline; filename="foto.png"')

    def test_los_demas_tipos_se_descargan(self):
        material = create_material(self.section, self.professor, 'datos.csv', CSV, 'text/csv')

        response = self.client.get(file_url(material))

        self.assertEqual(response['Content-Type'], 'text/csv')
        self.assertEqual(response['Content-Disposition'], 'attachment; filename="datos.csv"')
        self.assertEqual(response.getvalue(), CSV)

    def test_el_navegador_no_adivina_el_tipo(self):
        material = create_material(self.section, self.professor)

        self.assertEqual(self.client.get(file_url(material))['X-Content-Type-Options'], 'nosniff')

    def test_entrega_un_nombre_con_tildes(self):
        material = create_material(self.section, self.professor, 'guía.pdf')

        response = self.client.get(file_url(material))

        self.assertEqual(response['Content-Disposition'], "inline; filename*=utf-8''gu%C3%ADa.pdf")

    def test_la_descarga_no_modifica_el_material(self):
        material = create_material(self.section, self.professor)

        self.client.get(file_url(material))

        self.assertEqual(Material.objects.get().size, material.size)
        self.assertFalse(MaterialEvent.objects.exists())

    def test_el_ayudante_de_la_seccion_lo_descarga(self):
        material = create_material(self.section, self.professor)
        self.client.force_login(self.assistant)

        self.assertEqual(self.client.get(file_url(material)).status_code, 200)

    def test_el_profesor_lo_descarga_de_una_seccion_de_un_periodo_anterior(self):
        material = create_material(self.section, self.professor)
        AcademicPeriod.objects.filter(pk=self.section.academic_period_id).update(is_active=False)

        self.assertEqual(self.client.get(file_url(material)).status_code, 200)

    def test_responde_404_a_otro_profesor(self):
        material = create_material(self.section, self.professor)
        self.login_as(Role.PROFESSOR)

        response = self.client.get(file_url(material))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El material no existe.'})

    def test_responde_404_a_un_profesor_de_otra_universidad(self):
        material = create_material(self.section, self.professor)
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, 'profesor', university=ensayo)

        self.assertEqual(self.client.get(file_url(material)).status_code, 404)

    def test_responde_404_si_no_existe(self):
        self.assertEqual(self.client.get('/api/materials/999/file/').status_code, 404)

    def test_rechaza_al_corrector_de_la_seccion(self):
        material = create_material(self.section, self.professor)
        grader = self.login_as(Role.GRADER, 'corrector')
        SectionSupportStaffMember.objects.create(section=self.section, user=grader, role=GRADER)

        self.assertEqual(self.client.get(file_url(material)).status_code, 403)


class StudentMaterialsApiTests(MaterialsApiTestCase):
    """El alumno inscrito ve el material de su sección (E4-05) y lo descarga (E4-06)."""

    def setUp(self):
        super().setUp()
        self.material = upload_material(self.section, upload('guia.pdf'), self.professor)
        self.student = self.login_as(Role.STUDENT, 'alumno')
        self.enrollment = Enrollment.objects.create(section=self.section, student=self.student)

    def test_ve_el_material_sin_saber_quien_lo_subio(self):
        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['viewer'], 'student')
        self.assertIs(data['can_upload'], False)
        self.assertEqual(data['section']['course']['code'], 'ICC4204')
        self.assertEqual(data['materials'], [{
            'id': self.material.pk,
            'name': 'guia.pdf',
            'content_type': 'application/pdf',
            'size': len(PDF),
            'created_at': timezone.localtime(self.material.created_at).isoformat(),
            'replaced_at': None,
            'url': f'/api/materials/{self.material.pk}/file/',
        }])

    def test_ve_el_reemplazo_y_descarga_el_archivo_nuevo(self):
        # E4-03, criterio 3, y E4-06, criterio 2.
        replace_material(self.material, upload('datos.csv', CSV, 'text/csv'), self.professor)

        material = self.client.get(section_url(self.section)).json()['materials'][0]
        response = self.client.get(file_url(self.material))

        self.assertEqual(material['name'], 'datos.csv')
        self.assertIsNotNone(material['replaced_at'])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.getvalue(), CSV)

    def test_no_ve_ni_descarga_lo_eliminado(self):
        # E4-04, criterio 2, y E4-05, criterio 3.
        delete_material(self.material, self.professor)

        self.assertEqual(self.client.get(section_url(self.section)).json()['materials'], [])
        self.assertEqual(self.client.get(file_url(self.material)).status_code, 404)

    def test_descarga_el_archivo_sin_cambiarlo(self):
        response = self.client.get(file_url(self.material))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Disposition'], 'inline; filename="guia.pdf"')
        self.assertEqual(response.getvalue(), PDF)
        self.assertEqual(MaterialEvent.objects.count(), 1)

    def test_no_ve_ni_descarga_el_material_de_una_seccion_donde_no_esta_inscrito(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        other_material = create_material(other, self.professor)

        self.assertEqual(self.client.get(section_url(other)).status_code, 404)
        self.assertEqual(self.client.get(file_url(other_material)).status_code, 404)

    def test_al_desinscribirse_deja_de_verlo(self):
        Enrollment.objects.filter(pk=self.enrollment.pk).update(is_active=False)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)
        self.assertEqual(self.client.get(file_url(self.material)).status_code, 404)

    def test_ve_el_material_de_una_seccion_pasada_o_desactivada(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)
        AcademicPeriod.objects.filter(pk=self.section.academic_period_id).update(is_active=False)

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()['materials']), 1)

    def test_responde_404_a_un_alumno_de_otra_universidad_aunque_figure_inscrito(self):
        # La inscripción se crea directo en la base, saltándose su validación: aun así, el filtro
        # por universidad no deja ver la sección ni descargar su material.
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        foreign = self.login_as(Role.STUDENT, 'alumno', university=ensayo)
        Enrollment.objects.create(section=self.section, student=foreign)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)
        self.assertEqual(self.client.get(file_url(self.material)).status_code, 404)

    def test_la_inscripcion_cuenta_solo_mientras_la_cuenta_sea_alumno(self):
        RoleAssignment.objects.filter(user=self.student).delete()
        RoleAssignment.objects.create(user=self.student, role=Role.PROFESSOR)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_no_sube_reemplaza_ni_elimina(self):
        self.assertEqual(self.post(upload('clase.pdf')).status_code, 403)
        put = self.client.put(material_url(self.material), {'file': upload('guia-v2.pdf')}, format='multipart')
        self.assertEqual(put.status_code, 403)
        self.assertEqual(self.client.delete(material_url(self.material)).status_code, 403)

    def test_una_cuenta_que_paso_de_profesor_a_alumno_no_entra_a_sus_secciones_como_profesor(self):
        # Sigue asignada a la sección, pero ya no tiene el rol Profesor ni está inscrita en ella.
        RoleAssignment.objects.filter(user=self.professor).delete()
        RoleAssignment.objects.create(user=self.professor, role=Role.STUDENT)
        self.client.force_login(self.professor)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)
        self.assertEqual(self.client.get(file_url(self.material)).status_code, 404)
        self.assertEqual(self.post(upload('clase.pdf')).status_code, 403)

    def test_si_ademas_esta_inscrita_la_ve_como_alumna(self):
        RoleAssignment.objects.filter(user=self.professor).delete()
        RoleAssignment.objects.create(user=self.professor, role=Role.STUDENT)
        Enrollment.objects.create(section=self.section, student=self.professor)
        self.client.force_login(self.professor)

        data = self.client.get(section_url(self.section)).json()

        self.assertEqual(data['viewer'], 'student')
        self.assertIs(data['can_upload'], False)
        self.assertNotIn('uploaded_by', data['materials'][0])

    def test_una_cuenta_con_varios_roles_entra_a_cada_seccion_segun_lo_que_es_en_ella(self):
        RoleAssignment.objects.create(user=self.student, role=Role.PROFESSOR)
        own = create_section(self.prueba, number=2, professor=self.student)

        self.assertEqual(self.client.get(section_url(own)).json()['viewer'], 'staff')
        self.assertEqual(self.client.get(section_url(self.section)).json()['viewer'], 'student')
        # Donde es alumna no publica, aunque tenga el rol Profesor.
        self.assertEqual(self.post(upload('clase.pdf')).status_code, 404)


class MaterialAdminTests(MaterialsTestCase):
    def setUp(self):
        super().setUp()
        self.material = create_material(self.section, self.professor)
        self.client.force_login(User.objects.create_superuser('admin@example.com', 'clave-segura-123'))

    def test_lista_el_material(self):
        response = self.client.get('/admin/materials/material/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'guia.pdf')

    def test_muestra_el_detalle_sin_el_contenido_y_sin_poder_cambiarlo(self):
        response = self.client.get(f'/admin/materials/material/{self.material.pk}/change/')

        self.assertEqual(response.status_code, 200)
        self.assertNotContains(response, 'name="content"')
        self.assertNotContains(response, 'name="name"')

    def test_no_permite_agregar_material(self):
        self.assertEqual(self.client.get('/admin/materials/material/add/').status_code, 403)
