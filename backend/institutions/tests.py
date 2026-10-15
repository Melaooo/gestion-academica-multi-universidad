from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User

from .models import University

UNIVERSITIES_URL = '/api/institutions/universities/'


def university_url(university, action=''):
    return f'{UNIVERSITIES_URL}{university.pk}/{action}'


class UniversityModelTests(TestCase):
    def test_guarda_el_dominio_en_minusculas(self):
        university = University.objects.create(name='Universidad de Prueba', domain='Prueba.CL')

        self.assertEqual(university.domain, 'prueba.cl')

    def test_el_nombre_no_se_repite_entre_activas_sin_distinguir_mayusculas(self):
        University.objects.create(name='Universidad de Prueba', domain='prueba.cl')

        with self.assertRaises(IntegrityError), transaction.atomic():
            University.objects.create(name='UNIVERSIDAD DE PRUEBA', domain='otra.cl')

    def test_el_nombre_de_una_universidad_desactivada_se_puede_reutilizar(self):
        University.objects.create(name='Universidad de Prueba', domain='prueba.cl', is_active=False)

        University.objects.create(name='Universidad de Prueba', domain='otra.cl')

    def test_el_dominio_no_se_repite_aunque_la_universidad_este_desactivada(self):
        University.objects.create(name='Universidad de Prueba', domain='prueba.cl', is_active=False)

        with self.assertRaises(IntegrityError), transaction.atomic():
            University.objects.create(name='Otra Universidad', domain='prueba.cl')


class UniversityApiTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=self.superadmin, role=Role.SUPERADMIN)
        self.client.force_login(self.superadmin)
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')

    def add_user(self, university):
        user = User.objects.create_user(f'admin@{university.domain}', university=university)
        RoleAssignment.objects.create(user=user, role=Role.UNIVERSITY_ADMIN)
        return user


class PermissionTests(UniversityApiTestCase):
    """Solo el SuperAdmin administra universidades."""

    def requests(self):
        return [
            ('get', UNIVERSITIES_URL),
            ('post', UNIVERSITIES_URL),
            ('delete', university_url(self.prueba)),
            ('post', university_url(self.prueba, 'deactivate/')),
            ('post', university_url(self.prueba, 'activate/')),
        ]

    def test_rechaza_sin_sesion(self):
        self.client.logout()
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_rechaza_a_un_admin_de_universidad(self):
        self.client.force_login(self.add_user(self.prueba))
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

        self.assertTrue(University.objects.get(pk=self.prueba.pk).is_active)


class RegisterUniversityTests(UniversityApiTestCase):
    """E1-03 · Registrar universidad."""

    def register(self, name='Universidad Nueva', domain='nueva.cl'):
        return self.client.post(UNIVERSITIES_URL, {'name': name, 'domain': domain}, format='json')

    def test_registra_una_universidad_con_nombre_y_dominio(self):
        response = self.register(domain='Nueva.CL')

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['domain'], 'nueva.cl')
        self.assertTrue(response.json()['is_active'])
        self.assertTrue(University.objects.filter(domain='nueva.cl').exists())

    def test_no_permite_un_dominio_repetido(self):
        response = self.register(domain='PRUEBA.cl')

        self.assertEqual(response.status_code, 400)
        self.assertIn('domain', response.json())

    def test_no_permite_el_dominio_de_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()

        self.assertEqual(self.register(domain='prueba.cl').status_code, 400)

    def test_no_permite_un_nombre_repetido_entre_activas(self):
        response = self.register(name='universidad de prueba')

        self.assertEqual(response.status_code, 400)
        self.assertIn('name', response.json())

    def test_permite_el_nombre_de_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()

        self.assertEqual(self.register(name='Universidad de Prueba').status_code, 201)

    def test_rechaza_lo_que_no_es_un_dominio(self):
        for domain in ['@nueva.cl', 'https://nueva.cl', 'nueva', 'nueva cl']:
            with self.subTest(domain=domain):
                response = self.register(domain=domain)
                self.assertEqual(response.status_code, 400)
                self.assertIn('domain', response.json())

    def test_informa_los_datos_que_faltan(self):
        response = self.client.post(UNIVERSITIES_URL, {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'name', 'domain'})


class ListUniversitiesTests(UniversityApiTestCase):
    """E1-04 · Consultar universidades."""

    def test_muestra_nombre_dominio_y_estado_de_cada_universidad(self):
        University.objects.create(name='Universidad Cerrada', domain='cerrada.cl', is_active=False)

        response = self.client.get(UNIVERSITIES_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [{key: u[key] for key in ('name', 'domain', 'is_active')} for u in response.json()],
            [
                {'name': 'Universidad Cerrada', 'domain': 'cerrada.cl', 'is_active': False},
                {'name': 'Universidad de Prueba', 'domain': 'prueba.cl', 'is_active': True},
            ],
        )

    def test_no_incluye_datos_internos_de_las_universidades(self):
        self.add_user(self.prueba)

        response = self.client.get(UNIVERSITIES_URL)

        self.assertEqual(set(response.json()[0]), {'id', 'name', 'domain', 'is_active'})


class DeactivateUniversityTests(UniversityApiTestCase):
    """E1-06 · Eliminar universidad: desactivar."""

    def test_desactiva_la_universidad(self):
        response = self.client.post(university_url(self.prueba, 'deactivate/'))

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.assertFalse(University.objects.get(pk=self.prueba.pk).is_active)

    def test_no_modifica_otras_universidades(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        self.client.post(university_url(self.prueba, 'deactivate/'))

        self.assertTrue(University.objects.get(pk=otra.pk).is_active)

    def test_conserva_los_usuarios_de_la_universidad(self):
        user = self.add_user(self.prueba)

        self.client.post(university_url(self.prueba, 'deactivate/'))

        user.refresh_from_db()
        self.assertTrue(user.is_active)
        self.assertEqual(user.university, self.prueba)

    def test_responde_404_si_no_existe(self):
        self.assertEqual(self.client.post(f'{UNIVERSITIES_URL}999/deactivate/').status_code, 404)


class ActivateUniversityTests(UniversityApiTestCase):
    def setUp(self):
        super().setUp()
        self.prueba.is_active = False
        self.prueba.save()

    def test_reactiva_la_universidad(self):
        response = self.client.post(university_url(self.prueba, 'activate/'))

        self.assertEqual(response.status_code, 200)
        self.assertTrue(University.objects.get(pk=self.prueba.pk).is_active)

    def test_no_reactiva_si_ya_hay_una_activa_con_el_mismo_nombre(self):
        University.objects.create(name='UNIVERSIDAD DE PRUEBA', domain='otra.cl')

        response = self.client.post(university_url(self.prueba, 'activate/'))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Ya existe una universidad activa con este nombre.'})
        self.assertFalse(University.objects.get(pk=self.prueba.pk).is_active)


class DeleteUniversityTests(UniversityApiTestCase):
    """E1-06 · Eliminar universidad: eliminar solo lo que no tiene nada asociado."""

    def test_elimina_una_universidad_sin_datos_asociados(self):
        response = self.client.delete(university_url(self.prueba))

        self.assertEqual(response.status_code, 204)
        self.assertFalse(University.objects.filter(pk=self.prueba.pk).exists())

    def test_no_elimina_una_universidad_con_usuarios(self):
        self.add_user(self.prueba)

        response = self.client.delete(university_url(self.prueba))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad tiene datos asociados; solo se puede desactivar.'})
        self.assertTrue(University.objects.filter(pk=self.prueba.pk).exists())

    def test_no_modifica_otras_universidades(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.add_user(otra)

        self.client.delete(university_url(self.prueba))

        self.assertTrue(University.objects.filter(pk=otra.pk).exists())
        self.assertTrue(User.objects.filter(university=otra).exists())

    def test_responde_404_si_no_existe(self):
        self.assertEqual(self.client.delete(f'{UNIVERSITIES_URL}999/').status_code, 404)


class DeactivatedUniversityAccessTests(UniversityApiTestCase):
    """E1-06 · Los usuarios de la universidad retirada no pueden continuar accediendo."""

    def test_un_usuario_con_sesion_abierta_pierde_el_acceso(self):
        user_client = APIClient()
        user_client.force_login(self.add_user(self.prueba))
        self.assertTrue(user_client.get('/api/accounts/session/').json()['authenticated'])

        self.client.post(university_url(self.prueba, 'deactivate/'))

        self.assertFalse(user_client.get('/api/accounts/session/').json()['authenticated'])

    def test_recupera_el_acceso_al_reactivar_la_universidad(self):
        user_client = APIClient()
        user_client.force_login(self.add_user(self.prueba))
        self.client.post(university_url(self.prueba, 'deactivate/'))

        self.client.post(university_url(self.prueba, 'activate/'))

        self.assertTrue(user_client.get('/api/accounts/session/').json()['authenticated'])
