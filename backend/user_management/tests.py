from pathlib import Path

from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University

from .models import RUT_TAKEN, UserProfile, normalize_rut, rut_check_digit
from .services import register_university_user

USERS_URL = '/api/users/'
LOGIN_URL = '/api/accounts/login/'
PASSWORD = 'clave-segura-123'


def make_rut(body):
    return f'{body}-{rut_check_digit(str(body))}'


def user_data(**overrides):
    data = {
        'email': 'ana.rojas@prueba.cl',
        'password': PASSWORD,
        'full_name': 'Ana Rojas Pérez',
        'nationality': 'Chilena',
        'rut': make_rut(12345678),
        'address': 'Av. Providencia 1234, Santiago',
        'roles': [Role.PROFESSOR],
    }
    data.update(overrides)
    return data


class RutTests(TestCase):
    def test_calcula_el_digito_verificador(self):
        self.assertEqual(rut_check_digit('12345678'), '5')
        self.assertEqual(rut_check_digit('11111111'), '1')

    def test_el_digito_verificador_puede_ser_k_o_cero(self):
        self.assertEqual(rut_check_digit('10000013'), 'K')
        self.assertEqual(rut_check_digit('10000004'), '0')

    def test_normaliza_puntos_espacios_y_mayusculas(self):
        self.assertEqual(normalize_rut('12.345.678-5'), '12345678-5')
        self.assertEqual(normalize_rut(' 12345678 5 '), '12345678-5')
        self.assertEqual(normalize_rut('10.000.013-k'), '10000013-K')

    def test_rechaza_un_digito_verificador_incorrecto(self):
        with self.assertRaises(ValidationError):
            normalize_rut('12.345.678-9')

    def test_rechaza_lo_que_no_parece_un_rut(self):
        for value in ['', 'abc', '123', '123456789012-3']:
            with self.subTest(value=value), self.assertRaises(ValidationError):
                normalize_rut(value)


class UserApiTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.admin = self.add_user(self.prueba, 'admin', Role.UNIVERSITY_ADMIN)
        self.client.force_login(self.admin)

    def add_user(self, university, name, role):
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
        RoleAssignment.objects.create(user=user, role=role)
        return user


class PermissionTests(UserApiTestCase):
    """Solo el Admin de Universidad administra los usuarios de su universidad."""

    def test_sin_sesion_no_puede_registrar(self):
        client = APIClient()

        self.assertEqual(client.post(USERS_URL, user_data(), format='json').status_code, 403)

    def test_el_resto_de_los_roles_no_puede_registrar(self):
        for role in [Role.PROFESSOR, Role.STUDENT, Role.TEACHING_ASSISTANT, Role.GRADER]:
            with self.subTest(role=role):
                client = APIClient()
                client.force_login(self.add_user(self.prueba, f'usuario-{role}', role))

                self.assertEqual(client.post(USERS_URL, user_data(), format='json').status_code, 403)

    def test_el_superadmin_puede_registrar_indicando_la_universidad(self):
        client = self.superadmin_client()

        response = client.post(USERS_URL, user_data(university=self.prueba.pk), format='json')

        self.assertEqual(response.status_code, 201)
        self.assertEqual(User.objects.get(email='ana.rojas@prueba.cl').university, self.prueba)

    def test_el_superadmin_debe_indicar_la_universidad(self):
        response = self.superadmin_client().post(USERS_URL, user_data(), format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'university': ['Indica la universidad.']})
        self.assertFalse(UserProfile.objects.exists())

    def test_el_superadmin_no_puede_registrar_en_una_universidad_que_no_existe(self):
        response = self.superadmin_client().post(USERS_URL, user_data(university=9999), format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'university': ['No existe esa universidad.']})

    def test_el_superadmin_no_puede_registrar_en_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()

        response = self.superadmin_client().post(USERS_URL, user_data(university=self.prueba.pk), format='json')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertFalse(UserProfile.objects.exists())

    def test_el_admin_de_universidad_registra_en_la_suya_aunque_envie_otra(self):
        self.client.post(USERS_URL, user_data(university=self.otra.pk), format='json')

        self.assertEqual(User.objects.get(email='ana.rojas@prueba.cl').university, self.prueba)

    def superadmin_client(self):
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        client = APIClient()
        client.force_login(superadmin)
        return client


class RegisterUserTests(UserApiTestCase):
    def register(self, **overrides):
        return self.client.post(USERS_URL, user_data(**overrides), format='json')

    def test_registra_un_usuario_con_sus_datos_y_su_rol(self):
        response = self.register()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.json(),
            {
                'id': response.json()['id'],
                'email': 'ana.rojas@prueba.cl',
                'full_name': 'Ana Rojas Pérez',
                'nationality': 'Chilena',
                'rut': '12345678-5',
                'address': 'Av. Providencia 1234, Santiago',
                'roles': ['professor'],
                'is_active': True,
            },
        )
        user = User.objects.get(email='ana.rojas@prueba.cl')
        self.assertEqual(user.university, self.prueba)
        self.assertTrue(user.has_role(Role.PROFESSOR))
        self.assertEqual(user.profile.full_name, 'Ana Rojas Pérez')

    def test_no_devuelve_la_contrasena(self):
        self.assertNotIn('password', self.register().json())

    def test_registra_cada_uno_de_los_roles(self):
        for index, role in enumerate([Role.PROFESSOR, Role.STUDENT, Role.TEACHING_ASSISTANT, Role.GRADER]):
            with self.subTest(role=role):
                response = self.register(email=f'usuario{index}@prueba.cl', rut=make_rut(20000000 + index), roles=[role])

                self.assertEqual(response.status_code, 201)
                self.assertEqual(response.json()['roles'], [role])

    def test_asigna_varios_roles_a_la_misma_cuenta(self):
        response = self.register(roles=[Role.PROFESSOR, Role.TEACHING_ASSISTANT])

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['roles'], ['professor', 'teaching_assistant'])

    def test_ignora_los_roles_repetidos(self):
        response = self.register(roles=[Role.STUDENT, Role.STUDENT])

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['roles'], ['student'])

    def test_el_usuario_registrado_puede_iniciar_sesion(self):
        self.register()

        response = APIClient().post(LOGIN_URL, {'email': 'ana.rojas@prueba.cl', 'password': PASSWORD}, format='json')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user']['roles'], ['professor'])

    def test_el_usuario_queda_en_la_universidad_del_admin(self):
        self.client.force_login(self.add_user(self.otra, 'admin', Role.UNIVERSITY_ADMIN))

        self.register(email='ana.rojas@otra.cl')

        self.assertEqual(User.objects.get(email='ana.rojas@otra.cl').university, self.otra)

    def test_normaliza_el_rut(self):
        response = self.register(rut='12.345.678-5')

        self.assertEqual(response.json()['rut'], '12345678-5')

    def test_acepta_un_rut_con_espacios_aunque_pase_del_largo_guardado(self):
        response = self.register(rut='12.345.678 - 5')

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['rut'], '12345678-5')

    def test_guarda_el_correo_en_minusculas(self):
        response = self.register(email='Ana.Rojas@Prueba.CL')

        self.assertEqual(response.json()['email'], 'ana.rojas@prueba.cl')

    def test_exige_todos_los_datos(self):
        response = self.client.post(USERS_URL, {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            set(response.json()), {'email', 'password', 'full_name', 'nationality', 'rut', 'address', 'roles'}
        )
        self.assertFalse(UserProfile.objects.exists())


class EmailRulesTests(UserApiTestCase):
    def register(self, **overrides):
        return self.client.post(USERS_URL, user_data(**overrides), format='json')

    def test_rechaza_un_correo_que_no_es_del_dominio_institucional(self):
        response = self.register(email='ana.rojas@otra.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['email'], ['El correo debe ser del dominio prueba.cl.'])
        self.assertFalse(User.objects.filter(email='ana.rojas@otra.cl').exists())

    def test_rechaza_un_correo_repetido(self):
        self.register()

        response = self.register(rut=make_rut(11111111))

        self.assertEqual(response.status_code, 400)
        self.assertIn('email', response.json())

    def test_rechaza_un_correo_repetido_aunque_cambien_las_mayusculas(self):
        self.register()

        response = self.register(email='ANA.ROJAS@prueba.cl', rut=make_rut(11111111))

        self.assertEqual(response.status_code, 400)
        self.assertIn('email', response.json())

    def test_rechaza_la_misma_parte_antes_del_arroba_en_la_universidad(self):
        # username es único por universidad y se calcula a partir del correo.
        self.add_user(self.prueba, 'ana.rojas', Role.STUDENT)

        response = self.register()

        self.assertEqual(response.status_code, 400)
        self.assertIn('email', response.json())


class RutRulesTests(UserApiTestCase):
    def register(self, **overrides):
        return self.client.post(USERS_URL, user_data(**overrides), format='json')

    def test_rechaza_un_rut_repetido_en_la_universidad(self):
        self.register()

        response = self.register(email='otra.persona@prueba.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['rut'], [RUT_TAKEN])

    def test_el_rut_repetido_se_detecta_aunque_se_escriba_distinto(self):
        self.register()

        response = self.register(email='otra.persona@prueba.cl', rut='12.345.678-5')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['rut'], [RUT_TAKEN])

    def test_rechaza_un_rut_invalido(self):
        response = self.register(rut='12.345.678-9')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['rut'], ['El dígito verificador del RUT no es válido.'])

    def test_una_persona_en_dos_universidades_tiene_una_cuenta_en_cada_una(self):
        self.register()
        self.client.force_login(self.add_user(self.otra, 'admin', Role.UNIVERSITY_ADMIN))

        response = self.register(email='ana.rojas@otra.cl')

        self.assertEqual(response.status_code, 201)
        self.assertEqual(UserProfile.objects.filter(rut='12345678-5').count(), 2)
        self.assertEqual(User.objects.filter(profile__rut='12345678-5').values('university').distinct().count(), 2)

    def test_la_base_de_datos_tambien_impide_repetir_el_rut(self):
        self.register()
        other = self.add_user(self.prueba, 'otro', Role.STUDENT)

        with self.assertRaises(IntegrityError), transaction.atomic():
            UserProfile.objects.bulk_create(
                [UserProfile(user=other, university=self.prueba, full_name='X', nationality='Y', rut='12345678-5', address='Z')]
            )


class RolesRulesTests(UserApiTestCase):
    def register(self, **overrides):
        return self.client.post(USERS_URL, user_data(**overrides), format='json')

    def test_exige_al_menos_un_rol(self):
        self.assertEqual(self.register(roles=[]).status_code, 400)

    def test_solo_acepta_roles_de_usuarios_de_universidad(self):
        for role in [Role.UNIVERSITY_ADMIN, Role.FACULTY_ADMIN, Role.PROGRAM_ADMIN, Role.SUPERADMIN, 'inventado']:
            with self.subTest(role=role):
                response = self.register(roles=[role])

                self.assertEqual(response.status_code, 400)
                self.assertIn('roles', response.json())
        self.assertFalse(UserProfile.objects.exists())

    def test_rechaza_ayudantes_y_correctores_si_la_universidad_no_los_usa(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        for role in [Role.TEACHING_ASSISTANT, Role.GRADER]:
            with self.subTest(role=role):
                response = self.register(roles=[Role.STUDENT, role])

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()['roles'], ['Esta universidad no usa ayudantes ni correctores.'])
        self.assertFalse(UserProfile.objects.exists())

    def test_profesores_y_alumnos_se_registran_aunque_no_haya_roles_de_apoyo(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        self.assertEqual(self.register(roles=[Role.PROFESSOR, Role.STUDENT]).status_code, 201)


class AtomicityTests(UserApiTestCase):
    def test_informa_juntos_los_errores_de_roles_correo_y_contrasena(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        response = self.client.post(
            USERS_URL, user_data(email='ana.rojas@otra.cl', password='1234', roles=[Role.GRADER]), format='json'
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual({'roles', 'email', 'password'}, set(response.json()))
        self.assertFalse(User.objects.filter(email='ana.rojas@otra.cl').exists())

    def test_un_error_no_deja_cuentas_a_medias(self):
        response = self.client.post(USERS_URL, user_data(rut='1', password='1234'), format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual({'rut', 'password'}, set(response.json()))
        self.assertFalse(User.objects.filter(email='ana.rojas@prueba.cl').exists())
        self.assertFalse(RoleAssignment.objects.filter(user__email='ana.rojas@prueba.cl').exists())
        self.assertFalse(UserProfile.objects.exists())


BACKEND_DIR = Path(__file__).resolve().parent.parent
DEMO_FIXTURES = [
    BACKEND_DIR / 'institutions' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'accounts' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'user_management' / 'fixtures' / 'demo.json',
]


class DemoFixtureTests(TestCase):
    def load(self):
        call_command('loaddata', *DEMO_FIXTURES, verbosity=0)

    def test_carga_un_profesor_y_un_alumno_de_la_universidad_de_prueba(self):
        self.load()

        self.assertEqual(
            set(UserProfile.objects.filter(university__domain='prueba.cl').values_list('user__email', flat=True)),
            {'profesor@prueba.cl', 'alumno@prueba.cl'},
        )
        self.assertTrue(User.objects.get(email='profesor@prueba.cl').has_role(Role.PROFESSOR))
        self.assertTrue(User.objects.get(email='alumno@prueba.cl').has_role(Role.STUDENT))

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(UserProfile.objects.count(), 2)
        self.assertEqual(User.objects.filter(email__in=['profesor@prueba.cl', 'alumno@prueba.cl']).count(), 2)


class RegisterServiceTests(TestCase):
    def test_sin_roles_lanza_un_error_de_validacion(self):
        prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')

        with self.assertRaises(ValidationError) as caught:
            register_university_user(
                prueba, 'ana@prueba.cl', PASSWORD, [], 'Ana', 'Chilena', make_rut(12345678), 'Calle 1'
            )

        self.assertIn('roles', caught.exception.message_dict)
        self.assertFalse(User.objects.filter(email='ana@prueba.cl').exists())
