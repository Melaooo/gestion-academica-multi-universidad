from pathlib import Path

from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.db import IntegrityError, connection, transaction
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User
from institutions.models import University

from .models import RUT_TAKEN, UserProfile, normalize_rut, rut_check_digit
from .services import assignable_users, register_university_user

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

    def superadmin_client(self):
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        client = APIClient()
        client.force_login(superadmin)
        return client

    def add_user(self, university, name, role):
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
        RoleAssignment.objects.create(user=user, role=role)
        return user

    def add_registered_user(self, university, name, roles, rut_body, **user_fields):
        """Un usuario como el que deja E1-25: con perfil y sus roles."""
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university, **user_fields)
        for role in roles:
            RoleAssignment.objects.create(user=user, role=role)
        UserProfile.objects.create(
            user=user,
            full_name=name.title(),
            nationality='Chilena',
            rut=make_rut(rut_body),
            address='Calle 1',
        )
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


class ListUsersTests(UserApiTestCase):
    def emails(self, **params):
        response = self.client.get(USERS_URL, params)
        self.assertEqual(response.status_code, 200)
        return [user['email'] for user in response.json()]

    def test_lista_los_usuarios_con_sus_datos_roles_y_estado(self):
        user = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR, Role.TEACHING_ASSISTANT], 12345678)

        response = self.client.get(USERS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            [
                {
                    'id': user.pk,
                    'email': 'ana@prueba.cl',
                    'full_name': 'Ana',
                    'nationality': 'Chilena',
                    'rut': '12345678-5',
                    'address': 'Calle 1',
                    'roles': ['professor', 'teaching_assistant'],
                    'is_active': True,
                }
            ],
        )

    def test_muestra_los_usuarios_desactivados_con_su_estado(self):
        self.add_registered_user(self.prueba, 'ana', [Role.STUDENT], 12345678, is_active=False)

        self.assertFalse(self.client.get(USERS_URL).json()[0]['is_active'])

    def test_sin_usuarios_responde_una_lista_vacia(self):
        self.assertEqual(self.client.get(USERS_URL).json(), [])

    def test_no_muestra_usuarios_de_otras_universidades(self):
        self.add_registered_user(self.prueba, 'ana', [Role.STUDENT], 12345678)
        self.add_registered_user(self.otra, 'beto', [Role.STUDENT], 12345678)

        self.assertEqual(self.emails(), ['ana@prueba.cl'])

    def test_cada_admin_ve_solo_su_universidad(self):
        self.add_registered_user(self.otra, 'beto', [Role.STUDENT], 11111111)
        client = APIClient()
        client.force_login(self.add_user(self.otra, 'admin', Role.UNIVERSITY_ADMIN))

        self.assertEqual([user['email'] for user in client.get(USERS_URL).json()], ['beto@otra.cl'])

    def test_el_superadmin_ve_los_usuarios_de_todas_las_universidades(self):
        self.add_registered_user(self.prueba, 'ana', [Role.STUDENT], 12345678)
        self.add_registered_user(self.otra, 'beto', [Role.STUDENT], 11111111)
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        client = APIClient()
        client.force_login(superadmin)

        response = client.get(USERS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([user['email'] for user in response.json()], ['ana@prueba.cl', 'beto@otra.cl'])

    def test_no_incluye_a_los_administradores_que_no_se_registraron_como_usuarios(self):
        self.add_registered_user(self.prueba, 'ana', [Role.STUDENT], 12345678)

        self.assertNotIn('admin@prueba.cl', self.emails())

    def test_ordena_por_nombre(self):
        self.add_registered_user(self.prueba, 'carla', [Role.STUDENT], 12345678)
        self.add_registered_user(self.prueba, 'ana', [Role.STUDENT], 11111111)
        self.add_registered_user(self.prueba, 'beto', [Role.STUDENT], 10000013)

        self.assertEqual(self.emails(), ['ana@prueba.cl', 'beto@prueba.cl', 'carla@prueba.cl'])

    def test_filtra_por_rol(self):
        self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR, Role.STUDENT], 12345678)
        self.add_registered_user(self.prueba, 'beto', [Role.STUDENT], 11111111)

        self.assertEqual(self.emails(role='professor'), ['ana@prueba.cl'])
        self.assertEqual(self.emails(role='student'), ['ana@prueba.cl', 'beto@prueba.cl'])
        self.assertEqual(self.emails(role='grader'), [])

    def test_filtra_por_estado(self):
        self.add_registered_user(self.prueba, 'ana', [Role.STUDENT], 12345678)
        self.add_registered_user(self.prueba, 'beto', [Role.STUDENT], 11111111, is_active=False)

        self.assertEqual(self.emails(active='true'), ['ana@prueba.cl'])
        self.assertEqual(self.emails(active='false'), ['beto@prueba.cl'])

    def test_rechaza_filtros_invalidos(self):
        self.assertEqual(self.client.get(USERS_URL, {'role': 'university_admin'}).status_code, 400)
        self.assertEqual(self.client.get(USERS_URL, {'active': 'quizas'}).status_code, 400)

    def test_el_usuario_registrado_aparece_en_la_lista(self):
        self.client.post(USERS_URL, user_data(), format='json')

        self.assertEqual(self.emails(), ['ana.rojas@prueba.cl'])

    def test_no_hace_una_consulta_por_usuario(self):
        def count_queries():
            with CaptureQueriesContext(connection) as queries:
                self.client.get(USERS_URL)
            return len(queries)

        self.add_registered_user(self.prueba, 'usuario0', [Role.STUDENT], 20000000)
        with_one_user = count_queries()
        for index in range(1, 5):
            self.add_registered_user(self.prueba, f'usuario{index}', [Role.STUDENT], 20000000 + index)

        self.assertEqual(count_queries(), with_one_user)

    def test_solo_la_consulta_el_admin_de_universidad(self):
        client = APIClient()
        self.assertEqual(client.get(USERS_URL).status_code, 403)
        client.force_login(self.add_user(self.prueba, 'profe', Role.PROFESSOR))
        self.assertEqual(client.get(USERS_URL).status_code, 403)


class UserDetailTests(UserApiTestCase):
    def test_muestra_un_usuario_de_la_universidad(self):
        user = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR], 12345678)

        response = self.client.get(f'{USERS_URL}{user.pk}/')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['email'], 'ana@prueba.cl')
        self.assertEqual(response.json()['roles'], ['professor'])

    def test_un_usuario_de_otra_universidad_o_inexistente_responde_404(self):
        other = self.add_registered_user(self.otra, 'beto', [Role.STUDENT], 11111111)

        for pk in [other.pk, 999999]:
            with self.subTest(pk=pk):
                self.assertEqual(self.client.get(f'{USERS_URL}{pk}/').status_code, 404)
                response = self.client.patch(f'{USERS_URL}{pk}/', {'full_name': 'X'}, format='json')
                self.assertEqual(response.status_code, 404)

    def test_los_administradores_sin_perfil_no_se_editan_aqui(self):
        self.assertEqual(self.client.get(f'{USERS_URL}{self.admin.pk}/').status_code, 404)


class EditUserTests(UserApiTestCase):
    def setUp(self):
        super().setUp()
        self.ana = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR], 12345678)
        self.url = f'{USERS_URL}{self.ana.pk}/'

    def edit(self, **data):
        return self.client.patch(self.url, data, format='json')

    def test_edita_los_datos_y_al_consultar_se_ven_actualizados(self):
        response = self.edit(
            full_name='Ana María Rojas',
            nationality='Peruana',
            rut='11.111.111-1',
            address='Calle Nueva 55',
        )

        self.assertEqual(response.status_code, 200)
        shown = self.client.get(self.url).json()
        self.assertEqual(shown['full_name'], 'Ana María Rojas')
        self.assertEqual(shown['nationality'], 'Peruana')
        self.assertEqual(shown['rut'], '11111111-1')
        self.assertEqual(shown['address'], 'Calle Nueva 55')
        self.assertEqual(response.json(), shown)

    def test_solo_cambia_lo_que_se_envia(self):
        self.edit(address='Calle Nueva 55')

        profile = UserProfile.objects.get(user=self.ana)
        self.assertEqual(profile.address, 'Calle Nueva 55')
        self.assertEqual(profile.full_name, 'Ana')
        self.assertEqual(profile.rut, '12345678-5')

    def test_edita_el_correo_y_con_el_inicia_sesion(self):
        response = self.edit(email='Ana.Rojas@Prueba.cl')

        self.assertEqual(response.status_code, 200)
        self.ana.refresh_from_db()
        self.assertEqual(self.ana.email, 'ana.rojas@prueba.cl')
        self.assertEqual(self.ana.username, 'ana.rojas')
        login = APIClient().post(LOGIN_URL, {'email': 'ana.rojas@prueba.cl', 'password': PASSWORD}, format='json')
        self.assertEqual(login.status_code, 200)

    def test_enviar_el_mismo_correo_no_es_un_error(self):
        self.assertEqual(self.edit(email='ANA@prueba.cl').status_code, 200)

    def test_rechaza_un_correo_fuera_del_dominio_institucional(self):
        response = self.edit(email='ana@otra.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['email'], ['El correo debe ser del dominio prueba.cl.'])
        self.ana.refresh_from_db()
        self.assertEqual(self.ana.email, 'ana@prueba.cl')

    def test_rechaza_un_correo_que_ya_usa_otra_cuenta(self):
        self.add_registered_user(self.prueba, 'beto', [Role.STUDENT], 11111111)

        response = self.edit(email='beto@prueba.cl')

        self.assertEqual(response.status_code, 400)
        self.assertIn('email', response.json())

    def test_rechaza_un_rut_que_ya_usa_otro_usuario_de_la_universidad(self):
        self.add_registered_user(self.prueba, 'beto', [Role.STUDENT], 11111111)

        response = self.edit(rut='11.111.111-1')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['rut'], [RUT_TAKEN])

    def test_un_rut_que_solo_usa_otra_universidad_se_puede_asignar(self):
        self.add_registered_user(self.otra, 'beto', [Role.STUDENT], 11111111)

        self.assertEqual(self.edit(rut='11111111-1').status_code, 200)

    def test_conservar_el_propio_rut_no_es_un_error(self):
        self.assertEqual(self.edit(rut='12.345.678-5', full_name='Ana R.').status_code, 200)

    def test_acepta_un_rut_con_espacios_aunque_pase_del_largo_guardado(self):
        response = self.edit(rut='11.111.111 - 1')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['rut'], '11111111-1')

    def test_el_superadmin_puede_editar_usuarios_de_cualquier_universidad(self):
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        client = APIClient()
        client.force_login(superadmin)

        response = client.patch(self.url, {'address': 'Calle Nueva 55'}, format='json')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['address'], 'Calle Nueva 55')

    def test_rechaza_un_rut_invalido(self):
        response = self.edit(rut='12345678-9')

        self.assertEqual(response.status_code, 400)
        self.assertIn('rut', response.json())

    def test_no_acepta_datos_vacios(self):
        for field in ['full_name', 'nationality', 'address', 'email', 'rut']:
            with self.subTest(field=field):
                response = self.edit(**{field: ''})

                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())

    def test_no_se_puede_trasladar_la_cuenta_a_otra_universidad(self):
        response = self.edit(university=self.otra.pk)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['university'], ['No se puede cambiar la universidad de una cuenta.'])
        self.ana.refresh_from_db()
        self.assertEqual(self.ana.university, self.prueba)
        self.assertEqual(UserProfile.objects.get(user=self.ana).university, self.prueba)

    def test_trasladar_la_cuenta_con_un_correo_de_otra_universidad_tampoco_funciona(self):
        self.assertEqual(self.edit(email='ana@otra.cl').status_code, 400)

    def test_la_contrasena_no_se_cambia_desde_aqui(self):
        response = self.edit(password='otra-clave-456')

        self.assertEqual(response.status_code, 400)
        self.assertIn('password', response.json())
        self.ana.refresh_from_db()
        self.assertTrue(self.ana.check_password(PASSWORD))

    def test_un_error_no_cambia_nada(self):
        response = self.edit(full_name='Otro Nombre', address='Otra calle', rut='12345678-9')

        self.assertEqual(response.status_code, 400)
        profile = UserProfile.objects.get(user=self.ana)
        self.assertEqual((profile.full_name, profile.address), ('Ana', 'Calle 1'))

    def test_no_cambia_el_estado_de_la_cuenta(self):
        self.edit(is_active=False)

        self.ana.refresh_from_db()
        self.assertTrue(self.ana.is_active)

    def test_solo_lo_edita_el_admin_de_universidad(self):
        for role in [Role.PROFESSOR, Role.STUDENT]:
            with self.subTest(role=role):
                client = APIClient()
                client.force_login(self.add_user(self.prueba, f'usuario-{role}', role))

                self.assertEqual(client.patch(self.url, {'full_name': 'X'}, format='json').status_code, 403)
        self.assertEqual(APIClient().patch(self.url, {'full_name': 'X'}, format='json').status_code, 403)

    def test_el_admin_de_otra_universidad_no_puede_editarlo(self):
        client = APIClient()
        client.force_login(self.add_user(self.otra, 'admin', Role.UNIVERSITY_ADMIN))

        self.assertEqual(client.patch(self.url, {'full_name': 'X'}, format='json').status_code, 404)
        self.assertEqual(UserProfile.objects.get(user=self.ana).full_name, 'Ana')


class EditUserInactiveUniversityTests(UserApiTestCase):
    def test_el_superadmin_no_edita_a_un_usuario_de_una_universidad_desactivada(self):
        ana = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR], 12345678)
        self.prueba.is_active = False
        self.prueba.save()

        response = self.superadmin_client().patch(f'{USERS_URL}{ana.pk}/', {'full_name': 'Otro Nombre'}, format='json')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        ana.profile.refresh_from_db()
        self.assertEqual(ana.profile.full_name, 'Ana')


class EditUserRolesTests(UserApiTestCase):
    def setUp(self):
        super().setUp()
        self.ana = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR], 12345678)
        self.url = f'{USERS_URL}{self.ana.pk}/'

    def set_roles(self, roles):
        return self.client.patch(self.url, {'roles': roles}, format='json')

    def roles_of(self, user):
        return sorted(user.role_assignments.values_list('role', flat=True))

    def test_agrega_y_quita_roles(self):
        response = self.set_roles([Role.STUDENT, Role.GRADER])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['roles'], ['grader', 'student'])
        self.assertEqual(self.roles_of(self.ana), ['grader', 'student'])
        self.assertEqual(self.client.get(self.url).json()['roles'], ['grader', 'student'])

    def test_mantiene_los_roles_que_ya_tenia(self):
        self.set_roles([Role.PROFESSOR, Role.STUDENT])

        self.assertEqual(self.roles_of(self.ana), ['professor', 'student'])

    def test_exige_al_menos_un_rol(self):
        self.assertEqual(self.set_roles([]).status_code, 400)
        self.assertEqual(self.roles_of(self.ana), ['professor'])

    def test_solo_acepta_roles_de_usuarios_de_universidad(self):
        for role in [Role.UNIVERSITY_ADMIN, Role.FACULTY_ADMIN, Role.SUPERADMIN]:
            with self.subTest(role=role):
                self.assertEqual(self.set_roles([role]).status_code, 400)
        self.assertEqual(self.roles_of(self.ana), ['professor'])

    def test_no_asigna_roles_de_apoyo_si_la_universidad_no_los_usa(self):
        self.prueba.uses_support_roles = False
        self.prueba.save()

        response = self.set_roles([Role.PROFESSOR, Role.TEACHING_ASSISTANT])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['roles'], ['Esta universidad no usa ayudantes ni correctores.'])
        self.assertEqual(self.roles_of(self.ana), ['professor'])

    def test_conserva_un_rol_de_apoyo_que_ya_tenia_aunque_se_hayan_desactivado(self):
        RoleAssignment.objects.create(user=self.ana, role=Role.GRADER)
        self.prueba.uses_support_roles = False
        self.prueba.save()

        response = self.set_roles([Role.PROFESSOR, Role.GRADER])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.roles_of(self.ana), ['grader', 'professor'])

    def test_no_toca_los_roles_que_no_se_asignan_desde_aqui(self):
        RoleAssignment.objects.create(user=self.ana, role=Role.UNIVERSITY_ADMIN)

        response = self.set_roles([Role.STUDENT])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.roles_of(self.ana), ['student', 'university_admin'])


class DeactivateUserTests(UserApiTestCase):
    def setUp(self):
        super().setUp()
        self.ana = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR, Role.TEACHING_ASSISTANT], 12345678)
        self.deactivate_url = f'{USERS_URL}{self.ana.pk}/deactivate/'
        self.activate_url = f'{USERS_URL}{self.ana.pk}/activate/'

    def login(self, email='ana@prueba.cl'):
        return APIClient().post(LOGIN_URL, {'email': email, 'password': PASSWORD}, format='json')

    def test_desactiva_la_cuenta(self):
        response = self.client.post(self.deactivate_url)

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.ana.refresh_from_db()
        self.assertFalse(self.ana.is_active)

    def test_la_lista_muestra_el_estado_actualizado(self):
        self.client.post(self.deactivate_url)

        listed = self.client.get(USERS_URL).json()
        self.assertEqual([(user['email'], user['is_active']) for user in listed], [('ana@prueba.cl', False)])
        self.assertEqual(self.client.get(USERS_URL, {'active': 'false'}).json()[0]['email'], 'ana@prueba.cl')
        self.assertEqual(self.client.get(USERS_URL, {'active': 'true'}).json(), [])

    def test_un_usuario_desactivado_no_puede_iniciar_sesion(self):
        self.assertEqual(self.login().status_code, 200)
        self.client.post(self.deactivate_url)

        self.assertEqual(self.login().status_code, 400)

    def test_un_usuario_desactivado_pierde_la_sesion_que_tenia_abierta(self):
        ana_client = APIClient()
        ana_client.force_login(self.ana)
        self.assertTrue(ana_client.get('/api/accounts/session/').json()['authenticated'])

        self.client.post(self.deactivate_url)

        self.assertFalse(ana_client.get('/api/accounts/session/').json()['authenticated'])

    def test_conserva_la_informacion_de_la_cuenta(self):
        self.client.post(self.deactivate_url)

        ana = User.objects.get(pk=self.ana.pk)
        self.assertEqual(ana.profile.full_name, 'Ana')
        self.assertEqual(ana.profile.rut, '12345678-5')
        self.assertEqual(sorted(ana.role_assignments.values_list('role', flat=True)), ['professor', 'teaching_assistant'])
        self.assertEqual(ana.university, self.prueba)

    # Una universidad desactivada no admite nuevas operaciones: solo consultar y desactivar.
    def test_el_superadmin_no_reactiva_a_un_usuario_de_una_universidad_desactivada(self):
        self.client.post(self.deactivate_url)
        self.prueba.is_active = False
        self.prueba.save()

        response = self.superadmin_client().post(self.activate_url)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.ana.refresh_from_db()
        self.assertFalse(self.ana.is_active)

    def test_el_superadmin_si_consulta_y_desactiva_en_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()
        client = self.superadmin_client()

        self.assertEqual(client.get(f'{USERS_URL}{self.ana.pk}/').status_code, 200)
        self.assertEqual(client.post(self.deactivate_url).status_code, 200)
        self.ana.refresh_from_db()
        self.assertFalse(self.ana.is_active)

    def test_desactivar_una_cuenta_ya_desactivada_no_es_un_error(self):
        self.client.post(self.deactivate_url)

        self.assertEqual(self.client.post(self.deactivate_url).status_code, 200)

    def test_no_deja_registrar_otra_cuenta_con_el_mismo_correo_ni_rut(self):
        self.client.post(self.deactivate_url)

        response = self.client.post(USERS_URL, user_data(email='ana@prueba.cl'), format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'email', 'rut'})

    def test_reactiva_la_cuenta_y_vuelve_a_poder_entrar(self):
        self.client.post(self.deactivate_url)

        response = self.client.post(self.activate_url)

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.assertEqual(self.login().status_code, 200)

    def test_un_usuario_de_otra_universidad_o_inexistente_responde_404(self):
        other = self.add_registered_user(self.otra, 'beto', [Role.STUDENT], 11111111)

        for pk in [other.pk, 999999]:
            for action in ['deactivate', 'activate']:
                with self.subTest(pk=pk, action=action):
                    self.assertEqual(self.client.post(f'{USERS_URL}{pk}/{action}/').status_code, 404)
        other.refresh_from_db()
        self.assertTrue(other.is_active)

    def test_el_admin_no_se_desactiva_a_si_mismo_por_aqui(self):
        self.assertEqual(self.client.post(f'{USERS_URL}{self.admin.pk}/deactivate/').status_code, 404)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.is_active)

    def test_solo_lo_hacen_el_admin_de_universidad_y_el_superadmin(self):
        clients = [APIClient()]
        client = APIClient()
        client.force_login(self.add_user(self.prueba, 'profe', Role.PROFESSOR))
        clients.append(client)

        for client in clients:
            for url in [self.deactivate_url, self.activate_url]:
                self.assertEqual(client.post(url).status_code, 403)
        self.ana.refresh_from_db()
        self.assertTrue(self.ana.is_active)

    def test_el_superadmin_puede_desactivar_y_reactivar_en_cualquier_universidad(self):
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        client = APIClient()
        client.force_login(superadmin)

        self.assertFalse(client.post(self.deactivate_url).json()['is_active'])
        self.assertTrue(client.post(self.activate_url).json()['is_active'])


class AssignableUsersTests(UserApiTestCase):
    def test_incluye_solo_cuentas_activas_de_la_universidad(self):
        ana = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR], 12345678)
        self.add_registered_user(self.prueba, 'beto', [Role.PROFESSOR], 11111111, is_active=False)
        self.add_registered_user(self.otra, 'carla', [Role.PROFESSOR], 10000013)

        self.assertEqual(list(assignable_users(self.prueba)), [ana])

    def test_no_incluye_a_quienes_no_se_registraron_como_usuarios(self):
        self.assertEqual(list(assignable_users(self.prueba)), [])

    def test_se_puede_pedir_solo_un_rol(self):
        ana = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR], 12345678)
        beto = self.add_registered_user(self.prueba, 'beto', [Role.STUDENT], 11111111)

        self.assertEqual(list(assignable_users(self.prueba, Role.PROFESSOR)), [ana])
        self.assertEqual(list(assignable_users(self.prueba, Role.STUDENT)), [beto])
        self.assertEqual(list(assignable_users(self.prueba, Role.GRADER)), [])

    def test_un_usuario_desactivado_deja_de_estar_disponible(self):
        ana = self.add_registered_user(self.prueba, 'ana', [Role.PROFESSOR], 12345678)
        self.assertEqual(list(assignable_users(self.prueba)), [ana])

        self.client.post(f'{USERS_URL}{ana.pk}/deactivate/')

        self.assertEqual(list(assignable_users(self.prueba)), [])


BACKEND_DIR = Path(__file__).resolve().parent.parent
DEMO_FIXTURES = [
    BACKEND_DIR / 'institutions' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'accounts' / 'fixtures' / 'demo.json',
    BACKEND_DIR / 'user_management' / 'fixtures' / 'demo.json',
]


class DemoFixtureTests(TestCase):
    def load(self):
        call_command('loaddata', *DEMO_FIXTURES, verbosity=0)

    def test_carga_profesores_alumnos_ayudante_y_corrector_de_la_universidad_de_prueba(self):
        self.load()

        self.assertEqual(
            set(UserProfile.objects.filter(university__domain='prueba.cl').values_list('user__email', flat=True)),
            {
                'profesor@prueba.cl', 'profesor2@prueba.cl', 'profesor3@prueba.cl',
                'alumno@prueba.cl', 'alumno2@prueba.cl', 'alumno3@prueba.cl',
                'ayudante@prueba.cl', 'corrector@prueba.cl',
            },
        )
        self.assertTrue(User.objects.get(email='profesor@prueba.cl').has_role(Role.PROFESSOR))
        self.assertTrue(User.objects.get(email='alumno@prueba.cl').has_role(Role.STUDENT))
        self.assertTrue(User.objects.get(email='ayudante@prueba.cl').has_role(Role.TEACHING_ASSISTANT))
        self.assertTrue(User.objects.get(email='corrector@prueba.cl').has_role(Role.GRADER))

    def test_cada_cuenta_tiene_su_propia_contrasena(self):
        self.load()

        self.assertTrue(User.objects.get(email='profesor@prueba.cl').check_password('profesor-prueba'))
        self.assertTrue(User.objects.get(email='alumno@ensayo.cl').check_password('alumno-ensayo'))

    def test_carga_un_profesor_y_un_alumno_de_la_universidad_de_ensayo(self):
        self.load()

        self.assertEqual(
            set(UserProfile.objects.filter(university__domain='ensayo.cl').values_list('user__email', flat=True)),
            {'profesor@ensayo.cl', 'alumno@ensayo.cl'},
        )

    def test_se_puede_cargar_mas_de_una_vez(self):
        self.load()
        self.load()

        self.assertEqual(UserProfile.objects.count(), 10)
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
