import os
import time
from io import StringIO
from pathlib import Path
from unittest import mock

from django.contrib.auth import authenticate
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.response import Response
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate
from rest_framework.views import APIView

from .models import Role, RoleAssignment, User
from .permissions import IsSuperAdmin
from .views import LOGIN_ERROR

DEMO_FIXTURE = Path(__file__).resolve().parent / 'fixtures' / 'demo.json'

SESSION_URL = '/api/accounts/session/'
LOGIN_URL = '/api/accounts/superadmin/login/'
LOGOUT_URL = '/api/accounts/superadmin/logout/'
PASSWORD = 'clave-segura-123'


class UserTests(TestCase):
    def test_guarda_el_correo_en_minusculas(self):
        user = User.objects.create_user('Rodolfo.Bertens@UAndes.cl')

        self.assertEqual(user.email, 'rodolfo.bertens@uandes.cl')

    def test_calcula_username_con_la_parte_antes_del_arroba(self):
        user = User.objects.create_user('rbertens@uandes.cl')

        self.assertEqual(user.username, 'rbertens')

    def test_recalcula_username_al_cambiar_el_correo(self):
        user = User.objects.create_user('rbertens@uandes.cl')

        user.email = 'rodolfo@uandes.cl'
        user.save()
        user.refresh_from_db()

        self.assertEqual(user.username, 'rodolfo')

    def test_recalcula_username_al_guardar_solo_el_correo(self):
        user = User.objects.create_user('rbertens@uandes.cl')

        user.email = 'rodolfo@uandes.cl'
        user.save(update_fields=['email'])
        user.refresh_from_db()

        self.assertEqual(user.username, 'rodolfo')

    def test_inicia_sesion_con_el_correo_sin_importar_mayusculas(self):
        User.objects.create_user('rbertens@uandes.cl', 'clave-segura-123')

        user = authenticate(email='RBertens@UAndes.cl', password='clave-segura-123')

        self.assertIsNotNone(user)

    def test_no_permite_dos_usuarios_con_el_mismo_correo(self):
        User.objects.create_user('rbertens@uandes.cl')

        with self.assertRaises(IntegrityError), transaction.atomic():
            User.objects.create_user('RBERTENS@uandes.cl')

    def test_rechaza_un_correo_cuyo_username_ya_existe(self):
        User.objects.create_user('rbertens@uandes.cl')
        user = User(email='rbertens@uchile.cl')
        user.set_unusable_password()

        with self.assertRaises(ValidationError) as context:
            user.full_clean(exclude=['username'])

        self.assertIn('email', context.exception.message_dict)


class RoleAssignmentTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('superadmin@example.com')

    def test_has_role_indica_si_el_usuario_tiene_el_rol(self):
        self.assertFalse(self.user.has_role(Role.SUPERADMIN))

        RoleAssignment.objects.create(user=self.user, role=Role.SUPERADMIN)

        self.assertTrue(self.user.has_role(Role.SUPERADMIN))

    def test_por_ahora_solo_se_puede_asignar_superadmin(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            RoleAssignment.objects.create(user=self.user, role=Role.PROFESSOR)

    def test_informa_el_rol_no_permitido_al_validar(self):
        assignment = RoleAssignment(user=self.user, role=Role.PROFESSOR)

        with self.assertRaises(ValidationError):
            assignment.full_clean()

    def test_no_asigna_dos_veces_el_mismo_rol(self):
        RoleAssignment.objects.create(user=self.user, role=Role.SUPERADMIN)

        with self.assertRaises(IntegrityError), transaction.atomic():
            RoleAssignment.objects.create(user=self.user, role=Role.SUPERADMIN)


@mock.patch.dict(os.environ, {'DJANGO_SUPERADMIN_PASSWORD': 'clave-segura-123'})
class CrearSuperadminTests(TestCase):
    def crear(self, email='SuperAdmin@example.com'):
        call_command('crear_superadmin', email, stdout=StringIO())

    def test_crea_el_superadmin_con_su_rol_y_contrasena(self):
        self.crear()

        user = User.objects.get(email='superadmin@example.com')
        self.assertTrue(user.has_role(Role.SUPERADMIN))
        self.assertTrue(user.check_password('clave-segura-123'))

    def test_el_superadmin_no_es_superusuario_de_django(self):
        self.crear()

        user = User.objects.get(email='superadmin@example.com')
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)

    def test_si_ya_existe_actualiza_la_contrasena_sin_duplicar(self):
        self.crear()
        with mock.patch.dict(os.environ, {'DJANGO_SUPERADMIN_PASSWORD': 'otra-clave-segura-456'}):
            self.crear()

        user = User.objects.get(email='superadmin@example.com')
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(user.role_assignments.count(), 1)
        self.assertTrue(user.check_password('otra-clave-segura-456'))

    def test_asigna_el_rol_a_un_usuario_existente(self):
        User.objects.create_user('superadmin@example.com')

        self.crear()

        self.assertTrue(User.objects.get(email='superadmin@example.com').has_role(Role.SUPERADMIN))

    def test_falla_sin_la_variable_de_entorno(self):
        with mock.patch.dict(os.environ):
            del os.environ['DJANGO_SUPERADMIN_PASSWORD']
            with self.assertRaises(CommandError):
                self.crear()

    def test_falla_con_una_contrasena_debil(self):
        with mock.patch.dict(os.environ, {'DJANGO_SUPERADMIN_PASSWORD': '1234'}):
            with self.assertRaises(CommandError):
                self.crear()

        self.assertFalse(User.objects.exists())

    def test_falla_con_un_correo_invalido(self):
        with self.assertRaises(CommandError):
            self.crear('no-es-un-correo')

        self.assertFalse(User.objects.exists())


class DemoFixtureTests(TestCase):
    def test_carga_un_superadmin_para_desarrollo(self):
        call_command('loaddata', DEMO_FIXTURE, verbosity=0)

        user = authenticate(email='superadmin@example.com', password='superadmin')
        self.assertIsNotNone(user)
        self.assertTrue(user.has_role(Role.SUPERADMIN))

    def test_se_puede_cargar_mas_de_una_vez(self):
        call_command('loaddata', DEMO_FIXTURE, verbosity=0)
        call_command('loaddata', DEMO_FIXTURE, verbosity=0)

        self.assertEqual(User.objects.filter(email='superadmin@example.com').count(), 1)
        self.assertEqual(RoleAssignment.objects.count(), 1)


class UserAdminTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser('admin@example.com', 'clave-segura-123')
        self.client.force_login(self.admin)

    def test_las_paginas_del_admin_cargan(self):
        for url in ['/admin/accounts/user/', '/admin/accounts/user/add/', f'/admin/accounts/user/{self.admin.pk}/change/']:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)

    def test_crea_un_usuario_con_su_correo(self):
        self.client.post('/admin/accounts/user/add/', {
            'email': 'Nuevo@Example.com',
            'usable_password': 'true',
            'password1': 'clave-segura-123',
            'password2': 'clave-segura-123',
            'role_assignments-TOTAL_FORMS': '0',
            'role_assignments-INITIAL_FORMS': '0',
        })

        user = User.objects.get(email='nuevo@example.com')
        self.assertEqual(user.username, 'nuevo')


class SessionApiTestCase(TestCase):
    """Base de las pruebas de sesión: el cliente revisa CSRF, como el navegador."""

    def setUp(self):
        cache.clear()
        self.client = APIClient(enforce_csrf_checks=True)
        self.superadmin = User.objects.create_user('superadmin@example.com', PASSWORD)
        RoleAssignment.objects.create(user=self.superadmin, role=Role.SUPERADMIN)

    def csrf_header(self):
        if 'csrftoken' not in self.client.cookies:
            self.client.get(SESSION_URL)
        return {'HTTP_X_CSRFTOKEN': self.client.cookies['csrftoken'].value}

    def login(self, email='superadmin@example.com', password=PASSWORD, **extra):
        data = {'email': email, 'password': password}
        return self.client.post(LOGIN_URL, data, format='json', **self.csrf_header(), **extra)

    def logout(self):
        return self.client.post(LOGOUT_URL, **self.csrf_header())

    def session(self):
        return self.client.get(SESSION_URL).json()


class SessionTests(SessionApiTestCase):
    def test_sin_sesion_responde_que_no_hay_sesion(self):
        response = self.client.get(SESSION_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'authenticated': False})

    def test_entrega_la_cookie_csrf(self):
        response = self.client.get(SESSION_URL)

        self.assertIn('csrftoken', response.cookies)

    def test_con_sesion_responde_el_usuario_y_sus_roles(self):
        self.client.force_login(self.superadmin)

        self.assertEqual(self.session(), {
            'authenticated': True,
            'user': {'email': 'superadmin@example.com', 'username': 'superadmin', 'roles': ['superadmin']},
        })


class SuperadminLoginTests(SessionApiTestCase):
    def fail(self, times, **extra):
        for _ in range(times):
            self.login(password='otra-clave', **extra)

    def test_inicia_sesion_con_credenciales_validas(self):
        response = self.login()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user']['email'], 'superadmin@example.com')
        self.assertTrue(self.session()['authenticated'])

    def test_el_correo_no_distingue_mayusculas(self):
        self.assertEqual(self.login(email='SuperAdmin@Example.com').status_code, 200)

    def test_rechaza_una_contrasena_incorrecta_sin_iniciar_sesion(self):
        response = self.login(password='otra-clave')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'detail': LOGIN_ERROR})
        self.assertFalse(self.session()['authenticated'])

    def test_rechaza_un_correo_que_no_existe_con_el_mismo_mensaje(self):
        response = self.login(email='nadie@example.com')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'detail': LOGIN_ERROR})

    def test_rechaza_una_cuenta_sin_el_rol_superadmin_con_el_mismo_mensaje(self):
        User.objects.create_user('profesor@uandes.cl', PASSWORD)

        response = self.login(email='profesor@uandes.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'detail': LOGIN_ERROR})
        self.assertFalse(self.session()['authenticated'])

    def test_rechaza_una_cuenta_desactivada(self):
        self.superadmin.is_active = False
        self.superadmin.save()

        self.assertEqual(self.login().status_code, 400)

    def test_informa_los_datos_que_faltan(self):
        response = self.client.post(LOGIN_URL, {}, format='json', **self.csrf_header())

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'email', 'password'})

    def test_exige_el_token_csrf(self):
        response = self.client.post(LOGIN_URL, {'email': 'superadmin@example.com', 'password': PASSWORD}, format='json')

        self.assertEqual(response.status_code, 403)
        self.assertFalse(self.session()['authenticated'])

    def test_bloquea_despues_de_cinco_intentos_fallidos(self):
        self.fail(5)

        response = self.login()

        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json(), {'detail': 'Demasiados intentos fallidos. Intenta de nuevo en 10 minutos.'})
        self.assertIn('Retry-After', response.headers)
        self.assertFalse(self.session()['authenticated'])

    def test_con_menos_de_un_minuto_de_espera_lo_dice_en_singular(self):
        self.fail(5)

        with mock.patch('time.time', return_value=time.time() + 9 * 60 + 30):
            response = self.login()

        self.assertEqual(response.json(), {'detail': 'Demasiados intentos fallidos. Intenta de nuevo en 1 minuto.'})
        self.assertLessEqual(int(response.headers['Retry-After']), 30)

    def test_un_inicio_correcto_reinicia_el_contador(self):
        self.fail(4)
        self.login()
        self.logout()
        self.fail(4)

        self.assertEqual(self.login().status_code, 200)

    def test_el_bloqueo_es_por_correo(self):
        otro = User.objects.create_user('otro@example.com', PASSWORD)
        RoleAssignment.objects.create(user=otro, role=Role.SUPERADMIN)
        self.fail(5)

        self.assertEqual(self.login(email='otro@example.com').status_code, 200)

    def test_el_bloqueo_es_por_ip(self):
        self.fail(5, REMOTE_ADDR='10.0.0.1')

        self.assertEqual(self.login(REMOTE_ADDR='10.0.0.2').status_code, 200)

    def test_detras_de_un_proxy_usa_la_ip_que_agrega_el_proxy(self):
        self.fail(5, HTTP_X_FORWARDED_FOR='1.1.1.1, 10.0.0.1')

        # El cliente cambia la IP que inventa, pero el proxy agrega la misma.
        response = self.login(HTTP_X_FORWARDED_FOR='2.2.2.2, 10.0.0.1')

        self.assertEqual(response.status_code, 429)

    def test_el_bloqueo_dura_diez_minutos(self):
        self.fail(5)

        with mock.patch('time.time', return_value=time.time() + 10 * 60 + 1):
            self.assertEqual(self.login().status_code, 200)


class SuperadminLogoutTests(SessionApiTestCase):
    def test_cierra_la_sesion(self):
        self.login()

        response = self.logout()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(self.session()['authenticated'])

    def test_la_sesion_anterior_queda_invalidada(self):
        self.login()
        old_session = self.client.cookies['sessionid'].value

        self.logout()

        other_client = APIClient()
        other_client.cookies['sessionid'] = old_session
        self.assertFalse(other_client.get(SESSION_URL).json()['authenticated'])

    def test_responde_204_sin_sesion_iniciada(self):
        self.assertEqual(self.logout().status_code, 204)

    def test_cierra_tambien_una_sesion_institucional(self):
        self.client.force_login(User.objects.create_user('profesor@uandes.cl'))

        self.assertEqual(self.logout().status_code, 204)
        self.assertFalse(self.session()['authenticated'])

    def test_con_sesion_exige_el_token_csrf(self):
        self.login()

        response = self.client.post(LOGOUT_URL)

        self.assertEqual(response.status_code, 403)
        self.assertTrue(self.session()['authenticated'])


class SoloSuperAdminView(APIView):
    permission_classes = [IsSuperAdmin]

    def get(self, request):
        return Response({'ok': True})


class IsSuperAdminTests(TestCase):
    def get(self, user=None):
        request = APIRequestFactory().get('/')
        if user is not None:
            force_authenticate(request, user=user)
        return SoloSuperAdminView.as_view()(request)

    def test_permite_al_superadmin(self):
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)

        self.assertEqual(self.get(superadmin).status_code, 200)

    def test_rechaza_a_un_usuario_sin_el_rol(self):
        self.assertEqual(self.get(User.objects.create_user('profesor@uandes.cl')).status_code, 403)

    def test_rechaza_sin_sesion(self):
        self.assertEqual(self.get().status_code, 403)
