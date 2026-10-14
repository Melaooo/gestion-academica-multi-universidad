import os
from io import StringIO
from pathlib import Path
from unittest import mock

from django.contrib.auth import authenticate
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import IntegrityError, transaction
from django.test import TestCase

from .models import Role, RoleAssignment, User

DEMO_FIXTURE = Path(__file__).resolve().parent / 'fixtures' / 'demo.json'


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
