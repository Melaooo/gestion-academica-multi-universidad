from unittest import mock

from django.db import IntegrityError, connection, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University

from .models import Faculty, Program

FACULTIES_URL = '/api/organization/faculties/'
MY_FACULTY_URL = '/api/organization/my-faculty/'
MY_PROGRAM_URL = '/api/organization/my-program/'
PROGRAM_ADMINS_URL = '/api/organization/program-admins/'
PROGRAMS_URL = '/api/organization/programs/'
SESSION_URL = '/api/accounts/session/'
PASSWORD = 'clave-segura-123'


def faculty_url(faculty, action=''):
    return f'{FACULTIES_URL}{faculty.pk}/{action}'


def program_url(program, action=''):
    return f'{PROGRAMS_URL}{program.pk}/{action}'


class FacultyModelTests(TestCase):
    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')

    def test_el_nombre_no_se_repite_entre_activas_en_la_misma_universidad_sin_distinguir_mayusculas(self):
        Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba)

        with self.assertRaises(IntegrityError), transaction.atomic():
            Faculty.objects.create(name='FACULTAD DE INGENIERÍA', university=self.prueba)

    def test_el_nombre_de_una_facultad_desactivada_se_puede_reutilizar(self):
        Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba, is_active=False)

        Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba)

    def test_el_nombre_se_puede_repetir_entre_universidades_distintas(self):
        Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        Faculty.objects.create(name='Facultad de Ingeniería', university=otra)

    def test_get_by_natural_key_busca_solo_entre_las_activas(self):
        Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba, is_active=False)
        activa = Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba)

        encontrada = Faculty.objects.get_by_natural_key('Facultad de Ingeniería', 'prueba.cl')

        self.assertEqual(encontrada.pk, activa.pk)


class FacultyApiTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.admin = self.add_user(self.prueba)
        self.client.force_login(self.admin)

    def add_user(self, university, name='admin', role=Role.UNIVERSITY_ADMIN):
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
        RoleAssignment.objects.create(user=user, role=role)
        return user

    def add_superadmin(self):
        superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        return superadmin

    def create(self, name='Facultad de Ingeniería', university=None):
        body = {'name': name}
        if university is not None:
            body['university'] = university.pk
        return self.client.post(FACULTIES_URL, body, format='json')


class PermissionTests(FacultyApiTestCase):
    """Solo el Admin de Universidad y el SuperAdmin administran facultades."""

    def setUp(self):
        super().setUp()
        self.create()
        self.faculty = Faculty.objects.get()

    def requests(self):
        return [
            ('get', FACULTIES_URL),
            ('post', FACULTIES_URL),
            ('get', faculty_url(self.faculty)),
            ('patch', faculty_url(self.faculty)),
            ('delete', faculty_url(self.faculty)),
            ('post', faculty_url(self.faculty, 'deactivate/')),
            ('post', faculty_url(self.faculty, 'activate/')),
        ]

    def test_rechaza_sin_sesion(self):
        self.client.logout()
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_rechaza_a_un_usuario_sin_el_rol(self):
        profesor = self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)
        self.client.force_login(profesor)
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_permite_al_superadmin(self):
        self.client.force_login(self.add_superadmin())
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertNotEqual(getattr(self.client, method)(url).status_code, 403)


class CreateFacultyTests(FacultyApiTestCase):
    """E1-12 · Crear facultad."""

    def test_el_admin_crea_una_facultad_en_su_universidad(self):
        response = self.create()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['name'], 'Facultad de Ingeniería')
        self.assertTrue(response.json()['is_active'])
        faculty = Faculty.objects.get(name='Facultad de Ingeniería')
        self.assertEqual(faculty.university, self.prueba)

    def test_no_permite_un_nombre_repetido_en_la_misma_universidad(self):
        self.create()

        response = self.create()

        self.assertEqual(response.status_code, 400)
        self.assertIn('name', response.json())
        self.assertEqual(Faculty.objects.filter(university=self.prueba).count(), 1)

    def test_permite_el_mismo_nombre_en_otra_universidad(self):
        self.create()
        admin_otra = self.add_user(self.otra, name='otro-admin')
        self.client.force_login(admin_otra)

        self.assertEqual(self.create().status_code, 201)

    def test_el_admin_de_universidad_ignora_el_campo_university_del_body(self):
        response = self.create(university=self.otra)

        self.assertEqual(response.status_code, 201)
        faculty = Faculty.objects.get(name='Facultad de Ingeniería')
        self.assertEqual(faculty.university, self.prueba)
        self.assertFalse(Faculty.objects.filter(university=self.otra).exists())

    def test_informa_el_nombre_si_falta(self):
        response = self.client.post(FACULTIES_URL, {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'name'})

    def test_el_superadmin_debe_indicar_la_universidad(self):
        self.client.force_login(self.add_superadmin())

        response = self.create()

        self.assertEqual(response.status_code, 400)
        self.assertIn('university', response.json())
        self.assertFalse(Faculty.objects.exists())

    def test_el_superadmin_crea_una_facultad_en_la_universidad_indicada(self):
        self.client.force_login(self.add_superadmin())

        response = self.create(university=self.otra)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(Faculty.objects.get().university, self.otra)

    def test_el_superadmin_recibe_404_con_una_universidad_inexistente(self):
        self.client.force_login(self.add_superadmin())

        response = self.client.post(FACULTIES_URL, {'name': 'Facultad de Ingeniería', 'university': 999999}, format='json')

        self.assertEqual(response.status_code, 404)

    def test_el_superadmin_recibe_400_con_una_universidad_que_no_es_un_numero(self):
        self.client.force_login(self.add_superadmin())

        response = self.client.post(FACULTIES_URL, {'name': 'Facultad de Ingeniería', 'university': 'abc'}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertIn('university', response.json())

    def test_no_crea_en_una_universidad_desactivada(self):
        self.client.force_login(self.add_superadmin())
        self.otra.is_active = False
        self.otra.save()

        response = self.create(university=self.otra)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertFalse(Faculty.objects.exists())


class ListFacultiesTests(FacultyApiTestCase):
    """E1-13 · Consultar facultades."""

    def test_muestra_el_nombre_y_el_estado_de_cada_facultad(self):
        self.create()

        response = self.client.get(FACULTIES_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [{key: f[key] for key in ('name', 'is_active')} for f in response.json()],
            [{'name': 'Facultad de Ingeniería', 'is_active': True}],
        )

    def test_no_incluye_facultades_de_otra_universidad(self):
        self.create()
        admin_otra = self.add_user(self.otra, name='otro-admin')
        self.client.force_login(admin_otra)
        self.create(name='Facultad de Ciencias')

        response = self.client.get(FACULTIES_URL)

        self.assertEqual([f['name'] for f in response.json()], ['Facultad de Ciencias'])

    def test_muestra_las_desactivadas_junto_a_las_activas(self):
        self.create(name='Activa')
        self.create(name='Desactivada')
        Faculty.objects.filter(name='Desactivada').update(is_active=False)

        response = self.client.get(FACULTIES_URL)

        self.assertEqual(
            {(f['name'], f['is_active']) for f in response.json()},
            {('Activa', True), ('Desactivada', False)},
        )

    def test_el_superadmin_ve_facultades_de_todas_las_universidades(self):
        self.create()
        admin_otra = self.add_user(self.otra, name='otro-admin')
        self.client.force_login(admin_otra)
        self.create(name='Facultad de Ciencias')
        self.client.force_login(self.add_superadmin())

        response = self.client.get(FACULTIES_URL)

        self.assertEqual({f['name'] for f in response.json()}, {'Facultad de Ingeniería', 'Facultad de Ciencias'})


class FacultyDetailTests(FacultyApiTestCase):
    def setUp(self):
        super().setUp()
        self.create()
        self.faculty = Faculty.objects.get()

    def test_muestra_los_datos_de_la_facultad(self):
        response = self.client.get(faculty_url(self.faculty))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                'id': self.faculty.pk,
                'name': 'Facultad de Ingeniería',
                'is_active': True,
                'university': {'id': self.prueba.pk, 'name': 'Universidad de Prueba'},
            },
        )

    def test_responde_404_si_no_existe(self):
        self.assertEqual(self.client.get(f'{FACULTIES_URL}999999/').status_code, 404)

    def test_responde_404_con_la_facultad_de_otra_universidad(self):
        admin_otra = self.add_user(self.otra, name='otro-admin')
        self.client.force_login(admin_otra)

        self.assertEqual(self.client.get(faculty_url(self.faculty)).status_code, 404)

    def test_el_superadmin_puede_ver_la_facultad_de_cualquier_universidad(self):
        self.client.force_login(self.add_superadmin())

        self.assertEqual(self.client.get(faculty_url(self.faculty)).status_code, 200)


class EditFacultyTests(FacultyApiTestCase):
    """E1-14 · Editar facultad."""

    def setUp(self):
        super().setUp()
        self.create()
        self.faculty = Faculty.objects.get()

    def edit(self, name='Facultad de Ciencias', faculty=None):
        return self.client.patch(faculty_url(faculty or self.faculty), {'name': name}, format='json')

    def test_edita_el_nombre_de_la_facultad(self):
        response = self.edit()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['name'], 'Facultad de Ciencias')
        self.faculty.refresh_from_db()
        self.assertEqual(self.faculty.name, 'Facultad de Ciencias')

    def test_la_consulta_posterior_muestra_el_nombre_actualizado(self):
        self.edit()

        response = self.client.get(faculty_url(self.faculty))

        self.assertEqual(response.json()['name'], 'Facultad de Ciencias')

    def test_no_cambia_la_universidad_aunque_se_envie_otra(self):
        self.client.patch(
            faculty_url(self.faculty), {'name': 'Facultad de Ciencias', 'university': self.otra.pk}, format='json'
        )

        self.faculty.refresh_from_db()
        self.assertEqual(self.faculty.university, self.prueba)

    def test_no_permite_un_nombre_ya_usado_por_otra_facultad_activa(self):
        self.create(name='Facultad de Ciencias')

        response = self.edit(name='Facultad de Ciencias')

        self.assertEqual(response.status_code, 400)
        self.faculty.refresh_from_db()
        self.assertEqual(self.faculty.name, 'Facultad de Ingeniería')

    def test_permite_conservar_el_mismo_nombre(self):
        response = self.edit(name='Facultad de Ingeniería')

        self.assertEqual(response.status_code, 200)

    def test_no_permite_editar_una_facultad_desactivada(self):
        self.faculty.is_active = False
        self.faculty.save()

        response = self.edit()

        self.assertEqual(response.status_code, 409)
        self.faculty.refresh_from_db()
        self.assertEqual(self.faculty.name, 'Facultad de Ingeniería')

    def test_responde_404_con_la_facultad_de_otra_universidad(self):
        admin_otra = self.add_user(self.otra, name='otro-admin')
        self.client.force_login(admin_otra)

        response = self.edit(faculty=self.faculty)

        self.assertEqual(response.status_code, 404)
        self.faculty.refresh_from_db()
        self.assertEqual(self.faculty.name, 'Facultad de Ingeniería')

    def test_el_superadmin_puede_editar_la_facultad_de_cualquier_universidad(self):
        self.client.force_login(self.add_superadmin())

        response = self.edit()

        self.assertEqual(response.status_code, 200)

    def test_no_edita_una_facultad_de_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()
        self.client.force_login(self.add_superadmin())

        response = self.edit()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.faculty.refresh_from_db()
        self.assertEqual(self.faculty.name, 'Facultad de Ingeniería')


class DeactivateFacultyTests(FacultyApiTestCase):
    """E1-15 · Desactivar facultad."""

    def setUp(self):
        super().setUp()
        self.create()
        self.faculty = Faculty.objects.get()

    def deactivate(self, faculty=None):
        return self.client.post(faculty_url(faculty or self.faculty, 'deactivate/'))

    def test_desactiva_la_facultad(self):
        response = self.deactivate()

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.assertFalse(Faculty.objects.get(pk=self.faculty.pk).is_active)

    def test_no_modifica_otras_facultades(self):
        self.create(name='Facultad de Ciencias')
        otra_facultad = Faculty.objects.get(name='Facultad de Ciencias')

        self.deactivate()

        self.assertTrue(Faculty.objects.get(pk=otra_facultad.pk).is_active)

    def test_no_afecta_facultades_de_otra_universidad(self):
        ajena = Faculty.objects.create(name='Facultad Ajena', university=self.otra)

        self.deactivate()

        self.assertTrue(Faculty.objects.get(pk=ajena.pk).is_active)

    def test_responde_404_con_la_facultad_de_otra_universidad(self):
        admin_otra = self.add_user(self.otra, name='otro-admin')
        self.client.force_login(admin_otra)

        response = self.deactivate()

        self.assertEqual(response.status_code, 404)
        self.assertTrue(Faculty.objects.get(pk=self.faculty.pk).is_active)

    def test_el_superadmin_puede_desactivar_la_facultad_de_cualquier_universidad(self):
        self.client.force_login(self.add_superadmin())

        self.assertEqual(self.deactivate().status_code, 200)


class ActivateFacultyTests(FacultyApiTestCase):
    def setUp(self):
        super().setUp()
        self.create()
        self.faculty = Faculty.objects.get()
        self.faculty.is_active = False
        self.faculty.save()

    def activate(self, faculty=None):
        return self.client.post(faculty_url(faculty or self.faculty, 'activate/'))

    def test_reactiva_la_facultad(self):
        response = self.activate()

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.assertTrue(Faculty.objects.get(pk=self.faculty.pk).is_active)

    def test_no_reactiva_si_ya_hay_otra_activa_con_el_mismo_nombre(self):
        self.create(name='Facultad de Ingeniería')

        response = self.activate()

        self.assertEqual(response.status_code, 409)
        self.assertFalse(Faculty.objects.get(pk=self.faculty.pk).is_active)

    def test_responde_404_con_la_facultad_de_otra_universidad(self):
        admin_otra = self.add_user(self.otra, name='otro-admin')
        self.client.force_login(admin_otra)

        response = self.activate()

        self.assertEqual(response.status_code, 404)
        self.assertFalse(Faculty.objects.get(pk=self.faculty.pk).is_active)

    def test_el_superadmin_puede_reactivar_la_facultad_de_cualquier_universidad(self):
        self.client.force_login(self.add_superadmin())

        self.assertEqual(self.activate().status_code, 200)

    def test_no_reactiva_una_facultad_de_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()
        self.client.force_login(self.add_superadmin())

        response = self.activate()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertFalse(Faculty.objects.get(pk=self.faculty.pk).is_active)


class DeleteFacultyTests(FacultyApiTestCase):
    """E1-15 · Eliminar facultad."""

    def setUp(self):
        super().setUp()
        self.create()
        self.faculty = Faculty.objects.get()
        self.faculty.is_active = False
        self.faculty.save()

    def delete(self, faculty=None):
        return self.client.delete(faculty_url(faculty or self.faculty))

    def test_elimina_una_facultad_desactivada(self):
        response = self.delete()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Faculty.objects.filter(pk=self.faculty.pk).exists())

    def test_no_elimina_una_facultad_activa(self):
        self.faculty.is_active = True
        self.faculty.save()

        response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Primero hay que desactivar la facultad.'})
        self.assertTrue(Faculty.objects.filter(pk=self.faculty.pk).exists())

    def test_no_afecta_facultades_de_otra_universidad(self):
        ajena = Faculty.objects.create(name='Facultad Ajena', university=self.otra, is_active=False)

        self.delete()

        self.assertTrue(Faculty.objects.filter(pk=ajena.pk).exists())

    def test_responde_404_con_la_facultad_de_otra_universidad(self):
        admin_otra = self.add_user(self.otra, name='otro-admin')
        self.client.force_login(admin_otra)

        response = self.delete()

        self.assertEqual(response.status_code, 404)
        self.assertTrue(Faculty.objects.filter(pk=self.faculty.pk).exists())

    def test_no_elimina_una_facultad_que_otra_app_protege(self):
        with mock.patch.object(Faculty, 'delete', side_effect=ProtectedError('protegida', set())):
            response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La facultad tiene datos asociados; no se puede eliminar.'})

    def test_el_superadmin_puede_eliminar_la_facultad_de_cualquier_universidad(self):
        self.client.force_login(self.add_superadmin())

        self.assertEqual(self.delete().status_code, 204)


class FacultyAdminApiTestCase(FacultyApiTestCase):
    """Base de E1-20: una facultad de la universidad de prueba y una de otra universidad."""

    def setUp(self):
        super().setUp()
        self.faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba)
        self.other_faculty = Faculty.objects.create(name='Facultad de Derecho', university=self.otra)

    def register(self, faculty=None, email='Decano@Prueba.cl', password=PASSWORD):
        return self.client.post(
            faculty_url(faculty or self.faculty, 'admins/'),
            {'email': email, 'password': password},
            format='json',
        )

    def add_faculty_admin(self, faculty, name='decano'):
        user = User.objects.create_user(f'{name}@{faculty.university.domain}', PASSWORD, university=faculty.university)
        RoleAssignment.objects.create(user=user, role=Role.FACULTY_ADMIN, faculty=faculty)
        return user


class RegisterFacultyAdminTests(FacultyAdminApiTestCase):
    """E1-20 · Registrar Admin de Facultad."""

    # Criterio 1: el Admin de Universidad puede registrar un Admin de Facultad para una facultad de su universidad.
    def test_registra_un_admin_de_facultad_para_una_facultad_de_su_universidad(self):
        response = self.register()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(set(response.json()), {'id', 'email', 'is_active'})
        self.assertEqual(response.json()['email'], 'decano@prueba.cl')
        self.assertTrue(response.json()['is_active'])
        self.assertTrue(User.objects.get(email='decano@prueba.cl').has_role(Role.FACULTY_ADMIN))

    def test_la_respuesta_no_incluye_la_contrasena(self):
        response = self.register()

        self.assertNotIn('password', response.json())
        self.assertNotIn(PASSWORD, response.content.decode())

    def test_permite_varios_admins_en_la_misma_facultad(self):
        self.register()

        self.assertEqual(self.register(email='subdecano@prueba.cl').status_code, 201)

    def test_permite_un_admin_de_facultad_por_cada_facultad(self):
        otra_facultad = Faculty.objects.create(name='Facultad de Medicina', university=self.prueba)

        self.assertEqual(self.register().status_code, 201)
        self.assertEqual(self.register(faculty=otra_facultad, email='medico@prueba.cl').status_code, 201)

    # Criterio 2: la cuenta queda asociada a la facultad seleccionada y a la universidad correspondiente.
    def test_la_cuenta_queda_asociada_a_la_facultad_seleccionada_y_a_su_universidad(self):
        otra_facultad = Faculty.objects.create(name='Facultad de Medicina', university=self.prueba)

        self.register()

        user = User.objects.get(email='decano@prueba.cl')
        self.assertEqual(user.university, self.prueba)
        assignment = user.role_assignments.get()
        self.assertEqual(assignment.role, Role.FACULTY_ADMIN)
        self.assertEqual(assignment.faculty, self.faculty)
        self.assertFalse(RoleAssignment.objects.filter(faculty=otra_facultad).exists())

    def test_la_cuenta_no_queda_en_otra_universidad(self):
        self.register()

        self.assertFalse(User.objects.filter(university=self.otra).exists())

    # Validaciones del registro.
    def test_el_correo_debe_ser_del_dominio_de_la_universidad(self):
        response = self.register(email='decano@otra.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'email': ['El correo debe ser del dominio prueba.cl.']})
        self.assertFalse(User.objects.filter(email='decano@otra.cl').exists())

    def test_no_permite_un_correo_que_ya_tiene_cuenta(self):
        self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)

        response = self.register(email='profesor@prueba.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'email': ['Ya existe una cuenta con este correo.']})
        self.assertFalse(User.objects.get(email='profesor@prueba.cl').has_role(Role.FACULTY_ADMIN))

    def test_rechaza_una_contrasena_debil_sin_crear_nada(self):
        response = self.register(password='1234')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'password'})
        self.assertFalse(User.objects.filter(email='decano@prueba.cl').exists())
        self.assertFalse(RoleAssignment.objects.filter(role=Role.FACULTY_ADMIN).exists())

    def test_informa_los_datos_que_faltan(self):
        response = self.client.post(faculty_url(self.faculty, 'admins/'), {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'email', 'password'})

    def test_no_registra_en_una_facultad_desactivada(self):
        self.faculty.is_active = False
        self.faculty.save()

        response = self.register()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La facultad está desactivada.'})
        self.assertFalse(User.objects.filter(email='decano@prueba.cl').exists())

    def test_no_registra_en_una_facultad_de_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()
        self.client.force_login(self.add_superadmin())

        response = self.register()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertFalse(User.objects.filter(email='decano@prueba.cl').exists())

    def test_el_superadmin_puede_registrar_un_admin_de_facultad_en_cualquier_universidad(self):
        self.client.force_login(self.add_superadmin())

        response = self.register(faculty=self.other_faculty, email='decano@otra.cl')

        self.assertEqual(response.status_code, 201)
        self.assertTrue(User.objects.get(email='decano@otra.cl').has_role(Role.FACULTY_ADMIN))

    def test_responde_404_si_la_facultad_no_existe(self):
        response = self.client.post(f'{FACULTIES_URL}999999/admins/', {'email': 'a@prueba.cl', 'password': PASSWORD})

        self.assertEqual(response.status_code, 404)

    def test_una_facultad_con_admin_no_se_puede_eliminar(self):
        self.register()
        self.faculty.is_active = False
        self.faculty.save()

        response = self.client.delete(faculty_url(self.faculty))

        self.assertEqual(response.status_code, 409)
        self.assertTrue(Faculty.objects.filter(pk=self.faculty.pk).exists())


class RegisterFacultyAdminScopeTests(FacultyAdminApiTestCase):
    """El registro es solo del Admin de Universidad, y solo para facultades de su universidad."""

    def test_no_registra_en_una_facultad_de_otra_universidad(self):
        response = self.register(faculty=self.other_faculty, email='decano@otra.cl')

        self.assertEqual(response.status_code, 404)
        self.assertFalse(User.objects.filter(email='decano@otra.cl').exists())
        self.assertFalse(RoleAssignment.objects.filter(role=Role.FACULTY_ADMIN).exists())

    def test_el_admin_de_otra_universidad_no_registra_en_esta_facultad(self):
        self.client.force_login(self.add_user(self.otra, name='admin'))

        response = self.register(email='decano@prueba.cl')

        self.assertEqual(response.status_code, 404)
        self.assertFalse(User.objects.filter(email='decano@prueba.cl').exists())

    def test_rechaza_sin_sesion(self):
        self.client.logout()

        self.assertIn(self.register().status_code, (401, 403))
        self.assertFalse(RoleAssignment.objects.filter(role=Role.FACULTY_ADMIN).exists())

    def test_rechaza_a_los_demas_roles(self):
        for role in [Role.PROFESSOR, Role.STUDENT, Role.TEACHING_ASSISTANT, Role.GRADER]:
            with self.subTest(role=role):
                self.client.force_login(self.add_user(self.prueba, name=role, role=role))

                self.assertEqual(self.register(email=f'x-{role}@prueba.cl').status_code, 403)

        self.assertFalse(RoleAssignment.objects.filter(role=Role.FACULTY_ADMIN).exists())

    def test_un_admin_de_facultad_no_registra_otros_admins(self):
        self.client.force_login(self.add_faculty_admin(self.faculty))

        response = self.register(email='otro@prueba.cl')

        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.filter(email='otro@prueba.cl').exists())


class FacultyAdminAccessTests(FacultyAdminApiTestCase):
    """E1-20: el Admin de Facultad solo accede a su facultad."""

    def setUp(self):
        super().setUp()
        self.other_in_university = Faculty.objects.create(name='Facultad de Medicina', university=self.prueba)
        self.dean = self.add_faculty_admin(self.faculty)
        self.client.force_login(self.dean)

    # Criterio 3: no obtiene acceso administrativo a facultades fuera de su alcance.
    def test_no_administra_las_facultades_de_la_universidad(self):
        for faculty in [self.faculty, self.other_in_university, self.other_faculty]:
            for method, url in [
                ('get', faculty_url(faculty)),
                ('patch', faculty_url(faculty)),
                ('delete', faculty_url(faculty)),
                ('post', faculty_url(faculty, 'deactivate/')),
                ('post', faculty_url(faculty, 'activate/')),
            ]:
                with self.subTest(method=method, url=url):
                    self.assertEqual(getattr(self.client, method)(url, {'name': 'Hackeada'}, format='json').status_code, 403)

        self.assertEqual(self.client.get(FACULTIES_URL).status_code, 403)
        self.assertEqual(self.create().status_code, 403)
        self.assertEqual(set(Faculty.objects.values_list('name', flat=True)), {
            'Facultad de Ingeniería', 'Facultad de Medicina', 'Facultad de Derecho',
        })

    def test_no_ve_ni_registra_admins_en_ninguna_facultad(self):
        for faculty in [self.faculty, self.other_in_university, self.other_faculty]:
            with self.subTest(faculty=faculty.name):
                self.assertEqual(self.register(faculty=faculty, email='nuevo@prueba.cl').status_code, 403)

    def test_un_admin_de_otra_facultad_tampoco_obtiene_acceso(self):
        self.client.force_login(self.add_faculty_admin(self.other_in_university, name='medico'))

        self.assertEqual(self.client.get(faculty_url(self.faculty)).status_code, 403)
        self.assertEqual(self.client.get(MY_FACULTY_URL).json()['name'], 'Facultad de Medicina')

    # Criterio 4: el administrador registrado puede autenticarse y acceder a las funciones de su facultad.
    def test_ve_su_facultad(self):
        response = self.client.get(MY_FACULTY_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                'id': self.faculty.pk,
                'name': 'Facultad de Ingeniería',
                'is_active': True,
                'university': {'id': self.prueba.pk, 'name': 'Universidad de Prueba'},
            },
        )

    def test_el_admin_registrado_inicia_sesion_y_accede_a_su_facultad(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.register(email='subdecano@prueba.cl').status_code, 201)

        dean_client = APIClient(enforce_csrf_checks=True)
        session = dean_client.get('/api/accounts/session/')
        login = dean_client.post(
            '/api/accounts/login/',
            {'email': 'subdecano@prueba.cl', 'password': PASSWORD},
            format='json',
            HTTP_X_CSRFTOKEN=dean_client.cookies['csrftoken'].value,
        )

        self.assertEqual(session.status_code, 200)
        self.assertEqual(login.status_code, 200)
        user = login.json()['user']
        self.assertEqual(user['roles'], [Role.FACULTY_ADMIN])
        self.assertEqual(user['university']['id'], self.prueba.pk)
        self.assertEqual(user['faculty'], {'id': self.faculty.pk, 'name': 'Facultad de Ingeniería'})
        response = dean_client.get(MY_FACULTY_URL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], self.faculty.pk)

    def test_pierde_el_acceso_si_se_desactiva_su_cuenta(self):
        self.dean.is_active = False
        self.dean.save()

        self.assertEqual(APIClient().login(email='decano@prueba.cl', password=PASSWORD), False)

    def test_solo_el_admin_de_facultad_usa_my_faculty(self):
        for user in [self.admin, self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.client.get(MY_FACULTY_URL).status_code, 403)

        self.client.logout()
        self.assertIn(self.client.get(MY_FACULTY_URL).status_code, (401, 403))


class DeactivatedFacultyAccessTests(FacultyAdminApiTestCase):
    """
    Al desactivar una facultad, su Admin de Facultad pierde el acceso a my_faculty de
    inmediato, pero conserva la sesión y sus demás roles (el chequeo vive en
    IsFacultyAdmin, no en la autenticación de accounts).
    """

    def setUp(self):
        super().setUp()
        self.dean = self.add_faculty_admin(self.faculty)

    def test_pierde_my_faculty_al_desactivarse_su_facultad(self):
        dean_client = APIClient()
        dean_client.force_login(self.dean)
        self.assertEqual(dean_client.get(MY_FACULTY_URL).status_code, 200)

        self.client.post(faculty_url(self.faculty, 'deactivate/'))

        response = dean_client.get(MY_FACULTY_URL)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {'detail': 'Tu facultad está desactivada.'})

    def test_conserva_la_sesion_aunque_pierda_my_faculty(self):
        dean_client = APIClient()
        dean_client.force_login(self.dean)

        self.client.post(faculty_url(self.faculty, 'deactivate/'))

        self.assertTrue(dean_client.get(SESSION_URL).json()['authenticated'])

    def test_conserva_sus_otros_roles(self):
        RoleAssignment.objects.create(user=self.dean, role=Role.PROFESSOR)
        dean_client = APIClient()
        dean_client.force_login(self.dean)

        self.client.post(faculty_url(self.faculty, 'deactivate/'))

        roles = dean_client.get(SESSION_URL).json()['user']['roles']
        self.assertIn(Role.PROFESSOR, roles)

    def test_recupera_my_faculty_al_reactivar_la_facultad(self):
        dean_client = APIClient()
        dean_client.force_login(self.dean)
        self.client.post(faculty_url(self.faculty, 'deactivate/'))

        self.client.post(faculty_url(self.faculty, 'activate/'))

        self.assertEqual(dean_client.get(MY_FACULTY_URL).status_code, 200)

    def test_no_afecta_a_otra_facultad(self):
        otro = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        otro_client = APIClient()
        otro_client.force_login(otro)

        self.client.post(faculty_url(self.faculty, 'deactivate/'))

        self.assertEqual(otro_client.get(MY_FACULTY_URL).status_code, 200)


class ProgramModelTests(TestCase):
    def setUp(self):
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba)

    def test_el_nombre_no_se_repite_entre_activas_en_la_misma_facultad_sin_distinguir_mayusculas(self):
        Program.objects.create(name='Ingeniería Civil', faculty=self.faculty)

        with self.assertRaises(IntegrityError), transaction.atomic():
            Program.objects.create(name='INGENIERÍA CIVIL', faculty=self.faculty)

    def test_el_nombre_de_una_carrera_desactivada_se_puede_reutilizar(self):
        Program.objects.create(name='Ingeniería Civil', faculty=self.faculty, is_active=False)

        Program.objects.create(name='Ingeniería Civil', faculty=self.faculty)

    def test_el_nombre_se_puede_repetir_entre_facultades_distintas(self):
        Program.objects.create(name='Ingeniería Civil', faculty=self.faculty)
        otra = Faculty.objects.create(name='Facultad de Medicina', university=self.prueba)

        Program.objects.create(name='Ingeniería Civil', faculty=otra)

    def test_get_by_natural_key_busca_solo_entre_las_activas(self):
        Program.objects.create(name='Ingeniería Civil', faculty=self.faculty, is_active=False)
        activa = Program.objects.create(name='Ingeniería Civil', faculty=self.faculty)

        encontrada = Program.objects.get_by_natural_key('Ingeniería Civil', 'Facultad de Ingeniería', 'prueba.cl')

        self.assertEqual(encontrada.pk, activa.pk)

    def test_get_by_natural_key_busca_la_facultad_solo_entre_las_activas(self):
        # Una facultad desactivada libera su nombre: puede haber otra activa con el
        # mismo nombre, cada una con su propia carrera activa del mismo nombre.
        antigua = Faculty.objects.create(name='Facultad de Ingeniería', university=self.prueba, is_active=False)
        Program.objects.create(name='Ingeniería Civil', faculty=antigua)
        activa = Program.objects.create(name='Ingeniería Civil', faculty=self.faculty)

        encontrada = Program.objects.get_by_natural_key('Ingeniería Civil', 'Facultad de Ingeniería', 'prueba.cl')

        self.assertEqual(encontrada.pk, activa.pk)


class ProgramApiTestCase(FacultyAdminApiTestCase):
    """Base de E1-16 a E1-19: una facultad con su Admin de Facultad, logueado por defecto."""

    def setUp(self):
        super().setUp()
        self.dean = self.add_faculty_admin(self.faculty)
        self.client.force_login(self.dean)

    def create(self, name='Ingeniería Civil', faculty=None):
        body = {'name': name}
        if faculty is not None:
            body['faculty'] = faculty.pk
        return self.client.post(PROGRAMS_URL, body, format='json')


class ProgramPermissionTests(ProgramApiTestCase):
    """El Admin de Facultad, el Admin de Universidad y el SuperAdmin administran carreras."""

    def setUp(self):
        super().setUp()
        self.create()
        self.program = Program.objects.get()

    def requests(self):
        return [
            ('get', PROGRAMS_URL),
            ('post', PROGRAMS_URL),
            ('get', program_url(self.program)),
            ('patch', program_url(self.program)),
            ('delete', program_url(self.program)),
            ('post', program_url(self.program, 'deactivate/')),
            ('post', program_url(self.program, 'activate/')),
        ]

    def test_rechaza_sin_sesion(self):
        self.client.logout()
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_rechaza_a_un_usuario_sin_el_rol(self):
        self.client.force_login(self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR))
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_permite_al_admin_de_universidad(self):
        self.client.force_login(self.admin)
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertNotEqual(getattr(self.client, method)(url).status_code, 403)

    def test_permite_al_superadmin(self):
        self.client.force_login(self.add_superadmin())
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertNotEqual(getattr(self.client, method)(url).status_code, 403)


class DeactivatedFacultyProgramAccessTests(ProgramPermissionTests):
    """
    Con la facultad desactivada, el Admin de Facultad pierde las carreras por
    completo (CanManagePrograms), igual que pierde my_faculty (E1-20): ya no
    puede ni listarlas, verlas, desactivarlas o eliminarlas por la API, aunque
    antes esas operaciones no revisaban la facultad. El Admin de Universidad y
    el SuperAdmin conservan el acceso, lo prueban los tests heredados.
    """

    def setUp(self):
        super().setUp()
        self.faculty.is_active = False
        self.faculty.save()

    def test_el_admin_de_facultad_pierde_el_acceso_a_las_carreras(self):
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                response = getattr(self.client, method)(url)
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.json(), {'detail': 'Tu facultad está desactivada.'})


class CreateProgramTests(ProgramApiTestCase):
    """E1-16 · Crear carrera."""

    def test_el_admin_de_facultad_crea_una_carrera_en_su_facultad(self):
        response = self.create()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['name'], 'Ingeniería Civil')
        self.assertTrue(response.json()['is_active'])
        program = Program.objects.get()
        self.assertEqual(program.faculty, self.faculty)

    def test_el_admin_de_facultad_ignora_el_campo_faculty_del_body(self):
        response = self.create(faculty=self.other_faculty)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(Program.objects.get().faculty, self.faculty)

    def test_no_permite_un_nombre_repetido_en_la_misma_facultad(self):
        self.create()

        response = self.create()

        self.assertEqual(response.status_code, 400)
        self.assertIn('name', response.json())
        self.assertEqual(Program.objects.count(), 1)

    def test_permite_el_mismo_nombre_en_otra_facultad(self):
        self.create()
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)

        self.assertEqual(self.create().status_code, 201)

    def test_no_crea_en_una_facultad_desactivada(self):
        # Con su propia facultad desactivada, el Admin de Facultad ya ni siquiera pasa el
        # permiso (DeactivatedFacultyProgramAccessTests); este 409 es para quien la indica
        # por el campo `faculty`, sin que sea la suya.
        self.faculty.is_active = False
        self.faculty.save()
        self.client.force_login(self.admin)

        response = self.create(faculty=self.faculty)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La facultad está desactivada.'})
        self.assertFalse(Program.objects.exists())

    def test_no_crea_en_una_facultad_de_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()
        self.client.force_login(self.add_superadmin())

        response = self.create(faculty=self.faculty)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertFalse(Program.objects.exists())

    def test_informa_el_nombre_si_falta(self):
        response = self.client.post(PROGRAMS_URL, {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'name'})

    def test_el_admin_de_universidad_debe_indicar_la_facultad(self):
        self.client.force_login(self.admin)

        response = self.create()

        self.assertEqual(response.status_code, 400)
        self.assertIn('faculty', response.json())
        self.assertFalse(Program.objects.exists())

    def test_el_admin_de_universidad_crea_en_una_facultad_de_su_universidad(self):
        otra_facultad = Faculty.objects.create(name='Facultad de Medicina', university=self.prueba)
        self.client.force_login(self.admin)

        response = self.create(faculty=otra_facultad)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(Program.objects.get().faculty, otra_facultad)

    def test_el_admin_de_universidad_no_crea_en_una_facultad_de_otra_universidad(self):
        self.client.force_login(self.admin)

        response = self.create(faculty=self.other_faculty)

        self.assertEqual(response.status_code, 404)
        self.assertFalse(Program.objects.exists())

    def test_el_superadmin_crea_en_cualquier_facultad(self):
        self.client.force_login(self.add_superadmin())

        response = self.create(faculty=self.other_faculty)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(Program.objects.get().faculty, self.other_faculty)

    def test_el_superadmin_recibe_400_con_una_facultad_que_no_es_un_numero(self):
        self.client.force_login(self.add_superadmin())

        response = self.client.post(PROGRAMS_URL, {'name': 'Ingeniería Civil', 'faculty': 'abc'}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertIn('faculty', response.json())

    def test_recibe_404_con_una_facultad_inexistente(self):
        self.client.force_login(self.add_superadmin())

        response = self.client.post(PROGRAMS_URL, {'name': 'Ingeniería Civil', 'faculty': 999999}, format='json')

        self.assertEqual(response.status_code, 404)


class ListProgramsTests(ProgramApiTestCase):
    """E1-17 · Consultar carreras."""

    def test_muestra_el_nombre_y_el_estado_de_cada_carrera(self):
        self.create()

        response = self.client.get(PROGRAMS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [{key: p[key] for key in ('name', 'is_active')} for p in response.json()],
            [{'name': 'Ingeniería Civil', 'is_active': True}],
        )

    def test_el_admin_de_facultad_no_ve_carreras_de_otra_facultad(self):
        self.create()
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)
        self.create(name='Derecho')

        response = self.client.get(PROGRAMS_URL)

        self.assertEqual([p['name'] for p in response.json()], ['Derecho'])

    def test_el_admin_de_universidad_ve_las_carreras_de_toda_su_universidad(self):
        self.create()
        otra_facultad = Faculty.objects.create(name='Facultad de Medicina', university=self.prueba)
        self.client.force_login(self.admin)
        self.create(name='Medicina', faculty=otra_facultad)

        response = self.client.get(PROGRAMS_URL)

        self.assertEqual({p['name'] for p in response.json()}, {'Ingeniería Civil', 'Medicina'})

    def test_el_admin_de_universidad_no_ve_carreras_de_otra_universidad(self):
        self.create()
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)
        self.create(name='Derecho')
        self.client.force_login(self.admin)

        response = self.client.get(PROGRAMS_URL)

        self.assertEqual([p['name'] for p in response.json()], ['Ingeniería Civil'])

    def test_el_superadmin_ve_carreras_de_todas_las_universidades(self):
        self.create()
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)
        self.create(name='Derecho')
        self.client.force_login(self.add_superadmin())

        response = self.client.get(PROGRAMS_URL)

        self.assertEqual({p['name'] for p in response.json()}, {'Ingeniería Civil', 'Derecho'})

    def test_muestra_las_desactivadas_junto_a_las_activas(self):
        self.create(name='Activa')
        self.create(name='Desactivada')
        Program.objects.filter(name='Desactivada').update(is_active=False)

        response = self.client.get(PROGRAMS_URL)

        self.assertEqual(
            {(p['name'], p['is_active']) for p in response.json()},
            {('Activa', True), ('Desactivada', False)},
        )

    def test_filtra_por_facultad(self):
        self.create()
        otra_facultad = Faculty.objects.create(name='Facultad de Medicina', university=self.prueba)
        self.client.force_login(self.admin)
        self.create(name='Medicina', faculty=otra_facultad)

        response = self.client.get(PROGRAMS_URL, {'faculty': otra_facultad.pk})

        self.assertEqual(response.status_code, 200)
        self.assertEqual([p['name'] for p in response.json()], ['Medicina'])

    def test_el_filtro_de_facultad_no_amplia_el_alcance(self):
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)
        self.create(name='Derecho')
        self.client.force_login(self.dean)
        self.create()

        response = self.client.get(PROGRAMS_URL, {'faculty': self.other_faculty.pk})

        self.assertEqual(response.json(), [])

    def test_el_filtro_de_facultad_rechaza_un_valor_que_no_es_un_numero(self):
        response = self.client.get(PROGRAMS_URL, {'faculty': 'abc'})

        self.assertEqual(response.status_code, 400)
        self.assertIn('faculty', response.json())


class ProgramDetailTests(ProgramApiTestCase):
    def setUp(self):
        super().setUp()
        self.create()
        self.program = Program.objects.get()

    def test_muestra_los_datos_de_la_carrera(self):
        response = self.client.get(program_url(self.program))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                'id': self.program.pk,
                'name': 'Ingeniería Civil',
                'is_active': True,
                'faculty': {'id': self.faculty.pk, 'name': 'Facultad de Ingeniería', 'is_active': True},
            },
        )

    def test_responde_404_si_no_existe(self):
        self.assertEqual(self.client.get(f'{PROGRAMS_URL}999999/').status_code, 404)

    def test_responde_404_con_la_carrera_de_otra_facultad(self):
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)

        self.assertEqual(self.client.get(program_url(self.program)).status_code, 404)

    def test_el_admin_de_universidad_puede_ver_la_carrera(self):
        self.client.force_login(self.admin)

        self.assertEqual(self.client.get(program_url(self.program)).status_code, 200)


class EditProgramTests(ProgramApiTestCase):
    """E1-18 · Editar carrera."""

    def setUp(self):
        super().setUp()
        self.create()
        self.program = Program.objects.get()

    def edit(self, name='Ingeniería Industrial', program=None):
        return self.client.patch(program_url(program or self.program), {'name': name}, format='json')

    def test_edita_el_nombre_de_la_carrera(self):
        response = self.edit()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['name'], 'Ingeniería Industrial')
        self.program.refresh_from_db()
        self.assertEqual(self.program.name, 'Ingeniería Industrial')

    def test_la_consulta_posterior_muestra_el_nombre_actualizado(self):
        self.edit()

        response = self.client.get(program_url(self.program))

        self.assertEqual(response.json()['name'], 'Ingeniería Industrial')

    def test_no_cambia_la_facultad_aunque_se_envie_otra(self):
        self.client.patch(
            program_url(self.program), {'name': 'Ingeniería Industrial', 'faculty': self.other_faculty.pk},
            format='json',
        )

        self.program.refresh_from_db()
        self.assertEqual(self.program.faculty, self.faculty)

    def test_no_permite_un_nombre_ya_usado_por_otra_carrera_activa(self):
        self.create(name='Ingeniería Industrial')

        response = self.edit(name='Ingeniería Industrial')

        self.assertEqual(response.status_code, 400)
        self.program.refresh_from_db()
        self.assertEqual(self.program.name, 'Ingeniería Civil')

    def test_no_permite_editar_una_carrera_desactivada(self):
        self.program.is_active = False
        self.program.save()

        response = self.edit()

        self.assertEqual(response.status_code, 409)
        self.program.refresh_from_db()
        self.assertEqual(self.program.name, 'Ingeniería Civil')

    def test_no_edita_una_carrera_de_una_facultad_desactivada(self):
        self.faculty.is_active = False
        self.faculty.save()
        self.client.force_login(self.admin)

        response = self.edit()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La facultad está desactivada.'})

    def test_responde_404_con_la_carrera_de_otra_facultad(self):
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)

        response = self.edit(program=self.program)

        self.assertEqual(response.status_code, 404)
        self.program.refresh_from_db()
        self.assertEqual(self.program.name, 'Ingeniería Civil')


class DeactivateProgramTests(ProgramApiTestCase):
    """E1-19 · Desactivar carrera."""

    def setUp(self):
        super().setUp()
        self.create()
        self.program = Program.objects.get()

    def deactivate(self, program=None):
        return self.client.post(program_url(program or self.program, 'deactivate/'))

    def test_desactiva_la_carrera(self):
        response = self.deactivate()

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.assertFalse(Program.objects.get(pk=self.program.pk).is_active)

    def test_no_modifica_otras_carreras(self):
        self.create(name='Ingeniería Industrial')
        otra = Program.objects.get(name='Ingeniería Industrial')

        self.deactivate()

        self.assertTrue(Program.objects.get(pk=otra.pk).is_active)

    def test_responde_404_con_la_carrera_de_otra_facultad(self):
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)

        response = self.deactivate()

        self.assertEqual(response.status_code, 404)
        self.assertTrue(Program.objects.get(pk=self.program.pk).is_active)


class ActivateProgramTests(ProgramApiTestCase):
    def setUp(self):
        super().setUp()
        self.create()
        self.program = Program.objects.get()
        self.program.is_active = False
        self.program.save()

    def activate(self, program=None):
        return self.client.post(program_url(program or self.program, 'activate/'))

    def test_reactiva_la_carrera(self):
        response = self.activate()

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.assertTrue(Program.objects.get(pk=self.program.pk).is_active)

    def test_no_reactiva_si_ya_hay_otra_activa_con_el_mismo_nombre(self):
        self.create(name='Ingeniería Civil')

        response = self.activate()

        self.assertEqual(response.status_code, 409)
        self.assertFalse(Program.objects.get(pk=self.program.pk).is_active)

    def test_responde_404_con_la_carrera_de_otra_facultad(self):
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)

        response = self.activate()

        self.assertEqual(response.status_code, 404)
        self.assertFalse(Program.objects.get(pk=self.program.pk).is_active)


class DeleteProgramTests(ProgramApiTestCase):
    """E1-19 · Eliminar carrera."""

    def setUp(self):
        super().setUp()
        self.create()
        self.program = Program.objects.get()
        self.program.is_active = False
        self.program.save()

    def delete(self, program=None):
        return self.client.delete(program_url(program or self.program))

    def test_elimina_una_carrera_desactivada(self):
        response = self.delete()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Program.objects.filter(pk=self.program.pk).exists())

    def test_no_elimina_una_carrera_activa(self):
        self.program.is_active = True
        self.program.save()

        response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Primero hay que desactivar la carrera.'})
        self.assertTrue(Program.objects.filter(pk=self.program.pk).exists())

    def test_responde_404_con_la_carrera_de_otra_facultad(self):
        otro_decano = self.add_faculty_admin(self.other_faculty, name='decano-derecho')
        self.client.force_login(otro_decano)

        response = self.delete()

        self.assertEqual(response.status_code, 404)
        self.assertTrue(Program.objects.filter(pk=self.program.pk).exists())

    def test_no_elimina_una_carrera_que_otra_app_protege(self):
        with mock.patch.object(Program, 'delete', side_effect=ProtectedError('protegida', set())):
            response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La carrera tiene datos asociados; no se puede eliminar.'})


class ProgramAdminApiTestCase(ProgramApiTestCase):
    """Base de E1-21 a E1-24: una carrera de la facultad de prueba, con su Admin de Facultad logueado."""

    def setUp(self):
        super().setUp()
        self.program = Program.objects.create(name='Ingeniería Civil', faculty=self.faculty)
        self.other_program = Program.objects.create(name='Derecho', faculty=self.other_faculty)
        self.sibling_faculty = Faculty.objects.create(name='Facultad de Medicina', university=self.prueba)
        self.sibling_program = Program.objects.create(name='Medicina', faculty=self.sibling_faculty)

    def register(self, program=None, email='Jefe@Prueba.cl', password=PASSWORD):
        return self.client.post(
            program_url(program or self.program, 'admins/'),
            {'email': email, 'password': password},
            format='json',
        )

    def add_program_admin(self, program, name='jefe'):
        university = program.faculty.university
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
        RoleAssignment.objects.create(user=user, role=Role.PROGRAM_ADMIN, program=program)
        return user


class RegisterProgramAdminTests(ProgramAdminApiTestCase):
    """E1-21 · Registrar Admin de Carrera."""

    # Criterio 1: el Admin de Facultad puede registrar un Admin de Carrera para una carrera de su facultad.
    def test_registra_un_admin_de_carrera_para_una_carrera_de_su_facultad(self):
        response = self.register()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(set(response.json()), {'id', 'email', 'is_active'})
        self.assertEqual(response.json()['email'], 'jefe@prueba.cl')
        self.assertTrue(response.json()['is_active'])
        self.assertTrue(User.objects.get(email='jefe@prueba.cl').has_role(Role.PROGRAM_ADMIN))

    def test_la_respuesta_no_incluye_la_contrasena(self):
        response = self.register()

        self.assertNotIn('password', response.json())
        self.assertNotIn(PASSWORD, response.content.decode())

    # Criterio 2: la cuenta queda asociada a la carrera seleccionada.
    def test_la_cuenta_queda_asociada_a_la_carrera_y_a_su_universidad(self):
        self.register()

        user = User.objects.get(email='jefe@prueba.cl')
        assignment = user.role_assignments.get()
        self.assertEqual(assignment.role, Role.PROGRAM_ADMIN)
        self.assertEqual(assignment.program, self.program)
        self.assertIsNone(assignment.faculty)
        self.assertEqual(user.university, self.prueba)

    def test_el_admin_de_carrera_inicia_sesion_y_su_sesion_trae_su_carrera(self):
        self.register()
        client = APIClient()

        login = client.post('/api/accounts/login/', {'email': 'jefe@prueba.cl', 'password': PASSWORD}, format='json')
        session = client.get(SESSION_URL).json()

        self.assertEqual(login.status_code, 200)
        self.assertEqual(session['user']['roles'], ['program_admin'])
        self.assertEqual(
            session['user']['program'],
            {'id': self.program.pk, 'name': 'Ingeniería Civil', 'faculty_id': self.faculty.pk},
        )

    def test_el_admin_de_universidad_y_el_superadmin_tambien_registran(self):
        for index, user in enumerate([self.admin, self.add_superadmin()]):
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.register(email=f'jefe{index}@prueba.cl').status_code, 201)

    def test_rechaza_un_correo_que_no_es_del_dominio_de_la_universidad(self):
        response = self.register(email='jefe@otra.cl')

        self.assertEqual(response.status_code, 400)
        self.assertIn('email', response.json())

    def test_rechaza_un_correo_repetido(self):
        self.register()

        response = self.register()

        self.assertEqual(response.status_code, 400)
        self.assertIn('email', response.json())

    def test_rechaza_una_contrasena_debil(self):
        response = self.register(password='1234')

        self.assertEqual(response.status_code, 400)
        self.assertIn('password', response.json())
        self.assertFalse(User.objects.filter(email='jefe@prueba.cl').exists())

    def test_exige_correo_y_contrasena(self):
        response = self.client.post(program_url(self.program, 'admins/'), {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'email', 'password'})


class RegisterProgramAdminScopeTests(ProgramAdminApiTestCase):
    """Criterio 3: no se asigna un Admin de Carrera a una carrera de otra facultad."""

    def test_el_admin_de_facultad_no_registra_en_una_carrera_de_otra_facultad_de_su_universidad(self):
        response = self.register(program=self.sibling_program, email='jefe@prueba.cl')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La carrera no existe.'})
        self.assertFalse(User.objects.filter(email='jefe@prueba.cl').exists())

    def test_no_registra_en_una_carrera_de_otra_universidad(self):
        response = self.register(program=self.other_program, email='jefe@otra.cl')

        self.assertEqual(response.status_code, 404)
        self.assertFalse(RoleAssignment.objects.filter(role=Role.PROGRAM_ADMIN).exists())

    def test_el_admin_de_universidad_de_otra_universidad_no_registra_en_esta_carrera(self):
        self.client.force_login(self.add_user(self.otra, name='admin'))

        self.assertEqual(self.register().status_code, 404)

    def test_el_admin_de_universidad_registra_en_cualquier_facultad_de_su_universidad(self):
        self.client.force_login(self.admin)

        self.assertEqual(self.register(program=self.sibling_program).status_code, 201)

    def test_rechaza_sin_sesion(self):
        self.client.logout()

        self.assertIn(self.register().status_code, (401, 403))
        self.assertFalse(RoleAssignment.objects.filter(role=Role.PROGRAM_ADMIN).exists())

    def test_rechaza_a_los_demas_roles(self):
        for role in [Role.PROFESSOR, Role.STUDENT, Role.TEACHING_ASSISTANT, Role.GRADER]:
            with self.subTest(role=role):
                self.client.force_login(self.add_user(self.prueba, name=role, role=role))

                self.assertEqual(self.register(email=f'x-{role}@prueba.cl').status_code, 403)

    def test_un_admin_de_carrera_no_registra_otros_admins(self):
        self.client.force_login(self.add_program_admin(self.program))

        response = self.register(email='otro@prueba.cl')

        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.filter(email='otro@prueba.cl').exists())


class RegisterProgramAdminStateTests(ProgramAdminApiTestCase):
    def test_una_carrera_desactivada_no_admite_nuevas_cuentas(self):
        self.program.is_active = False
        self.program.save()

        response = self.register()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La carrera está desactivada.'})
        self.assertFalse(User.objects.filter(email='jefe@prueba.cl').exists())

    def test_una_facultad_desactivada_no_admite_nuevas_cuentas(self):
        self.faculty.is_active = False
        self.faculty.save()
        self.client.force_login(self.admin)

        response = self.register()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La facultad está desactivada.'})

    def test_una_universidad_desactivada_no_admite_nuevas_cuentas(self):
        self.prueba.is_active = False
        self.prueba.save()
        self.client.force_login(self.add_superadmin())

        response = self.register()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})


class ProgramAdminAccessTests(ProgramAdminApiTestCase):
    """Criterio 4: el Admin de Carrera accede a las funciones de su carrera, y solo a ellas."""

    def setUp(self):
        super().setUp()
        self.chief = self.add_program_admin(self.program)
        self.client.force_login(self.chief)

    def test_ve_su_carrera(self):
        response = self.client.get(MY_PROGRAM_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['id'], self.program.pk)
        self.assertEqual(response.json()['name'], 'Ingeniería Civil')
        self.assertEqual(
            response.json()['faculty'],
            {'id': self.faculty.pk, 'name': 'Facultad de Ingeniería', 'is_active': True},
        )

    def test_no_accede_a_la_administracion_de_facultades_ni_de_carreras(self):
        for url in [FACULTIES_URL, PROGRAMS_URL, program_url(self.program), faculty_url(self.faculty)]:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 403)

    def test_quien_no_es_admin_de_carrera_no_tiene_mi_carrera(self):
        for user in [self.dean, self.admin, self.add_superadmin()]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.client.get(MY_PROGRAM_URL).status_code, 403)

    def test_sin_sesion_no_tiene_mi_carrera(self):
        self.client.logout()

        self.assertEqual(self.client.get(MY_PROGRAM_URL).status_code, 403)

    def test_con_la_carrera_desactivada_pierde_el_acceso(self):
        self.program.is_active = False
        self.program.save()

        response = self.client.get(MY_PROGRAM_URL)

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {'detail': 'Tu carrera está desactivada.'})

    def test_con_la_facultad_desactivada_pierde_el_acceso(self):
        self.faculty.is_active = False
        self.faculty.save()

        response = self.client.get(MY_PROGRAM_URL)

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {'detail': 'Tu facultad está desactivada.'})

    def test_otro_rol_de_la_misma_cuenta_no_se_pierde_con_la_carrera_desactivada(self):
        RoleAssignment.objects.create(user=self.chief, role=Role.PROFESSOR)
        self.program.is_active = False
        self.program.save()

        response = self.client.get(SESSION_URL)

        self.assertTrue(response.json()['authenticated'])
        self.assertIn('professor', response.json()['user']['roles'])


class ListProgramAdminsTests(ProgramAdminApiTestCase):
    """E1-22 · Consultar Admins de Carrera."""

    def setUp(self):
        super().setUp()
        self.second_program = Program.objects.create(name='Arquitectura', faculty=self.faculty)
        self.civil_chief = self.add_program_admin(self.program, name='civil')
        self.arq_chief = self.add_program_admin(self.second_program, name='arq')
        self.sibling_chief = self.add_program_admin(self.sibling_program, name='medico')
        self.other_chief = self.add_program_admin(self.other_program, name='abogado')

    def emails(self, **params):
        response = self.client.get(PROGRAM_ADMINS_URL, params)
        self.assertEqual(response.status_code, 200)
        return [admin['email'] for admin in response.json()]

    # Criterio 1: el Admin de Facultad consulta los Admins de Carrera de las carreras de su facultad.
    def test_lista_los_admins_de_carrera_de_su_facultad(self):
        self.assertEqual(set(self.emails()), {'civil@prueba.cl', 'arq@prueba.cl'})

    # Criterio 2: muestra a qué carrera está asociado cada administrador.
    def test_muestra_la_carrera_de_cada_administrador(self):
        response = self.client.get(PROGRAM_ADMINS_URL)

        self.assertEqual(
            response.json(),
            [
                {
                    'id': self.arq_chief.pk,
                    'email': 'arq@prueba.cl',
                    'is_active': True,
                    'program': {
                        'id': self.second_program.pk,
                        'name': 'Arquitectura',
                        'is_active': True,
                        'faculty': {'id': self.faculty.pk, 'name': 'Facultad de Ingeniería'},
                    },
                },
                {
                    'id': self.civil_chief.pk,
                    'email': 'civil@prueba.cl',
                    'is_active': True,
                    'program': {
                        'id': self.program.pk,
                        'name': 'Ingeniería Civil',
                        'is_active': True,
                        'faculty': {'id': self.faculty.pk, 'name': 'Facultad de Ingeniería'},
                    },
                },
            ],
        )

    def test_no_incluye_la_contrasena(self):
        self.assertNotIn(PASSWORD, self.client.get(PROGRAM_ADMINS_URL).content.decode())

    # Criterio 3: no se muestran administradores de carreras de otras facultades.
    def test_no_muestra_administradores_de_otras_facultades_ni_universidades(self):
        emails = self.emails()

        self.assertNotIn('medico@prueba.cl', emails)
        self.assertNotIn('abogado@otra.cl', emails)

    def test_el_admin_de_otra_facultad_ve_solo_los_suyos(self):
        self.client.force_login(self.add_faculty_admin(self.sibling_faculty, name='decano-medicina'))

        self.assertEqual(self.emails(), ['medico@prueba.cl'])

    def test_el_admin_de_universidad_ve_los_de_toda_su_universidad(self):
        self.client.force_login(self.admin)

        self.assertEqual(set(self.emails()), {'civil@prueba.cl', 'arq@prueba.cl', 'medico@prueba.cl'})

    def test_el_superadmin_ve_los_de_todas_las_universidades(self):
        self.client.force_login(self.add_superadmin())

        self.assertEqual(len(self.emails()), 4)

    # Criterio 4: se muestra el estado vigente de cada cuenta administrativa.
    def test_muestra_el_estado_de_la_cuenta(self):
        self.civil_chief.is_active = False
        self.civil_chief.save()

        shown = {admin['email']: admin['is_active'] for admin in self.client.get(PROGRAM_ADMINS_URL).json()}

        self.assertEqual(shown, {'civil@prueba.cl': False, 'arq@prueba.cl': True})

    def test_incluye_a_los_administradores_de_una_carrera_desactivada_con_su_estado(self):
        self.program.is_active = False
        self.program.save()

        civil = next(a for a in self.client.get(PROGRAM_ADMINS_URL).json() if a['email'] == 'civil@prueba.cl')

        self.assertFalse(civil['program']['is_active'])

    def test_filtra_por_carrera(self):
        self.assertEqual(self.emails(program=self.second_program.pk), ['arq@prueba.cl'])

    def test_filtra_por_facultad(self):
        self.client.force_login(self.admin)

        self.assertEqual(self.emails(faculty=self.sibling_faculty.pk), ['medico@prueba.cl'])

    def test_el_filtro_no_amplia_el_alcance(self):
        self.assertEqual(self.emails(program=self.sibling_program.pk), [])

    def test_rechaza_un_filtro_que_no_es_un_numero(self):
        for param in ['program', 'faculty']:
            with self.subTest(param=param):
                response = self.client.get(PROGRAM_ADMINS_URL, {param: 'x'})

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {param: ['Debe ser un número entero.']})

    def test_sin_administradores_responde_una_lista_vacia(self):
        RoleAssignment.objects.filter(role=Role.PROGRAM_ADMIN).delete()

        self.assertEqual(self.client.get(PROGRAM_ADMINS_URL).json(), [])

    def test_no_hace_una_consulta_por_administrador(self):
        with CaptureQueriesContext(connection) as before:
            self.client.get(PROGRAM_ADMINS_URL)
        for index in range(5):
            self.add_program_admin(self.program, name=f'extra{index}')

        with CaptureQueriesContext(connection) as after:
            self.client.get(PROGRAM_ADMINS_URL)

        self.assertEqual(len(after), len(before))

    def test_rechaza_a_quien_no_administra_carreras(self):
        self.client.logout()
        self.assertEqual(self.client.get(PROGRAM_ADMINS_URL).status_code, 403)
        for user in [self.civil_chief, self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.client.get(PROGRAM_ADMINS_URL).status_code, 403)

    def test_con_la_facultad_desactivada_el_admin_de_facultad_pierde_la_consulta(self):
        self.faculty.is_active = False
        self.faculty.save()

        response = self.client.get(PROGRAM_ADMINS_URL)

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {'detail': 'Tu facultad está desactivada.'})


class EditProgramAdminTests(ProgramAdminApiTestCase):
    """E1-23 · Editar Admin de Carrera."""

    def setUp(self):
        super().setUp()
        self.second_program = Program.objects.create(name='Arquitectura', faculty=self.faculty)
        self.chief = self.add_program_admin(self.program, name='civil')
        self.url = f'{PROGRAM_ADMINS_URL}{self.chief.pk}/'

    def edit(self, **data):
        return self.client.patch(self.url, data, format='json')

    # Criterio 1: el Admin de Facultad modifica la asignación o los datos de un Admin de Carrera de su facultad.
    def test_cambia_la_carrera_asignada(self):
        response = self.edit(program=self.second_program.pk)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['program']['id'], self.second_program.pk)
        self.assertEqual(self.chief.role_assignments.get().program, self.second_program)

    def test_cambia_el_correo(self):
        response = self.edit(email='Nuevo@Prueba.cl')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['email'], 'nuevo@prueba.cl')
        self.chief.refresh_from_db()
        self.assertEqual(self.chief.email, 'nuevo@prueba.cl')
        self.assertEqual(self.chief.username, 'nuevo')

    def test_solo_cambia_lo_que_se_envia(self):
        self.edit(program=self.second_program.pk)

        self.chief.refresh_from_db()
        self.assertEqual(self.chief.email, 'civil@prueba.cl')

    def test_conservar_el_propio_correo_no_es_un_error(self):
        self.assertEqual(self.edit(email='civil@prueba.cl', program=self.second_program.pk).status_code, 200)

    def test_el_correo_sigue_las_reglas_del_registro(self):
        self.add_program_admin(self.second_program, name='arq')
        for email, field in [('civil@otra.cl', 'email'), ('arq@prueba.cl', 'email'), ('ARQ@prueba.cl', 'email')]:
            with self.subTest(email=email):
                response = self.edit(email=email)

                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())
        self.chief.refresh_from_db()
        self.assertEqual(self.chief.email, 'civil@prueba.cl')

    # Criterio 2: no se permite asignar al administrador a una carrera fuera de la facultad.
    def test_no_lo_pasa_a_una_carrera_de_otra_facultad(self):
        response = self.edit(program=self.sibling_program.pk)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'program': ['La carrera no existe o no es de tu facultad.']})
        self.assertEqual(self.chief.role_assignments.get().program, self.program)

    def test_no_lo_pasa_a_una_carrera_de_otra_universidad(self):
        for user in [self.dean, self.admin]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                response = self.edit(program=self.other_program.pk)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(self.chief.role_assignments.get().program, self.program)

    def test_el_superadmin_no_lo_pasa_a_una_carrera_de_otra_universidad(self):
        self.client.force_login(self.add_superadmin())

        self.assertEqual(self.edit(program=self.other_program.pk).status_code, 400)

    def test_el_admin_de_universidad_si_lo_pasa_a_otra_facultad_de_su_universidad(self):
        self.client.force_login(self.admin)

        response = self.edit(program=self.sibling_program.pk)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.chief.role_assignments.get().program, self.sibling_program)

    def test_no_lo_pasa_a_una_carrera_desactivada(self):
        self.second_program.is_active = False
        self.second_program.save()

        response = self.edit(program=self.second_program.pk)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'program': ['La carrera está desactivada.']})

    def test_rechaza_una_carrera_que_no_existe_o_que_no_es_un_numero(self):
        self.assertEqual(self.edit(program=9999).status_code, 400)
        self.assertEqual(self.edit(program='x').status_code, 400)

    def test_cambia_solo_el_correo_aunque_su_carrera_este_desactivada(self):
        self.program.is_active = False
        self.program.save()

        response = self.edit(email='nuevo@prueba.cl', program=self.program.pk)

        self.assertEqual(response.status_code, 200)
        self.chief.refresh_from_db()
        self.assertEqual(self.chief.email, 'nuevo@prueba.cl')
        self.assertEqual(self.chief.role_assignments.get().program, self.program)

    def test_informa_juntos_el_error_de_la_carrera_y_el_del_correo(self):
        response = self.edit(email='civil@otra.cl', program=self.sibling_program.pk)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'email', 'program'})
        self.chief.refresh_from_db()
        self.assertEqual(self.chief.email, 'civil@prueba.cl')

    # Criterio 3: los cambios no entregan permisos sobre carreras no asignadas.
    def test_conserva_una_sola_carrera_y_pierde_el_acceso_a_la_anterior(self):
        self.edit(program=self.second_program.pk)

        assignments = RoleAssignment.objects.filter(user=self.chief)
        self.assertEqual([a.program for a in assignments], [self.second_program])
        self.client.force_login(self.chief)
        self.assertEqual(self.client.get(MY_PROGRAM_URL).json()['id'], self.second_program.pk)

    def test_editar_no_le_da_otros_roles(self):
        self.edit(program=self.second_program.pk, email='nuevo@prueba.cl')

        self.assertEqual(list(self.chief.role_assignments.values_list('role', flat=True)), [Role.PROGRAM_ADMIN])

    # Criterio 4: al volver a consultar, se muestra la configuración actualizada.
    def test_al_volver_a_consultar_se_ve_lo_editado(self):
        self.edit(program=self.second_program.pk, email='nuevo@prueba.cl')

        shown = self.client.get(self.url).json()
        listed = [a for a in self.client.get(PROGRAM_ADMINS_URL).json() if a['id'] == self.chief.pk]

        self.assertEqual(shown['email'], 'nuevo@prueba.cl')
        self.assertEqual(shown['program']['name'], 'Arquitectura')
        self.assertEqual(listed, [shown])

    def test_no_acepta_cambiar_la_contrasena_ni_la_universidad(self):
        for field in ['password', 'university']:
            with self.subTest(field=field):
                response = self.edit(**{field: 'x'})

                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())
        self.chief.refresh_from_db()
        self.assertTrue(self.chief.check_password(PASSWORD))

    def test_no_edita_si_la_universidad_esta_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()
        self.client.force_login(self.add_superadmin())

        response = self.edit(email='nuevo@prueba.cl')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})

    def test_un_error_no_cambia_nada(self):
        response = self.edit(email='nuevo@prueba.cl', program=self.sibling_program.pk)

        self.assertEqual(response.status_code, 400)
        self.chief.refresh_from_db()
        self.assertEqual(self.chief.email, 'civil@prueba.cl')
        self.assertEqual(self.chief.role_assignments.get().program, self.program)


class EditProgramAdminScopeTests(ProgramAdminApiTestCase):
    def setUp(self):
        super().setUp()
        self.chief = self.add_program_admin(self.program, name='civil')
        self.sibling_chief = self.add_program_admin(self.sibling_program, name='medico')
        self.other_chief = self.add_program_admin(self.other_program, name='abogado')

    def test_no_edita_ni_muestra_administradores_de_otra_facultad_ni_universidad(self):
        for chief in [self.sibling_chief, self.other_chief]:
            url = f'{PROGRAM_ADMINS_URL}{chief.pk}/'
            with self.subTest(chief=chief.email):
                self.assertEqual(self.client.get(url).status_code, 404)
                response = self.client.patch(url, {'email': 'x@prueba.cl'}, format='json')
                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), {'detail': 'El administrador no existe.'})
        chief = User.objects.get(pk=self.sibling_chief.pk)
        self.assertEqual(chief.email, 'medico@prueba.cl')

    def test_un_usuario_que_no_es_admin_de_carrera_responde_404(self):
        url = f'{PROGRAM_ADMINS_URL}{self.dean.pk}/'

        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.patch(url, {'email': 'x@prueba.cl'}, format='json').status_code, 404)

    def test_rechaza_a_quien_no_administra_carreras(self):
        url = f'{PROGRAM_ADMINS_URL}{self.chief.pk}/'
        self.client.logout()
        for user in [None, self.chief, self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)]:
            with self.subTest(user=user and user.email):
                if user:
                    self.client.force_login(user)
                self.assertEqual(self.client.get(url).status_code, 403)
                self.assertEqual(self.client.patch(url, {'email': 'x@prueba.cl'}, format='json').status_code, 403)


class DeactivateProgramAdminTests(ProgramAdminApiTestCase):
    """E1-24 · Desactivar Admin de Carrera."""

    def setUp(self):
        super().setUp()
        self.chief = self.add_program_admin(self.program, name='civil')
        self.sibling_chief = self.add_program_admin(self.sibling_program, name='medico')
        self.url = f'{PROGRAM_ADMINS_URL}{self.chief.pk}/'

    def deactivate(self, url=None):
        return self.client.post((url or self.url) + 'deactivate/')

    def activate(self, url=None):
        return self.client.post((url or self.url) + 'activate/')

    def login(self, email='civil@prueba.cl'):
        return APIClient().post('/api/accounts/login/', {'email': email, 'password': PASSWORD}, format='json')

    # Criterio 1: el Admin de Facultad puede desactivar a un Admin de Carrera de su facultad.
    def test_desactiva_la_cuenta_de_un_admin_de_carrera_de_su_facultad(self):
        response = self.deactivate()

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.chief.refresh_from_db()
        self.assertFalse(self.chief.is_active)

    # Criterio 2: una cuenta desactivada no puede acceder a las funciones administrativas de la carrera.
    def test_la_cuenta_desactivada_no_puede_iniciar_sesion(self):
        self.assertEqual(self.login().status_code, 200)
        self.deactivate()

        self.assertEqual(self.login().status_code, 400)

    def test_la_sesion_abierta_deja_de_funcionar(self):
        chief_client = APIClient()
        chief_client.force_login(self.chief)
        self.assertEqual(chief_client.get(MY_PROGRAM_URL).status_code, 200)

        self.deactivate()

        self.assertEqual(chief_client.get(MY_PROGRAM_URL).status_code, 403)
        self.assertFalse(chief_client.get(SESSION_URL).json()['authenticated'])

    # Criterio 3: la desactivación no elimina la carrera ni su información académica.
    def test_no_borra_la_carrera_ni_la_asignacion(self):
        self.deactivate()

        self.assertTrue(Program.objects.filter(pk=self.program.pk, is_active=True).exists())
        self.assertEqual(self.chief.role_assignments.get().program, self.program)

    # Criterio 4: la cuenta aparece con su estado actualizado al consultar los administradores.
    def test_la_lista_muestra_el_estado_actualizado(self):
        self.deactivate()

        shown = {a['email']: a['is_active'] for a in self.client.get(PROGRAM_ADMINS_URL).json()}
        self.assertEqual(shown, {'civil@prueba.cl': False})
        self.assertFalse(self.client.get(self.url).json()['is_active'])

    def test_repetirlo_no_cambia_nada(self):
        self.deactivate()

        self.assertEqual(self.deactivate().status_code, 200)
        self.chief.refresh_from_db()
        self.assertFalse(self.chief.is_active)

    def test_reactiva_la_cuenta_y_vuelve_a_poder_entrar(self):
        self.deactivate()

        response = self.activate()

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.assertEqual(self.login().status_code, 200)

    def test_el_admin_de_universidad_y_el_superadmin_tambien_pueden(self):
        for user in [self.admin, self.add_superadmin()]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertFalse(self.deactivate().json()['is_active'])
                self.assertTrue(self.activate().json()['is_active'])

    def test_con_la_universidad_desactivada_desactiva_pero_no_reactiva(self):
        self.prueba.is_active = False
        self.prueba.save()
        self.client.force_login(self.add_superadmin())

        deactivated = self.deactivate()
        reactivated = self.activate()

        self.assertEqual(deactivated.status_code, 200)
        self.assertFalse(deactivated.json()['is_active'])
        self.assertEqual(reactivated.status_code, 409)
        self.assertEqual(reactivated.json(), {'detail': 'La universidad está desactivada.'})
        self.chief.refresh_from_db()
        self.assertFalse(self.chief.is_active)


class DeactivateProgramAdminScopeTests(ProgramAdminApiTestCase):
    def setUp(self):
        super().setUp()
        self.chief = self.add_program_admin(self.program, name='civil')
        self.sibling_chief = self.add_program_admin(self.sibling_program, name='medico')
        self.other_chief = self.add_program_admin(self.other_program, name='abogado')

    def test_no_desactiva_administradores_de_otra_facultad_ni_universidad(self):
        for chief in [self.sibling_chief, self.other_chief]:
            with self.subTest(chief=chief.email):
                for action in ['deactivate/', 'activate/']:
                    response = self.client.post(f'{PROGRAM_ADMINS_URL}{chief.pk}/{action}')

                    self.assertEqual(response.status_code, 404)
                    self.assertEqual(response.json(), {'detail': 'El administrador no existe.'})
                chief.refresh_from_db()
                self.assertTrue(chief.is_active)

    def test_un_usuario_que_no_es_admin_de_carrera_responde_404(self):
        self.assertEqual(self.client.post(f'{PROGRAM_ADMINS_URL}{self.dean.pk}/deactivate/').status_code, 404)
        self.dean.refresh_from_db()
        self.assertTrue(self.dean.is_active)

    def test_rechaza_a_quien_no_administra_carreras(self):
        urls = [f'{PROGRAM_ADMINS_URL}{self.chief.pk}/{action}' for action in ['deactivate/', 'activate/']]
        self.client.logout()
        for user in [None, self.chief, self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)]:
            with self.subTest(user=user and user.email):
                if user:
                    self.client.force_login(user)
                for url in urls:
                    self.assertEqual(self.client.post(url).status_code, 403)
        self.chief.refresh_from_db()
        self.assertTrue(self.chief.is_active)

    def test_con_la_facultad_desactivada_el_admin_de_facultad_pierde_la_accion(self):
        self.faculty.is_active = False
        self.faculty.save()

        response = self.client.post(f'{PROGRAM_ADMINS_URL}{self.chief.pk}/deactivate/')

        self.assertEqual(response.status_code, 403)
        self.chief.refresh_from_db()
        self.assertTrue(self.chief.is_active)
