from django.test import TestCase
from rest_framework.test import APIClient

from institutions.models import University

from .models import Role, RoleAssignment, User
from .scoping import accessible_universities
from .serializers import UNIVERSITIES_REQUIRED
from .services import EMAIL_TAKEN
from .tests import DIRECTORIO_LOGIN_URL, PASSWORD, SESSION_URL
from .views import DIRECTORIO_NOT_FOUND

DIRECTORIO_URL = '/api/accounts/directorio/'


def detail_url(user):
    return f'{DIRECTORIO_URL}{user.pk}/'


class DirectorioAccountsTestCase(TestCase):
    """El SuperAdmin registra y administra las cuentas del Directorio y sus universidades."""

    def setUp(self):
        self.client = APIClient()
        self.superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=self.superadmin, role=Role.SUPERADMIN)
        self.client.force_login(self.superadmin)
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.cerrada = University.objects.create(name='Universidad Cerrada', domain='cerrada.cl', is_active=False)

    def register(self, email='director@example.com', password=PASSWORD, universities=None):
        if universities is None:
            universities = [self.prueba.pk]
        return self.client.post(
            DIRECTORIO_URL, {'email': email, 'password': password, 'universities': universities}, format='json'
        )

    def add_directorio(self, email='director@example.com', universities=None, is_active=True):
        user = User.objects.create_user(email, PASSWORD, is_active=is_active)
        RoleAssignment.objects.create(user=user, role=Role.DIRECTORIO)
        user.directorio_universities.set(universities if universities is not None else [self.prueba])
        return user

    def add_university_admin(self):
        user = User.objects.create_user('admin@prueba.cl', PASSWORD, university=self.prueba)
        RoleAssignment.objects.create(user=user, role=Role.UNIVERSITY_ADMIN)
        return user

    def directorio_login(self, email='director@example.com', password=PASSWORD):
        return APIClient().post(DIRECTORIO_LOGIN_URL, {'email': email, 'password': password}, format='json')


class RegisterDirectorioTests(DirectorioAccountsTestCase):
    def test_registra_un_directorio_con_su_contrasena_inicial_y_sus_universidades(self):
        response = self.register(universities=[self.prueba.pk, self.ensayo.pk])

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data['email'], 'director@example.com')
        self.assertTrue(data['is_active'])
        self.assertNotIn('password', data)
        self.assertEqual(data['universities'], [
            {'id': self.ensayo.pk, 'name': 'Universidad de Ensayo', 'is_active': True},
            {'id': self.prueba.pk, 'name': 'Universidad de Prueba', 'is_active': True},
        ])
        user = User.objects.get(email='director@example.com')
        self.assertTrue(user.has_role(Role.DIRECTORIO))
        self.assertIsNone(user.university)
        self.assertTrue(user.check_password(PASSWORD))
        self.assertEqual(set(accessible_universities(user)), {self.prueba, self.ensayo})

    def test_el_directorio_registrado_entra_por_su_inicio_de_sesion(self):
        self.register()

        response = self.directorio_login()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user']['email'], 'director@example.com')

    def test_el_correo_se_guarda_en_minusculas(self):
        self.register(email='Director@Example.com')

        self.assertTrue(User.objects.filter(email='director@example.com').exists())

    def test_exige_al_menos_una_universidad(self):
        response = self.register(universities=[])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'universities': [UNIVERSITIES_REQUIRED]})
        self.assertFalse(User.objects.filter(email='director@example.com').exists())

    def test_exige_las_universidades(self):
        response = self.client.post(DIRECTORIO_URL, {'email': 'director@example.com', 'password': PASSWORD}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertIn('universities', response.json())

    def test_no_agrega_una_universidad_desactivada(self):
        response = self.register(universities=[self.prueba.pk, self.cerrada.pk])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'universities': ['Universidad Cerrada está desactivada.']})
        self.assertFalse(User.objects.filter(email='director@example.com').exists())

    def test_rechaza_una_universidad_que_no_existe(self):
        response = self.register(universities=[self.prueba.pk, 999999])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'universities': ['La universidad no existe.']})

    def test_rechaza_un_correo_que_ya_tiene_cuenta(self):
        self.add_university_admin()

        response = self.register(email='admin@prueba.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['email'], [EMAIL_TAKEN])

    def test_rechaza_la_misma_parte_antes_del_arroba_que_otra_cuenta_sin_universidad(self):
        # El SuperAdmin tampoco tiene universidad, y su usuario es «superadmin».
        response = self.register(email='superadmin@otro.cl')

        self.assertEqual(response.status_code, 400)
        self.assertIn('email', response.json())
        self.assertFalse(User.objects.filter(email='superadmin@otro.cl').exists())

    def test_rechaza_una_contrasena_debil_sin_crear_la_cuenta(self):
        response = self.register(password='123')

        self.assertEqual(response.status_code, 400)
        self.assertIn('password', response.json())
        self.assertFalse(User.objects.filter(email='director@example.com').exists())


class ListDirectorioTests(DirectorioAccountsTestCase):
    def test_lista_solo_las_cuentas_del_directorio_con_su_estado_y_sus_universidades(self):
        self.add_directorio('zeta@example.com', universities=[self.ensayo], is_active=False)
        self.add_directorio('alfa@example.com', universities=[self.prueba, self.cerrada])
        self.add_university_admin()

        response = self.client.get(DIRECTORIO_URL)

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual([account['email'] for account in data], ['alfa@example.com', 'zeta@example.com'])
        self.assertEqual([account['is_active'] for account in data], [True, False])
        self.assertEqual(data[0]['universities'], [
            {'id': self.cerrada.pk, 'name': 'Universidad Cerrada', 'is_active': False},
            {'id': self.prueba.pk, 'name': 'Universidad de Prueba', 'is_active': True},
        ])

    def test_sin_cuentas_responde_una_lista_vacia(self):
        self.assertEqual(self.client.get(DIRECTORIO_URL).json(), [])

    def test_muestra_una_cuenta(self):
        directorio = self.add_directorio()

        response = self.client.get(detail_url(directorio))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['email'], 'director@example.com')
        self.assertEqual([u['id'] for u in response.json()['universities']], [self.prueba.pk])


class EditDirectorioTests(DirectorioAccountsTestCase):
    def setUp(self):
        super().setUp()
        self.directorio = self.add_directorio()

    def edit(self, data, user=None):
        return self.client.patch(detail_url(user or self.directorio), data, format='json')

    def test_cambia_las_universidades(self):
        response = self.edit({'universities': [self.ensayo.pk]})

        self.assertEqual(response.status_code, 200)
        self.assertEqual([u['id'] for u in response.json()['universities']], [self.ensayo.pk])
        self.assertEqual(set(accessible_universities(self.directorio)), {self.ensayo})

    def test_conserva_una_universidad_que_se_desactivo_despues(self):
        self.prueba.is_active = False
        self.prueba.save()

        response = self.edit({'universities': [self.prueba.pk, self.ensayo.pk]})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(accessible_universities(self.directorio)), {self.prueba, self.ensayo})

    def test_no_agrega_una_universidad_desactivada(self):
        response = self.edit({'universities': [self.prueba.pk, self.cerrada.pk]})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'universities': ['Universidad Cerrada está desactivada.']})
        self.assertEqual(set(accessible_universities(self.directorio)), {self.prueba})

    def test_exige_al_menos_una_universidad(self):
        response = self.edit({'universities': []})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'universities': [UNIVERSITIES_REQUIRED]})
        self.assertEqual(set(accessible_universities(self.directorio)), {self.prueba})

    def test_no_cambia_el_correo_ni_la_contrasena(self):
        for field, value in [('email', 'otro@example.com'), ('password', 'otra-clave-segura-456')]:
            with self.subTest(field=field):
                response = self.edit({field: value, 'universities': [self.ensayo.pk]})

                self.assertEqual(response.status_code, 400)
                self.assertEqual(list(response.json()), [field])
        self.directorio.refresh_from_db()
        self.assertEqual(self.directorio.email, 'director@example.com')
        self.assertTrue(self.directorio.check_password(PASSWORD))
        self.assertEqual(set(accessible_universities(self.directorio)), {self.prueba})

    def test_se_puede_editar_una_cuenta_desactivada(self):
        self.directorio.is_active = False
        self.directorio.save()

        response = self.edit({'universities': [self.ensayo.pk]})

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])

    def test_una_cuenta_que_no_es_del_directorio_responde_404(self):
        admin = self.add_university_admin()

        response = self.edit({'universities': [self.ensayo.pk]}, user=admin)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': DIRECTORIO_NOT_FOUND})
        self.assertFalse(admin.directorio_universities.exists())

    def test_una_cuenta_que_no_existe_responde_404(self):
        response = self.client.get(f'{DIRECTORIO_URL}999999/')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': DIRECTORIO_NOT_FOUND})


class DeactivateDirectorioTests(DirectorioAccountsTestCase):
    def setUp(self):
        super().setUp()
        self.directorio = self.add_directorio()

    def test_desactivada_pierde_el_acceso_en_la_siguiente_solicitud(self):
        own_client = APIClient()
        own_client.force_login(self.directorio)

        response = self.client.post(f'{detail_url(self.directorio)}deactivate/')

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.assertFalse(own_client.get(SESSION_URL).json()['authenticated'])
        self.assertEqual(self.directorio_login().status_code, 400)

    def test_reactivada_vuelve_a_entrar(self):
        self.client.post(f'{detail_url(self.directorio)}deactivate/')

        response = self.client.post(f'{detail_url(self.directorio)}activate/')

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.assertEqual(self.directorio_login().status_code, 200)

    def test_no_desactiva_una_cuenta_que_no_es_del_directorio(self):
        admin = self.add_university_admin()

        response = self.client.post(f'{detail_url(admin)}deactivate/')

        self.assertEqual(response.status_code, 404)
        admin.refresh_from_db()
        self.assertTrue(admin.is_active)


class DirectorioPermissionTests(DirectorioAccountsTestCase):
    """Solo el SuperAdmin administra las cuentas del Directorio, ni siquiera el propio Directorio."""

    def requests(self):
        directorio = self.add_directorio('otro@example.com')
        url = detail_url(directorio)
        return [
            ('get', DIRECTORIO_URL, None),
            ('post', DIRECTORIO_URL, {'email': 'nuevo@example.com', 'password': PASSWORD, 'universities': [self.prueba.pk]}),
            ('get', url, None),
            ('patch', url, {'universities': [self.ensayo.pk]}),
            ('post', f'{url}deactivate/', None),
            ('post', f'{url}activate/', None),
        ]

    def assert_forbidden(self, client):
        for method, url, data in self.requests():
            with self.subTest(method=method, url=url):
                response = getattr(client, method)(url, data, format='json')
                self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.filter(email='nuevo@example.com').exists())

    def test_sin_sesion_responde_403(self):
        self.assert_forbidden(APIClient())

    def test_el_admin_de_universidad_recibe_403(self):
        client = APIClient()
        client.force_login(self.add_university_admin())

        self.assert_forbidden(client)

    def test_el_directorio_recibe_403(self):
        client = APIClient()
        client.force_login(self.add_directorio())

        self.assert_forbidden(client)
