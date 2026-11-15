from datetime import date, timedelta
from itertools import count

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from academics.models import AcademicPeriod, Course, Enrollment, Section, SectionSupportStaffMember, TeachingStaffMember
from accounts.models import Role, RoleAssignment, User
from institutions.models import University
from organization.models import Faculty, Program
from user_management.models import UserProfile

from .models import Announcement

MESSAGE = {'title': 'Cambio de sala', 'body': 'La clase se realizará en otra sala.'}

_ruts = count(10000000)


def create_user(name, role, university=None):
    # Como lo deja E1-25 (registrar usuario): con su rol y, si es de una universidad, con perfil,
    # que da el nombre del autor de cada anuncio. El RUT no se repite dentro de la universidad.
    domain = university.domain if university else 'example.com'
    user = User.objects.create_user(f'{name}@{domain}', university=university)
    RoleAssignment.objects.create(user=user, role=role)
    if university is not None:
        UserProfile.objects.create(
            user=user, full_name=name.title(), nationality='Chilena', rut=f'{next(_ruts)}-1', address='Calle 1',
        )
    return user


def author_data(user):
    return {'id': user.pk, 'email': user.email, 'full_name': user.profile.full_name}


def create_section(university, professor):
    faculty = Faculty.objects.create(university=university, name='Facultad de Ingeniería')
    program = Program.objects.create(faculty=faculty, name='Computación')
    course = Course.objects.create(program=program, code='ICC4204', name='Ingeniería de Software')
    period = AcademicPeriod.objects.create(
        university=university, year=2026, term=AcademicPeriod.Term.SECOND,
        start_date=date(2026, 8, 3), grades_deadline=date(2026, 12, 4), end_date=date(2026, 12, 11),
    )
    return Section.objects.create(course=course, academic_period=period, number=1, capacity=30, professor=professor)


class AnnouncementTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        other = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        cls.professor = create_user('profesor', Role.PROFESSOR, cls.university)
        cls.replacement = create_user('reemplazo', Role.PROFESSOR, cls.university)
        cls.student = create_user('alumno', Role.STUDENT, cls.university)
        cls.assistant = create_user('ayudante', Role.TEACHING_ASSISTANT, cls.university)
        cls.grader = create_user('corrector', Role.GRADER, cls.university)
        cls.superadmin = create_user('admin', Role.SUPERADMIN)
        cls.section = create_section(cls.university, cls.professor)
        cls.foreign_section = create_section(other, create_user('profesor', Role.PROFESSOR, other))
        cls.other_section = Section.objects.create(
            course=cls.section.course, academic_period=cls.section.academic_period,
            number=2, capacity=30, professor=cls.replacement,
        )
        cls.enrollment = Enrollment.objects.create(section=cls.section, student=cls.student)
        for user, role in [
            (cls.assistant, SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT),
            (cls.grader, SectionSupportStaffMember.SupportRole.GRADER),
        ]:
            SectionSupportStaffMember.objects.create(section=cls.section, user=user, role=role)

    def setUp(self):
        self.url = reverse('section-announcements', args=[self.section.pk])

    def publish(self, data=None, url=None):
        return self.client.post(url or self.url, MESSAGE if data is None else data, content_type='application/json')

    def test_publicar_asigna_seccion_autor_y_fecha_en_el_servidor(self):
        self.client.force_login(self.professor)
        before = timezone.now()
        response = self.publish({
            **MESSAGE, 'author': self.replacement.pk, 'section': self.other_section.pk,
            'created_at': '2026-01-01T00:00:00Z', 'recipient': self.student.pk,
        })

        self.assertEqual(response.status_code, 201, response.json())
        announcement = Announcement.objects.get()
        self.assertEqual(announcement.section, self.section)
        self.assertEqual(announcement.author, self.professor)
        self.assertIsNone(announcement.updated_at)
        self.assertLessEqual(before, announcement.created_at)
        self.assertLessEqual(announcement.created_at, timezone.now())
        data = response.json()
        self.assertEqual(parse_datetime(data.pop('created_at')), announcement.created_at)
        self.assertEqual(data, {
            'id': announcement.pk, 'section': self.section.pk, 'author': author_data(self.professor), **MESSAGE,
        })

    def test_rechazar_campos_ausentes_en_blanco_o_demasiado_largos(self):
        self.client.force_login(self.professor)
        for data in ({}, {'title': '  ', 'body': '\n '}, {'title': 'x' * 151, 'body': 'x' * 5001}):
            with self.subTest(data_length=len(str(data))):
                response = self.publish(data)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(set(response.json()), {'title', 'body'})
        self.assertFalse(Announcement.objects.exists())
        self.assertEqual(self.publish({'title': 'x' * 150, 'body': 'x' * 5000}).status_code, 201)

    def test_profesor_no_accede_a_otra_seccion_de_su_universidad(self):
        self.client.force_login(self.replacement)
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.publish().status_code, 404)

    def test_aislar_otra_universidad_aun_con_asignacion_o_inscripcion_inconsistente(self):
        Section.objects.filter(pk=self.foreign_section.pk).update(professor=self.professor)
        Enrollment.objects.create(section=self.foreign_section, student=self.student)
        url = reverse('section-announcements', args=[self.foreign_section.pk])
        self.client.force_login(self.professor)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.publish(url=url).status_code, 404)
        self.client.force_login(self.student)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_asignacion_sin_rol_profesor_ni_inscripcion_no_da_acceso(self):
        RoleAssignment.objects.filter(user=self.professor, role=Role.PROFESSOR).delete()
        RoleAssignment.objects.create(user=self.professor, role=Role.STUDENT)
        self.client.force_login(self.professor)

        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.publish().status_code, 403)
        self.assertFalse(Announcement.objects.exists())

    def test_solo_puede_publicar_el_profesor(self):
        for user in (self.student, self.assistant, self.grader, self.superadmin):
            with self.subTest(user=user):
                self.client.force_login(user)
                self.assertEqual(self.publish().status_code, 403)
        self.assertFalse(Announcement.objects.exists())

    def test_no_dar_lectura_a_roles_de_apoyo_superadmin_o_usuario_anonimo(self):
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.publish().status_code, 403)
        for user in (self.assistant, self.grader, self.superadmin):
            with self.subTest(user=user):
                self.client.force_login(user)
                self.assertEqual(self.client.get(self.url).status_code, 403)

    def test_rol_superadmin_no_obtiene_acceso_aun_con_rol_y_asignacion_de_profesor(self):
        # Simula datos inconsistentes fuera del flujo normal de asignación de roles.
        RoleAssignment.objects.bulk_create([RoleAssignment(user=self.superadmin, role=Role.PROFESSOR)])
        Section.objects.filter(pk=self.section.pk).update(professor=self.superadmin)
        self.client.force_login(self.superadmin)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.publish().status_code, 403)

    def test_estructuras_desactivadas_bloquean_publicacion_pero_no_consulta(self):
        self.client.force_login(self.professor)
        self.assertEqual(self.publish().status_code, 201)
        course = self.section.course
        for entity in (self.section, self.section.academic_period, course, course.program, course.program.faculty):
            with self.subTest(entity=type(entity).__name__):
                type(entity).objects.filter(pk=entity.pk).update(is_active=False)
                listed = self.client.get(self.url)
                self.assertEqual(listed.status_code, 200)
                self.assertFalse(listed.json()['can_publish'])
                self.assertEqual(len(listed.json()['announcements']), 1)
                blocked = self.publish()
                self.assertEqual(blocked.status_code, 409)
                self.assertEqual(blocked.json()['detail'], listed.json()['publish_blocker'])
                type(entity).objects.filter(pk=entity.pk).update(is_active=True)
        self.assertEqual(Announcement.objects.count(), 1)

    def test_universidad_desactivada_cierra_el_acceso_de_una_sesion_existente(self):
        self.client.force_login(self.professor)
        University.objects.filter(pk=self.university.pk).update(is_active=False)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.publish().status_code, 403)

    def test_listar_seccion_fecha_orden_y_excluir_otras_secciones(self):
        self.client.force_login(self.professor)
        old, earlier_id, later_id = [self.publish().json()['id'] for _ in range(3)]
        now = timezone.now()
        Announcement.objects.filter(pk=old).update(created_at=now - timedelta(days=1))
        Announcement.objects.filter(pk__in=[earlier_id, later_id]).update(created_at=now)
        Announcement.objects.create(section=self.other_section, author=self.replacement, **MESSAGE)

        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['viewer'], 'staff')
        self.assertTrue(data['can_publish'])
        self.assertEqual(data['section']['id'], self.section.pk)
        self.assertEqual(data['section']['number'], self.section.number)
        self.assertEqual([item['id'] for item in data['announcements']], [later_id, earlier_id, old])
        self.assertEqual(parse_datetime(data['announcements'][0]['created_at']), now)
        self.assertTrue(all(item['section'] == self.section.pk for item in data['announcements']))

    def test_alumno_inscrito_ve_lo_publicado_y_pierde_acceso_al_desinscribirse(self):
        self.client.force_login(self.professor)
        announcement = self.publish().json()
        self.client.force_login(self.student)
        data = self.client.get(self.url).json()
        self.assertEqual(data['viewer'], 'student')
        self.assertFalse(data['can_publish'])
        self.assertEqual(data['announcements'], [announcement])
        self.assertEqual(data['announcements'][0]['author'], author_data(self.professor))
        unrelated = reverse('section-announcements', args=[self.other_section.pk])
        self.assertEqual(self.client.get(unrelated).status_code, 404)
        Enrollment.objects.filter(pk=self.enrollment.pk).update(is_active=False)
        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_no_listar_fila_retirada_y_conservar_el_resto(self):
        self.client.force_login(self.professor)
        kept = self.publish().json()
        removed = self.publish().json()
        # Simula una fila que ya no existe; E8-04 decidirá el mecanismo de retiro.
        Announcement.objects.filter(pk=removed['id']).delete()
        for user in (self.professor, self.student):
            self.client.force_login(user)
            self.assertEqual(self.client.get(self.url).json()['announcements'], [kept])

    def test_un_profesor_inscrito_como_alumno_no_puede_publicar_en_esa_seccion(self):
        RoleAssignment.objects.create(user=self.replacement, role=Role.STUDENT)
        Enrollment.objects.create(section=self.section, student=self.replacement)
        self.client.force_login(self.replacement)
        data = self.client.get(self.url).json()
        self.assertEqual(data['viewer'], 'student')
        self.assertFalse(data['can_publish'])
        self.assertEqual(self.publish().status_code, 404)

    def test_traspasar_seccion_transfiere_acceso_pero_conserva_autoria_y_fecha(self):
        self.client.force_login(self.professor)
        announcement = self.publish().json()
        program = self.section.course.program
        admin = User.objects.create_user('jefe@prueba.cl', university=self.university)
        RoleAssignment.objects.create(user=admin, role=Role.PROGRAM_ADMIN, program=program)
        TeachingStaffMember.objects.create(program=program, professor=self.replacement)
        self.client.force_login(admin)
        response = self.client.post(
            f'/api/academics/sections/{self.section.pk}/transfer/',
            {'professor': self.replacement.pk}, content_type='application/json',
        )
        self.assertEqual(response.status_code, 200, response.json())
        self.client.force_login(self.professor)
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.publish().status_code, 404)
        self.client.force_login(self.replacement)
        self.assertEqual(self.client.get(self.url).json()['announcements'], [announcement])
        self.assertEqual(self.publish().status_code, 201)
        self.assertEqual(Announcement.objects.get(pk=announcement['id']).author, self.professor)
        # El profesor nuevo distingue sus anuncios de los que publicó el anterior.
        listed = self.client.get(self.url).json()['announcements']
        self.assertEqual(
            [item['author'] for item in listed], [author_data(self.replacement), author_data(self.professor)],
        )

    def test_seccion_con_anuncios_no_se_puede_eliminar(self):
        self.client.force_login(self.replacement)
        url = reverse('section-announcements', args=[self.other_section.pk])
        self.assertEqual(self.publish(url=url).status_code, 201)
        Section.objects.filter(pk=self.other_section.pk).update(is_active=False)
        self.client.force_login(self.superadmin)
        response = self.client.delete(f'/api/academics/sections/{self.other_section.pk}/')
        self.assertEqual(response.status_code, 409)
        self.assertIn('datos asociados', response.json()['detail'])
        self.assertTrue(Section.objects.filter(pk=self.other_section.pk).exists())
        self.assertTrue(Announcement.objects.filter(section=self.other_section).exists())
