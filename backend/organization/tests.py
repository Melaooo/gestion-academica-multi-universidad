from unittest import mock

from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University

from .models import Faculty

FACULTIES_URL = '/api/organization/faculties/'
PASSWORD = 'clave-segura-123'


def faculty_url(faculty, action=''):
    return f'{FACULTIES_URL}{faculty.pk}/{action}'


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

        response = self.client.post(FACULTIES_URL, {'name': 'Facultad de Ingeniería', 'university': 999}, format='json')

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
        self.assertEqual(self.client.get(f'{FACULTIES_URL}999/').status_code, 404)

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
