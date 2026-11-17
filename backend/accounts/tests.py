import os
import time
from io import StringIO
from pathlib import Path
from unittest import mock

from django.contrib.auth import authenticate
from django.contrib.auth.models import AnonymousUser
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import DataError, IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase, TransactionTestCase
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate
from rest_framework.views import APIView

from institutions.models import Palette, University
from organization.models import Faculty, Program

from .authentication import ActiveUniversitySessionAuthentication
from .management.commands.preparar_demo import DEMO_SUPERADMIN_EMAIL, Command as PrepararDemo
from .models import DemoReset, Role, RoleAssignment, User
from .permissions import HasRole, IsSuperAdmin
from .scoping import filter_by_university
from .services import create_account
from .views import LOGIN_ERROR

# Los usuarios de prueba de accounts pertenecen a la universidad de prueba de institutions.
BACKEND_DIR = Path(__file__).resolve().parent.parent
DEMO_FIXTURES = [
    BACKEND_DIR / 'institutions' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'accounts' / 'fixtures' / 'demo.json',
]

SESSION_URL = '/api/accounts/session/'
LOGIN_URL = '/api/accounts/superadmin/login/'
LOGOUT_URL = '/api/accounts/superadmin/logout/'
INSTITUTIONAL_LOGIN_URL = '/api/accounts/login/'
INSTITUTIONAL_LOGOUT_URL = '/api/accounts/logout/'
DIRECTORIO_LOGIN_URL = '/api/accounts/directorio/login/'
DIRECTORIO_LOGOUT_URL = '/api/accounts/directorio/logout/'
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


class UserUniversityTests(TestCase):
    def setUp(self):
        self.uandes = University.objects.create(name='Universidad de los Andes', domain='uandes.cl')
        self.uchile = University.objects.create(name='Universidad de Chile', domain='uchile.cl')

    def build(self, email, university):
        user = User(email=email, university=university)
        user.set_unusable_password()
        return user

    def test_el_mismo_username_puede_estar_en_dos_universidades(self):
        User.objects.create_user('rbertens@uandes.cl', university=self.uandes)

        self.build('rbertens@uchile.cl', self.uchile).full_clean(exclude=['username'])

    def test_el_username_no_se_repite_dentro_de_una_universidad(self):
        User.objects.create_user('rbertens@uandes.cl', university=self.uandes)

        with self.assertRaises(IntegrityError), transaction.atomic():
            User.objects.create_user('rbertens@otro.cl', university=self.uandes)

    def test_el_correo_debe_ser_del_dominio_de_su_universidad(self):
        with self.assertRaises(ValidationError) as context:
            self.build('rbertens@uchile.cl', self.uandes).full_clean(exclude=['username'])

        self.assertIn('email', context.exception.message_dict)

    def test_acepta_el_correo_del_dominio_de_su_universidad(self):
        self.build('rbertens@UAndes.cl', self.uandes).full_clean(exclude=['username'])


class RoleAssignmentTests(TestCase):
    def setUp(self):
        self.university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.user = User.objects.create_user('superadmin@example.com')
        self.university_user = User.objects.create_user('profesor@prueba.cl', university=self.university)

    def test_has_role_indica_si_el_usuario_tiene_el_rol(self):
        self.assertFalse(self.user.has_role(Role.SUPERADMIN))

        RoleAssignment.objects.create(user=self.user, role=Role.SUPERADMIN)

        self.assertTrue(self.user.has_role(Role.SUPERADMIN))

    def test_asigna_roles_de_universidad_a_un_usuario_con_universidad(self):
        for role in [Role.UNIVERSITY_ADMIN, Role.PROFESSOR, Role.STUDENT, Role.TEACHING_ASSISTANT, Role.GRADER]:
            with self.subTest(role=role):
                RoleAssignment.objects.create(user=self.university_user, role=role)

    def test_un_rol_de_universidad_exige_universidad(self):
        with self.assertRaises(ValidationError):
            RoleAssignment.objects.create(user=self.user, role=Role.PROFESSOR)

        self.assertFalse(RoleAssignment.objects.exists())

    def test_el_superadmin_no_tiene_universidad(self):
        with self.assertRaises(ValidationError):
            RoleAssignment.objects.create(user=self.university_user, role=Role.SUPERADMIN)

    def test_el_directorio_no_tiene_universidad(self):
        with self.assertRaises(ValidationError):
            RoleAssignment.objects.create(user=self.university_user, role=Role.DIRECTORIO)

    def test_el_directorio_se_asigna_sin_universidad(self):
        RoleAssignment.objects.create(user=self.user, role=Role.DIRECTORIO)

        self.assertTrue(self.user.has_role(Role.DIRECTORIO))

    def make_program(self, university=None):
        faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=university or self.university)
        return Program.objects.create(name='Ingeniería Civil', faculty=faculty)

    def test_admin_de_carrera_se_asigna_con_una_carrera_de_su_universidad(self):
        program = self.make_program()

        assignment = RoleAssignment.objects.create(
            user=self.university_user, role=Role.PROGRAM_ADMIN, program=program
        )

        self.assertEqual(assignment.program, program)
        self.assertTrue(self.university_user.has_role(Role.PROGRAM_ADMIN))

    def test_admin_de_carrera_exige_carrera(self):
        with self.assertRaises(ValidationError) as context:
            RoleAssignment.objects.create(user=self.university_user, role=Role.PROGRAM_ADMIN)

        self.assertIn('program', context.exception.message_dict)
        self.assertFalse(RoleAssignment.objects.exists())

    def test_la_carrera_debe_ser_de_la_universidad_del_usuario(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        program = self.make_program(otra)

        with self.assertRaises(ValidationError) as context:
            RoleAssignment.objects.create(user=self.university_user, role=Role.PROGRAM_ADMIN, program=program)

        self.assertIn('program', context.exception.message_dict)

    def test_los_demas_roles_no_llevan_carrera(self):
        program = self.make_program()

        with self.assertRaises(ValidationError) as context:
            RoleAssignment.objects.create(user=self.university_user, role=Role.PROFESSOR, program=program)

        self.assertIn('program', context.exception.message_dict)

    def test_la_base_de_datos_rechaza_un_admin_de_carrera_sin_carrera(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            RoleAssignment.objects.bulk_create(
                [RoleAssignment(user=self.university_user, role=Role.PROGRAM_ADMIN)]
            )

    def test_la_base_de_datos_rechaza_una_carrera_en_otro_rol(self):
        program = self.make_program()

        with self.assertRaises(IntegrityError), transaction.atomic():
            RoleAssignment.objects.bulk_create(
                [RoleAssignment(user=self.university_user, role=Role.PROFESSOR, program=program)]
            )

    def test_una_carrera_con_admin_no_se_puede_eliminar(self):
        program = self.make_program()
        RoleAssignment.objects.create(user=self.university_user, role=Role.PROGRAM_ADMIN, program=program)

        with self.assertRaises(ProtectedError):
            program.delete()

    def test_admin_de_facultad_se_asigna_con_una_facultad_de_su_universidad(self):
        faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=self.university)

        assignment = RoleAssignment.objects.create(
            user=self.university_user, role=Role.FACULTY_ADMIN, faculty=faculty
        )

        self.assertEqual(assignment.faculty, faculty)
        self.assertTrue(self.university_user.has_role(Role.FACULTY_ADMIN))

    def test_admin_de_facultad_exige_facultad(self):
        with self.assertRaises(ValidationError) as context:
            RoleAssignment.objects.create(user=self.university_user, role=Role.FACULTY_ADMIN)

        self.assertIn('faculty', context.exception.message_dict)
        self.assertFalse(RoleAssignment.objects.exists())

    def test_la_facultad_debe_ser_de_la_universidad_del_usuario(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        faculty = Faculty.objects.create(name='Facultad de Derecho', university=otra)

        with self.assertRaises(ValidationError) as context:
            RoleAssignment.objects.create(user=self.university_user, role=Role.FACULTY_ADMIN, faculty=faculty)

        self.assertIn('faculty', context.exception.message_dict)

    def test_los_demas_roles_no_llevan_facultad(self):
        faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=self.university)

        with self.assertRaises(ValidationError) as context:
            RoleAssignment.objects.create(user=self.university_user, role=Role.PROFESSOR, faculty=faculty)

        self.assertIn('faculty', context.exception.message_dict)

    def test_la_base_de_datos_rechaza_un_admin_de_facultad_sin_facultad(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            RoleAssignment.objects.bulk_create(
                [RoleAssignment(user=self.university_user, role=Role.FACULTY_ADMIN)]
            )

    def test_la_base_de_datos_rechaza_una_facultad_en_otro_rol(self):
        faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=self.university)

        with self.assertRaises(IntegrityError), transaction.atomic():
            RoleAssignment.objects.bulk_create(
                [RoleAssignment(user=self.university_user, role=Role.PROFESSOR, faculty=faculty)]
            )

    def test_una_facultad_con_admin_no_se_puede_eliminar(self):
        faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=self.university)
        RoleAssignment.objects.create(user=self.university_user, role=Role.FACULTY_ADMIN, faculty=faculty)

        with self.assertRaises(ProtectedError):
            faculty.delete()

    def test_informa_el_error_al_validar(self):
        assignment = RoleAssignment(user=self.user, role=Role.PROFESSOR)

        with self.assertRaises(ValidationError) as context:
            assignment.full_clean()

        self.assertIn('role', context.exception.message_dict)

    def test_no_asigna_dos_veces_el_mismo_rol(self):
        RoleAssignment.objects.create(user=self.user, role=Role.SUPERADMIN)

        with self.assertRaises(ValidationError):
            RoleAssignment.objects.create(user=self.user, role=Role.SUPERADMIN)


class CreateAccountTests(TestCase):
    def setUp(self):
        self.university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')

    def create(self, email='Admin@Prueba.cl', password=PASSWORD, role=Role.UNIVERSITY_ADMIN):
        return create_account(email, self.university, role, password)

    def assert_errors(self, fields, **kwargs):
        with self.assertRaises(ValidationError) as context:
            self.create(**kwargs)
        self.assertEqual(set(context.exception.message_dict), fields)
        return context.exception.message_dict

    def test_crea_la_cuenta_con_su_universidad_rol_y_contrasena(self):
        user = self.create()

        self.assertEqual(user.email, 'admin@prueba.cl')
        self.assertEqual(user.university, self.university)
        self.assertTrue(user.has_role(Role.UNIVERSITY_ADMIN))
        self.assertEqual(authenticate(email='admin@prueba.cl', password=PASSWORD), user)

    def test_el_correo_debe_ser_del_dominio_de_la_universidad(self):
        self.assert_errors({'email'}, email='admin@otra.cl')

        self.assertFalse(User.objects.exists())

    def test_crea_un_admin_de_facultad_con_su_facultad(self):
        faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=self.university)

        user = create_account('decano@prueba.cl', self.university, Role.FACULTY_ADMIN, PASSWORD, faculty=faculty)

        self.assertEqual(user.role_assignments.get().faculty, faculty)

    def test_un_admin_de_facultad_sin_facultad_no_crea_la_cuenta(self):
        self.assert_errors({'faculty'}, role=Role.FACULTY_ADMIN)

        self.assertFalse(User.objects.exists())

    def test_una_facultad_de_otra_universidad_no_crea_la_cuenta(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        faculty = Faculty.objects.create(name='Facultad de Derecho', university=otra)

        with self.assertRaises(ValidationError) as context:
            create_account('decano@prueba.cl', self.university, Role.FACULTY_ADMIN, PASSWORD, faculty=faculty)

        self.assertEqual(set(context.exception.message_dict), {'faculty'})
        self.assertFalse(User.objects.exists())

    def test_no_permite_un_correo_que_ya_tiene_cuenta(self):
        self.create()

        errors = self.assert_errors({'email'}, email='ADMIN@prueba.cl')

        self.assertEqual(errors['email'], ['Ya existe una cuenta con este correo.'])

    def test_rechaza_una_contrasena_debil(self):
        self.assert_errors({'password'}, password='1234')

        self.assertFalse(User.objects.exists())

    def test_informa_todos_los_errores_juntos(self):
        self.assert_errors({'email', 'password'}, email='admin@otra.cl', password='1234')

    def test_si_el_rol_no_corresponde_no_crea_la_cuenta(self):
        self.assert_errors({'role'}, role=Role.SUPERADMIN)

        self.assertFalse(User.objects.exists())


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

    def test_falla_si_el_correo_es_de_un_usuario_con_universidad(self):
        university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        User.objects.create_user('profesor@prueba.cl', university=university)

        with self.assertRaises(CommandError):
            self.crear('profesor@prueba.cl')

        self.assertFalse(RoleAssignment.objects.exists())


class DemoFixtureTests(TestCase):
    def load(self):
        call_command('loaddata', *DEMO_FIXTURES, verbosity=0)

    def test_carga_un_superadmin_para_desarrollo(self):
        self.load()

        user = authenticate(email='superadmin@example.com', password='super-admin')
        self.assertIsNotNone(user)
        self.assertTrue(user.has_role(Role.SUPERADMIN))

    def test_carga_un_admin_de_la_universidad_de_prueba(self):
        self.load()

        user = authenticate(email='admin@prueba.cl', password='admin-prueba')
        self.assertIsNotNone(user)
        self.assertEqual(user.university.domain, 'prueba.cl')
        self.assertTrue(user.has_role(Role.UNIVERSITY_ADMIN))

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(User.objects.filter(email__in=['superadmin@example.com', 'admin@prueba.cl']).count(), 2)
        self.assertEqual(RoleAssignment.objects.count(), 4)
        self.assertEqual(University.objects.filter(domain='prueba.cl').count(), 1)

    def test_carga_un_admin_de_la_universidad_de_ensayo(self):
        self.load()

        user = authenticate(email='admin@ensayo.cl', password='admin-ensayo')
        self.assertIsNotNone(user)
        self.assertEqual(user.university.domain, 'ensayo.cl')
        self.assertTrue(user.has_role(Role.UNIVERSITY_ADMIN))



class PrepararDemoTests(TransactionTestCase):
    """
    preparar_demo vacía la base con TRUNCATE, y PostgreSQL no lo permite dentro de la
    transacción de un TestCase después de insertar filas. Por eso estas pruebas usan
    TransactionTestCase.
    """

    def preparar(self, value=None, empty=None):
        with mock.patch.dict(os.environ):
            for name, env_value in (('DJANGO_RESET_DEMO', value), ('DJANGO_EMPTY_DATABASE', empty)):
                if env_value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = env_value
            output = StringIO()
            call_command('preparar_demo', stdout=output)
        return output.getvalue()

    def otra_universidad(self):
        return University.objects.create(name='Universidad de Otra', domain='otra.cl')

    def crear_superadmin_del_servicio(self):
        output = StringIO()
        with mock.patch.dict(os.environ, {'DJANGO_SUPERADMIN_PASSWORD': 'clave-del-panel-123'}):
            call_command('crear_superadmin', 'panel@example.org', stdout=output)
        return output.getvalue()

    def assert_superadmin_de_prueba_desactivado(self):
        user = User.objects.get(email=DEMO_SUPERADMIN_EMAIL)
        self.assertFalse(user.is_active)
        self.assertFalse(user.has_usable_password())
        self.assertIsNone(authenticate(email=DEMO_SUPERADMIN_EMAIL, password='super-admin'))

    def test_carga_los_datos_de_prueba_si_no_hay_universidades(self):
        self.preparar()

        self.assertTrue(University.objects.filter(domain='prueba.cl').exists())
        self.assertIsNotNone(authenticate(email='admin@prueba.cl', password='admin-prueba'))

    def test_no_carga_nada_si_ya_hay_una_universidad(self):
        self.otra_universidad()

        self.preparar()

        self.assertFalse(University.objects.filter(domain='prueba.cl').exists())

    def test_un_valor_vacio_no_limpia_la_base(self):
        self.otra_universidad()

        self.preparar('  ')

        self.assertTrue(University.objects.filter(domain='otra.cl').exists())
        self.assertFalse(DemoReset.objects.exists())

    def test_un_valor_nuevo_vacia_la_base_y_carga_los_datos_de_prueba(self):
        self.otra_universidad()

        self.preparar('2026-11-16')

        self.assertFalse(University.objects.filter(domain='otra.cl').exists())
        self.assertTrue(University.objects.filter(domain='prueba.cl').exists())
        self.assertEqual(DemoReset.objects.get().value, '2026-11-16')

    def test_el_mismo_valor_no_vuelve_a_limpiar(self):
        self.preparar('2026-11-16')
        self.otra_universidad()

        self.preparar('2026-11-16')

        self.assertTrue(University.objects.filter(domain='otra.cl').exists())

    def test_otro_valor_vuelve_a_limpiar(self):
        self.preparar('2026-11-16')
        self.otra_universidad()

        self.preparar('2026-11-17')

        self.assertFalse(University.objects.filter(domain='otra.cl').exists())
        self.assertEqual(DemoReset.objects.get().value, '2026-11-17')

    def test_si_la_carga_falla_no_borra_nada(self):
        self.otra_universidad()

        with mock.patch.object(PrepararDemo, 'load', side_effect=CommandError('fixture inválido')):
            with self.assertRaises(CommandError):
                self.preparar('2026-11-16')

        self.assertTrue(University.objects.filter(domain='otra.cl').exists())
        self.assertFalse(DemoReset.objects.exists())

    def test_arrancar_varias_veces_sin_la_variable_no_borra_ni_recarga_nada(self):
        self.preparar()
        self.otra_universidad()
        admin = User.objects.get(email='admin@prueba.cl')
        admin.set_password('clave-cambiada-123')
        admin.save()

        self.preparar()
        output = self.preparar()

        self.assertTrue(University.objects.filter(domain='otra.cl').exists())
        self.assertTrue(User.objects.get(email='admin@prueba.cl').check_password('clave-cambiada-123'))
        self.assertFalse(DemoReset.objects.exists())
        self.assertNotIn('SuperAdmin de prueba desactivado', output)

    def test_el_superadmin_de_prueba_es_el_del_fixture(self):
        call_command('loaddata', 'demo', verbosity=0)

        self.assertTrue(User.objects.get(email=DEMO_SUPERADMIN_EMAIL).has_role(Role.SUPERADMIN))

    def test_desactiva_el_superadmin_de_prueba_al_cargar_la_base_vacia(self):
        self.preparar()

        self.assert_superadmin_de_prueba_desactivado()

    def test_desactiva_el_superadmin_de_prueba_al_limpiar_la_base(self):
        self.preparar('2026-11-16')

        self.assert_superadmin_de_prueba_desactivado()

    def test_desactiva_el_superadmin_de_prueba_cargado_antes_sin_borrar_nada(self):
        call_command('loaddata', 'demo', verbosity=0)

        output = self.preparar()

        self.assert_superadmin_de_prueba_desactivado()
        self.assertTrue(University.objects.filter(domain='prueba.cl').exists())
        self.assertIn(f'SuperAdmin de prueba desactivado: {DEMO_SUPERADMIN_EMAIL}.', output)

    def test_desactiva_el_superadmin_de_prueba_aunque_la_carga_falle(self):
        call_command('loaddata', 'demo', verbosity=0)

        with mock.patch.object(PrepararDemo, 'load', side_effect=CommandError('fixture inválido')):
            with self.assertRaises(CommandError):
                self.preparar('2026-11-16')

        self.assert_superadmin_de_prueba_desactivado()
        self.assertTrue(University.objects.filter(domain='prueba.cl').exists())
        self.assertFalse(DemoReset.objects.exists())

    def test_si_la_limpieza_falla_en_la_base_no_borra_nada_ni_informa_lo_deshecho(self):
        # Un valor de más de 100 caracteres no cabe en DemoReset: PostgreSQL falla después
        # de vaciar y cargar, dentro de la misma transacción.
        self.otra_universidad()
        output = StringIO()

        with mock.patch.dict(os.environ, {'DJANGO_RESET_DEMO': 'x' * 101}):
            with self.assertRaises(DataError):
                call_command('preparar_demo', stdout=output)

        self.assertTrue(University.objects.filter(domain='otra.cl').exists())
        self.assertFalse(User.objects.exists())
        self.assertFalse(DemoReset.objects.exists())
        self.assertNotIn('SuperAdmin de prueba desactivado', output.getvalue())

    def test_si_no_se_puede_desactivar_el_superadmin_de_prueba_no_carga_nada(self):
        with mock.patch.object(PrepararDemo, 'disable_demo_superadmin', side_effect=RuntimeError('falla')):
            with self.assertRaises(RuntimeError):
                self.preparar('2026-11-16')

        self.assertFalse(University.objects.exists())
        self.assertFalse(User.objects.exists())
        self.assertFalse(DemoReset.objects.exists())

    def test_no_desactiva_el_superadmin_del_servicio(self):
        self.crear_superadmin_del_servicio()

        self.preparar()

        self.assertIsNotNone(authenticate(email='panel@example.org', password='clave-del-panel-123'))

    def test_el_superadmin_del_servicio_se_vuelve_a_crear_despues_de_limpiar(self):
        # El orden de start.sh: preparar_demo y después crear_superadmin, si la cuenta no existe.
        self.crear_superadmin_del_servicio()

        output = self.preparar('2026-11-16')
        self.assertFalse(User.objects.filter(email='panel@example.org').exists())
        output += self.crear_superadmin_del_servicio()

        user = authenticate(email='panel@example.org', password='clave-del-panel-123')
        self.assertIsNotNone(user)
        self.assertTrue(user.has_role(Role.SUPERADMIN))
        self.assert_superadmin_de_prueba_desactivado()
        self.assertNotIn('clave-del-panel-123', output)
        self.assertNotIn('super-admin', output)

    def test_con_la_base_vacia_no_carga_los_datos_de_prueba(self):
        output = self.preparar(empty='1')

        self.assertFalse(University.objects.exists())
        self.assertFalse(User.objects.exists())
        self.assertIn('DJANGO_EMPTY_DATABASE=1: no se cargan los datos de prueba.', output)

    def test_con_la_base_vacia_un_valor_nuevo_vacia_la_base_sin_cargar_los_datos_de_prueba(self):
        call_command('loaddata', 'demo', verbosity=0)
        self.otra_universidad()

        output = self.preparar('2026-11-17', empty='1')

        self.assertFalse(University.objects.exists())
        self.assertFalse(User.objects.exists())
        self.assertEqual(DemoReset.objects.get().value, '2026-11-17')
        self.assertIn('Base vaciada sin datos de prueba (DJANGO_RESET_DEMO=2026-11-17, DJANGO_EMPTY_DATABASE=1).', output)

    def test_con_la_base_vacia_el_mismo_valor_no_vuelve_a_limpiar(self):
        self.preparar('2026-11-17', empty='1')
        self.otra_universidad()

        self.preparar('2026-11-17', empty='1')

        self.assertTrue(University.objects.filter(domain='otra.cl').exists())

    def test_con_la_base_vacia_no_borra_lo_creado_sin_un_valor_nuevo(self):
        self.otra_universidad()

        self.preparar(empty='1')

        self.assertTrue(University.objects.filter(domain='otra.cl').exists())
        self.assertFalse(University.objects.filter(domain='prueba.cl').exists())

    def test_con_la_base_vacia_el_superadmin_del_servicio_se_vuelve_a_crear_despues_de_limpiar(self):
        # El orden de start.sh: preparar_demo y después crear_superadmin, si la cuenta no existe.
        self.crear_superadmin_del_servicio()

        self.preparar('2026-11-17', empty='1')
        self.assertFalse(User.objects.exists())
        self.crear_superadmin_del_servicio()

        self.assertEqual(list(User.objects.values_list('email', flat=True)), ['panel@example.org'])
        self.assertIsNotNone(authenticate(email='panel@example.org', password='clave-del-panel-123'))

    def test_solo_el_valor_1_deja_la_base_vacia(self):
        self.preparar(empty='0')

        self.assertTrue(University.objects.filter(domain='prueba.cl').exists())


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

    login_url = LOGIN_URL
    logout_url = LOGOUT_URL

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
        return self.client.post(self.login_url, data, format='json', **self.csrf_header(), **extra)

    def logout(self):
        return self.client.post(self.logout_url, **self.csrf_header())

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
            'user': {
                'email': 'superadmin@example.com',
                'username': 'superadmin',
                'roles': ['superadmin'],
                'university': None,
                'faculty': None,
                'program': None,
                'universities': None,
            },
        })

    def test_incluye_la_universidad_del_usuario(self):
        university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.client.force_login(User.objects.create_user('profesor@prueba.cl', university=university))

        self.assertEqual(
            self.session()['user']['university'],
            {'id': university.pk, 'name': 'Universidad de Prueba', 'uses_support_roles': True, 'palette': 'terracotta'},
        )

    def test_trae_la_paleta_de_su_universidad_y_no_la_de_otra(self):
        # E1-30: cada usuario recibe los colores de su propia universidad.
        prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl', palette=Palette.BURGUNDY)
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.client.force_login(User.objects.create_user('alumno@prueba.cl', university=prueba))
        self.assertEqual(self.session()['user']['university']['palette'], 'burgundy')

        self.client.force_login(User.objects.create_user('alumno@ensayo.cl', university=ensayo))
        self.assertEqual(self.session()['user']['university']['palette'], 'terracotta')

    def test_la_paleta_cambiada_llega_en_la_siguiente_consulta(self):
        university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.client.force_login(User.objects.create_user('profesor@prueba.cl', university=university))

        University.objects.filter(pk=university.pk).update(palette=Palette.TEAL)

        self.assertEqual(self.session()['user']['university']['palette'], 'teal')

    def test_el_admin_de_facultad_trae_su_facultad(self):
        university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        faculty = Faculty.objects.create(name='Facultad de Ingeniería', university=university)
        user = create_account('decano@prueba.cl', university, Role.FACULTY_ADMIN, PASSWORD, faculty=faculty)
        self.client.force_login(user)

        self.assertEqual(self.session()['user']['faculty'], {'id': faculty.pk, 'name': 'Facultad de Ingeniería'})

    def test_los_demas_usuarios_no_traen_facultad(self):
        university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.client.force_login(create_account('admin@prueba.cl', university, Role.UNIVERSITY_ADMIN, PASSWORD))

        self.assertIsNone(self.session()['user']['faculty'])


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


class InstitutionalSessionTestCase(SessionApiTestCase):
    """Un profesor de la Universidad de Prueba, que inicia sesión por el login institucional."""

    login_url = INSTITUTIONAL_LOGIN_URL
    logout_url = INSTITUTIONAL_LOGOUT_URL

    def setUp(self):
        super().setUp()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.profesor = self.add_user('profesor@prueba.cl', self.prueba)

    def add_user(self, email, university):
        user = User.objects.create_user(email, PASSWORD, university=university)
        RoleAssignment.objects.create(user=user, role=Role.PROFESSOR)
        return user

    def login(self, email='profesor@prueba.cl', **kwargs):
        return super().login(email=email, **kwargs)


class InstitutionalLoginTests(InstitutionalSessionTestCase):
    """E1-10 · Iniciar sesión institucional."""

    def assert_rejected(self, response):
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'detail': LOGIN_ERROR})
        self.assertFalse(self.session()['authenticated'])

    def test_inicia_sesion_con_una_cuenta_de_su_universidad(self):
        response = self.login()

        self.assertEqual(response.status_code, 200)
        user = response.json()['user']
        self.assertEqual(user['email'], 'profesor@prueba.cl')
        self.assertEqual(user['roles'], [Role.PROFESSOR])
        self.assertEqual(user['university']['name'], 'Universidad de Prueba')
        self.assertTrue(self.session()['authenticated'])

    def test_el_correo_no_distingue_mayusculas(self):
        self.assertEqual(self.login(email='Profesor@Prueba.CL').status_code, 200)

    def test_el_correo_determina_la_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.add_user('profesor@otra.cl', otra)

        self.login(email='profesor@otra.cl')

        self.assertEqual(self.session()['user']['university']['name'], 'Otra Universidad')

    def test_no_entra_con_un_correo_de_otro_dominio(self):
        University.objects.create(name='Otra Universidad', domain='otra.cl')

        self.assert_rejected(self.login(email='profesor@otra.cl'))

    def test_rechaza_una_contrasena_incorrecta(self):
        self.assert_rejected(self.login(password='otra-clave'))

    def test_rechaza_una_cuenta_desactivada(self):
        self.profesor.is_active = False
        self.profesor.save()

        self.assert_rejected(self.login())

    def test_rechaza_una_cuenta_de_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()

        self.assert_rejected(self.login())

    def test_rechaza_al_superadmin_con_el_mismo_mensaje(self):
        self.assert_rejected(self.login(email='superadmin@example.com'))

    def test_exige_el_token_csrf(self):
        response = self.client.post(self.login_url, {'email': 'profesor@prueba.cl', 'password': PASSWORD}, format='json')

        self.assertEqual(response.status_code, 403)
        self.assertFalse(self.session()['authenticated'])

    def test_bloquea_despues_de_cinco_intentos_fallidos(self):
        for _ in range(5):
            self.login(password='otra-clave')

        self.assertEqual(self.login().status_code, 429)

    def test_los_intentos_fallidos_cuentan_en_los_dos_logins(self):
        for _ in range(5):
            self.client.post(
                LOGIN_URL, {'email': 'profesor@prueba.cl', 'password': 'otra-clave'}, format='json', **self.csrf_header()
            )

        self.assertEqual(self.login().status_code, 429)

    def test_solo_accede_a_lo_que_permiten_su_universidad_y_sus_roles(self):
        self.login()

        # Las universidades son del SuperAdmin: el profesor no las ve.
        self.assertEqual(self.client.get('/api/institutions/universities/').status_code, 403)


class InstitutionalLogoutTests(InstitutionalSessionTestCase):
    """E1-11 · Cerrar sesión institucional."""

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

    def test_con_sesion_exige_el_token_csrf(self):
        self.login()

        response = self.client.post(self.logout_url)

        self.assertEqual(response.status_code, 403)
        self.assertTrue(self.session()['authenticated'])


class DirectorioSessionTestCase(SessionApiTestCase):
    """Un Directorio sin universidad, que inicia sesión por su propio login (E10)."""

    login_url = DIRECTORIO_LOGIN_URL
    logout_url = DIRECTORIO_LOGOUT_URL

    def setUp(self):
        super().setUp()
        self.directorio = User.objects.create_user('directorio@example.com', PASSWORD)
        RoleAssignment.objects.create(user=self.directorio, role=Role.DIRECTORIO)

    def login(self, email='directorio@example.com', **kwargs):
        return super().login(email=email, **kwargs)


class DirectorioLoginTests(DirectorioSessionTestCase):
    """E10 · Iniciar sesión del Directorio."""

    def assert_rejected(self, response):
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'detail': LOGIN_ERROR})
        self.assertFalse(self.session()['authenticated'])

    def test_inicia_sesion_con_credenciales_validas(self):
        response = self.login()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user']['email'], 'directorio@example.com')
        self.assertTrue(self.session()['authenticated'])

    def test_rechaza_una_cuenta_institucional_con_el_mismo_mensaje(self):
        university = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        User.objects.create_user('profesor@prueba.cl', PASSWORD, university=university)

        self.assert_rejected(self.login(email='profesor@prueba.cl'))

    def test_rechaza_al_superadmin_con_el_mismo_mensaje(self):
        self.assert_rejected(self.login(email='superadmin@example.com'))

    def test_rechaza_una_cuenta_de_directorio_desactivada(self):
        self.directorio.is_active = False
        self.directorio.save()

        self.assert_rejected(self.login())

    def test_exige_el_token_csrf(self):
        response = self.client.post(
            self.login_url, {'email': 'directorio@example.com', 'password': PASSWORD}, format='json'
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(self.session()['authenticated'])

    def test_bloquea_despues_de_cinco_intentos_fallidos(self):
        for _ in range(5):
            self.login(password='otra-clave')

        self.assertEqual(self.login().status_code, 429)

    def test_no_entra_por_el_login_institucional(self):
        response = self.client.post(
            INSTITUTIONAL_LOGIN_URL, {'email': 'directorio@example.com', 'password': PASSWORD}, format='json',
            **self.csrf_header(),
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'detail': LOGIN_ERROR})

    def test_no_entra_por_el_login_del_superadmin(self):
        response = self.client.post(
            LOGIN_URL, {'email': 'directorio@example.com', 'password': PASSWORD}, format='json', **self.csrf_header()
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'detail': LOGIN_ERROR})

    def test_recibe_403_en_un_endpoint_de_otra_app(self):
        self.login()

        self.assertEqual(self.client.get('/api/academics/periods/').status_code, 403)


class DirectorioLogoutTests(DirectorioSessionTestCase):
    """E10 · Cerrar sesión del Directorio."""

    def test_cierra_la_sesion(self):
        self.login()

        response = self.logout()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(self.session()['authenticated'])

    def test_responde_204_sin_sesion_iniciada(self):
        self.assertEqual(self.logout().status_code, 204)

    def test_con_sesion_exige_el_token_csrf(self):
        self.login()

        response = self.client.post(self.logout_url)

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


class UniversityDataTestCase(TestCase):
    """Dos universidades con un usuario cada una, más un SuperAdmin sin universidad."""

    def setUp(self):
        self.uandes = University.objects.create(name='Universidad de los Andes', domain='uandes.cl')
        self.uchile = University.objects.create(name='Universidad de Chile', domain='uchile.cl')
        self.profesor_uandes = User.objects.create_user('profesor@uandes.cl', university=self.uandes)
        self.profesor_uchile = User.objects.create_user('profesor@uchile.cl', university=self.uchile)
        RoleAssignment.objects.create(user=self.profesor_uandes, role=Role.PROFESSOR)
        RoleAssignment.objects.create(user=self.profesor_uchile, role=Role.PROFESSOR)
        self.superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=self.superadmin, role=Role.SUPERADMIN)


class FilterByUniversityTests(UniversityDataTestCase):
    def emails(self, user):
        return set(filter_by_university(User.objects.all(), user).values_list('email', flat=True))

    def test_un_usuario_solo_ve_su_universidad(self):
        self.assertEqual(self.emails(self.profesor_uandes), {'profesor@uandes.cl'})

    def test_el_superadmin_ve_todas_las_universidades(self):
        self.assertEqual(
            self.emails(self.superadmin),
            {'profesor@uandes.cl', 'profesor@uchile.cl', 'superadmin@example.com'},
        )

    def test_un_usuario_sin_universidad_que_no_es_superadmin_no_ve_nada(self):
        self.assertEqual(self.emails(User.objects.create_user('sinrol@example.com')), set())

    def test_sin_sesion_no_ve_nada(self):
        self.assertEqual(self.emails(AnonymousUser()), set())

    def test_filtra_universidades_por_su_propio_id(self):
        universities = filter_by_university(University.objects.all(), self.profesor_uandes)

        self.assertEqual(list(universities), [self.uandes])


class HasRoleTests(UniversityDataTestCase):
    class SoloProfesores(APIView):
        permission_classes = [HasRole(Role.PROFESSOR)]

        def get(self, request):
            return Response({'ok': True})

    def get(self, user=None):
        request = APIRequestFactory().get('/')
        if user is not None:
            force_authenticate(request, user=user)
        return self.SoloProfesores.as_view()(request)

    def test_permite_a_quien_tiene_el_rol(self):
        self.assertEqual(self.get(self.profesor_uandes).status_code, 200)

    def test_el_superadmin_siempre_pasa(self):
        self.assertEqual(self.get(self.superadmin).status_code, 200)

    def test_rechaza_a_quien_no_tiene_el_rol(self):
        alumno = User.objects.create_user('alumno@uandes.cl', university=self.uandes)
        RoleAssignment.objects.create(user=alumno, role=Role.STUDENT)

        self.assertEqual(self.get(alumno).status_code, 403)

    def test_rechaza_sin_sesion(self):
        self.assertEqual(self.get().status_code, 403)


class ActiveUniversitySessionAuthenticationTests(UniversityDataTestCase):
    class Protegida(APIView):
        authentication_classes = [ActiveUniversitySessionAuthentication]
        permission_classes = [IsAuthenticated]

        def get(self, request):
            return Response({'email': request.user.email})

    def get(self, user):
        # Simula la sesión de Django que deja el middleware de autenticación.
        request = APIRequestFactory().get('/')
        request.user = user
        return self.Protegida.as_view()(request)

    def test_permite_a_un_usuario_de_una_universidad_activa(self):
        self.assertEqual(self.get(self.profesor_uandes).status_code, 200)

    def test_rechaza_a_un_usuario_de_una_universidad_desactivada(self):
        self.uandes.is_active = False
        self.uandes.save()
        self.profesor_uandes.refresh_from_db()

        self.assertEqual(self.get(self.profesor_uandes).status_code, 403)

    def test_no_afecta_a_otras_universidades(self):
        self.uandes.is_active = False
        self.uandes.save()

        self.assertEqual(self.get(self.profesor_uchile).status_code, 200)

    def test_el_superadmin_no_depende_de_ninguna_universidad(self):
        self.assertEqual(self.get(self.superadmin).status_code, 200)
