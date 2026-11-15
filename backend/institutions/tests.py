from unittest import mock

from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role, RoleAssignment, User

from .models import MIN_ATTENDANCE_OUT_OF_RANGE, Palette, University

UNIVERSITIES_URL = '/api/institutions/universities/'
SESSION_URL = '/api/accounts/session/'
PASSWORD = 'clave-segura-123'


def university_url(university, action=''):
    return f'{UNIVERSITIES_URL}{university.pk}/{action}'


def admin_url(university, admin, action=''):
    return university_url(university, f'admins/{admin.pk}/{action}')


def deactivate_admin_url(university, admin):
    return admin_url(university, admin, 'deactivate/')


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

    def add_user(self, university, name='admin', role=Role.UNIVERSITY_ADMIN):
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
        RoleAssignment.objects.create(user=user, role=role)
        return user


class PermissionTests(UniversityApiTestCase):
    """
    Solo el SuperAdmin administra universidades y a sus administradores. Ver y
    editar una universidad también lo puede su Admin (EditUniversityTests).
    """

    def setUp(self):
        super().setUp()
        self.admin = self.add_user(self.prueba)

    def requests(self):
        return [
            ('get', UNIVERSITIES_URL),
            ('post', UNIVERSITIES_URL),
            ('delete', university_url(self.prueba)),
            ('post', university_url(self.prueba, 'deactivate/')),
            ('post', university_url(self.prueba, 'activate/')),
            ('get', university_url(self.prueba, 'admins/')),
            ('post', university_url(self.prueba, 'admins/')),
            ('post', deactivate_admin_url(self.prueba, self.admin)),
            ('post', admin_url(self.prueba, self.admin, 'activate/')),
            ('delete', admin_url(self.prueba, self.admin)),
        ]

    def test_rechaza_sin_sesion(self):
        self.client.logout()
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

    def test_rechaza_a_un_admin_de_universidad(self):
        self.client.force_login(self.admin)
        for method, url in self.requests():
            with self.subTest(method=method, url=url):
                self.assertEqual(getattr(self.client, method)(url).status_code, 403)

        self.assertTrue(University.objects.get(pk=self.prueba.pk).is_active)
        self.assertTrue(User.objects.get(pk=self.admin.pk).is_active)
        self.assertEqual(User.objects.filter(university=self.prueba).count(), 1)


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

        self.assertEqual(
            set(response.json()[0]),
            {'id', 'name', 'domain', 'is_active', 'uses_support_roles', 'min_attendance', 'palette'},
        )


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
        self.assertEqual(self.client.post(f'{UNIVERSITIES_URL}999999/deactivate/').status_code, 404)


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
    """E1-06 · Eliminar universidad: solo una ya desactivada y sin nada asociado."""

    def setUp(self):
        super().setUp()
        self.prueba.is_active = False
        self.prueba.save()

    def test_elimina_una_universidad_desactivada_sin_datos_asociados(self):
        response = self.client.delete(university_url(self.prueba))

        self.assertEqual(response.status_code, 204)
        self.assertFalse(University.objects.filter(pk=self.prueba.pk).exists())

    def test_no_elimina_una_universidad_activa(self):
        activa = University.objects.create(name='Universidad Activa', domain='activa.cl')

        response = self.client.delete(university_url(activa))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Primero hay que desactivar la universidad.'})
        self.assertTrue(University.objects.filter(pk=activa.pk).exists())

    def test_no_elimina_una_universidad_con_usuarios(self):
        self.add_user(self.prueba)

        response = self.client.delete(university_url(self.prueba))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad tiene datos asociados; no se puede eliminar.'})
        self.assertTrue(University.objects.filter(pk=self.prueba.pk).exists())

    def test_no_modifica_otras_universidades(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl', is_active=False)
        self.add_user(otra)

        self.client.delete(university_url(self.prueba))

        self.assertTrue(University.objects.filter(pk=otra.pk).exists())
        self.assertTrue(User.objects.filter(university=otra).exists())

    def test_responde_404_si_no_existe(self):
        self.assertEqual(self.client.delete(f'{UNIVERSITIES_URL}999999/').status_code, 404)


class DeactivatedUniversityAccessTests(UniversityApiTestCase):
    """E1-06 · Los usuarios de la universidad retirada no pueden continuar accediendo."""

    def test_un_usuario_con_sesion_abierta_pierde_el_acceso(self):
        user_client = APIClient()
        user_client.force_login(self.add_user(self.prueba))
        self.assertTrue(user_client.get(SESSION_URL).json()['authenticated'])

        self.client.post(university_url(self.prueba, 'deactivate/'))

        self.assertFalse(user_client.get(SESSION_URL).json()['authenticated'])

    def test_recupera_el_acceso_al_reactivar_la_universidad(self):
        user_client = APIClient()
        user_client.force_login(self.add_user(self.prueba))
        self.client.post(university_url(self.prueba, 'deactivate/'))

        self.client.post(university_url(self.prueba, 'activate/'))

        self.assertTrue(user_client.get(SESSION_URL).json()['authenticated'])


class UniversityDetailTests(UniversityApiTestCase):
    def test_muestra_los_datos_de_la_universidad(self):
        response = self.client.get(university_url(self.prueba))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                'id': self.prueba.pk,
                'name': 'Universidad de Prueba',
                'domain': 'prueba.cl',
                'is_active': True,
                'uses_support_roles': True,
                'min_attendance': 70,
                'palette': 'terracotta',
            },
        )

    def test_responde_404_si_no_existe(self):
        response = self.client.get(f'{UNIVERSITIES_URL}999999/')

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La universidad no existe.'})


class EditUniversityTests(UniversityApiTestCase):
    """E1-05 · Editar mi universidad."""

    def setUp(self):
        super().setUp()
        self.admin = self.add_user(self.prueba)
        self.admin_client = APIClient()
        self.admin_client.force_login(self.admin)

    def edit(self, data, university=None, client=None):
        return (client or self.admin_client).patch(university_url(university or self.prueba), data, format='json')

    def test_el_admin_edita_los_datos_de_su_universidad(self):
        response = self.edit({'name': 'Universidad de Prueba Renovada'})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(University.objects.get(pk=self.prueba.pk).name, 'Universidad de Prueba Renovada')

    def test_al_volver_a_consultar_muestra_los_datos_actualizados(self):
        self.edit({'name': 'Universidad de Prueba Renovada', 'domain': 'renovada.cl'})

        response = self.admin_client.get(university_url(self.prueba))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['name'], 'Universidad de Prueba Renovada')
        self.assertEqual(response.json()['domain'], 'renovada.cl')

    def test_el_admin_no_ve_ni_edita_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        response = self.admin_client.get(university_url(otra))
        # La misma respuesta que una universidad que no existe, para no revelar cuáles hay.
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'La universidad no existe.'})
        self.assertEqual(self.edit({'name': 'Cambiada'}, university=otra).status_code, 404)
        self.assertEqual(University.objects.get(pk=otra.pk).name, 'Otra Universidad')

    def test_otros_roles_no_ven_ni_editan_su_universidad(self):
        profesor_client = APIClient()
        profesor_client.force_login(self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR))

        self.assertEqual(profesor_client.get(university_url(self.prueba)).status_code, 403)
        self.assertEqual(self.edit({'name': 'Cambiada'}, client=profesor_client).status_code, 403)

    def test_el_nuevo_dominio_no_puede_ser_el_de_otra_universidad(self):
        University.objects.create(name='Otra Universidad', domain='otra.cl', is_active=False)

        response = self.edit({'domain': 'OTRA.cl'})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'domain': ['Ya existe una universidad con este dominio.']})
        self.assertEqual(University.objects.get(pk=self.prueba.pk).domain, 'prueba.cl')

    def test_el_nombre_no_puede_ser_el_de_otra_universidad_activa(self):
        University.objects.create(name='Otra Universidad', domain='otra.cl')

        self.assertEqual(self.edit({'name': 'otra universidad'}).status_code, 400)

    def test_puede_guardar_sin_cambiar_su_propio_nombre_ni_dominio(self):
        response = self.edit({'name': 'Universidad de Prueba', 'domain': 'prueba.cl'})

        self.assertEqual(response.status_code, 200)

    def test_al_cambiar_el_dominio_cambia_el_correo_de_sus_usuarios(self):
        profesor = self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        admin_otra = self.add_user(otra)

        self.edit({'domain': 'nueva.cl'})

        self.assertEqual(User.objects.get(pk=self.admin.pk).email, 'admin@nueva.cl')
        self.assertEqual(User.objects.get(pk=profesor.pk).email, 'profesor@nueva.cl')
        self.assertEqual(User.objects.get(pk=admin_otra.pk).email, 'admin@otra.cl')

    def test_despues_de_cambiar_el_dominio_se_entra_con_el_correo_nuevo(self):
        self.edit({'domain': 'nueva.cl'})

        self.assertEqual(self.admin_client.get(SESSION_URL).json()['user']['email'], 'admin@nueva.cl')
        self.assertTrue(APIClient().login(email='admin@nueva.cl', password=PASSWORD))
        self.assertFalse(APIClient().login(email='admin@prueba.cl', password=PASSWORD))

    def test_no_usa_un_dominio_de_correos_de_otras_cuentas(self):
        # El SuperAdmin no tiene universidad, pero su correo es de example.com.
        response = self.edit({'domain': 'example.com'})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'domain': ['Otras cuentas ya usan correos de este dominio.']})
        self.assertEqual(User.objects.get(pk=self.admin.pk).email, 'admin@prueba.cl')

    def test_no_cambia_el_estado(self):
        response = self.edit({'is_active': False})

        self.assertEqual(response.status_code, 200)
        self.assertTrue(University.objects.get(pk=self.prueba.pk).is_active)

    def test_el_superadmin_edita_cualquier_universidad(self):
        response = self.edit({'name': 'Editada por el SuperAdmin'}, client=self.client)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(University.objects.get(pk=self.prueba.pk).name, 'Editada por el SuperAdmin')

    def test_no_edita_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()

        response = self.edit({'name': 'Cambiada'}, client=self.client)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertEqual(University.objects.get(pk=self.prueba.pk).name, 'Universidad de Prueba')


class SupportRolesTests(UniversityApiTestCase):
    """E1-09 · Configurar roles de apoyo."""

    def setUp(self):
        super().setUp()
        self.admin_client = APIClient()
        self.admin_client.force_login(self.add_user(self.prueba))

    def configure(self, value, university=None):
        return self.admin_client.patch(
            university_url(university or self.prueba), {'uses_support_roles': value}, format='json'
        )

    def test_una_universidad_nueva_usa_roles_de_apoyo(self):
        response = self.client.post(UNIVERSITIES_URL, {'name': 'Nueva', 'domain': 'nueva.cl'}, format='json')

        self.assertTrue(response.json()['uses_support_roles'])

    def test_el_admin_activa_y_desactiva_los_roles_de_apoyo(self):
        self.assertFalse(self.configure(False).json()['uses_support_roles'])
        self.assertFalse(University.objects.get(pk=self.prueba.pk).uses_support_roles)

        self.assertTrue(self.configure(True).json()['uses_support_roles'])
        self.assertTrue(University.objects.get(pk=self.prueba.pk).uses_support_roles)

    def test_se_aplica_a_toda_la_universidad(self):
        profesor_client = APIClient()
        profesor_client.force_login(self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR))

        self.configure(False)

        self.assertFalse(profesor_client.get(SESSION_URL).json()['user']['university']['uses_support_roles'])

    def test_al_volver_a_consultar_muestra_la_configuracion_guardada(self):
        self.configure(False)

        self.assertFalse(self.admin_client.get(university_url(self.prueba)).json()['uses_support_roles'])

    def test_no_configura_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        self.assertEqual(self.configure(False, university=otra).status_code, 404)
        self.assertTrue(University.objects.get(pk=otra.pk).uses_support_roles)


class PaletteTests(UniversityApiTestCase):
    """E1-30 · Configurar paleta de colores institucional."""

    def setUp(self):
        super().setUp()
        self.admin_client = APIClient()
        self.admin_client.force_login(self.add_user(self.prueba))

    def choose(self, palette, university=None, client=None):
        return (client or self.admin_client).patch(
            university_url(university or self.prueba), {'palette': palette}, format='json'
        )

    def test_una_universidad_nueva_usa_la_paleta_por_defecto(self):
        response = self.client.post(UNIVERSITIES_URL, {'name': 'Nueva', 'domain': 'nueva.cl'}, format='json')

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['palette'], Palette.TERRACOTTA)

    def test_el_superadmin_elige_la_paleta_al_registrar(self):
        response = self.client.post(
            UNIVERSITIES_URL, {'name': 'Nueva', 'domain': 'nueva.cl', 'palette': 'teal'}, format='json'
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(University.objects.get(domain='nueva.cl').palette, Palette.TEAL)

    def test_el_admin_elige_y_guarda_la_paleta_de_su_universidad(self):
        response = self.choose('blue')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['palette'], 'blue')
        self.assertEqual(University.objects.get(pk=self.prueba.pk).palette, Palette.BLUE)

    def test_al_volver_a_consultar_muestra_la_paleta_guardada_y_se_puede_cambiar(self):
        self.choose('violet')
        self.assertEqual(self.admin_client.get(university_url(self.prueba)).json()['palette'], 'violet')

        self.choose('green')
        self.assertEqual(self.admin_client.get(university_url(self.prueba)).json()['palette'], 'green')

    def test_rechaza_una_paleta_que_no_existe(self):
        response = self.choose('fucsia')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'palette'})
        self.assertEqual(University.objects.get(pk=self.prueba.pk).palette, Palette.TERRACOTTA)

    def test_no_cambia_la_paleta_de_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        self.choose('blue')

        self.assertEqual(University.objects.get(pk=otra.pk).palette, Palette.TERRACOTTA)

    def test_el_admin_no_cambia_la_paleta_de_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        self.assertEqual(self.choose('blue', university=otra).status_code, 404)
        self.assertEqual(University.objects.get(pk=otra.pk).palette, Palette.TERRACOTTA)

    def test_otros_roles_no_cambian_la_paleta(self):
        profesor_client = APIClient()
        profesor_client.force_login(self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR))

        self.assertEqual(self.choose('blue', client=profesor_client).status_code, 403)
        self.assertEqual(University.objects.get(pk=self.prueba.pk).palette, Palette.TERRACOTTA)

    def test_el_superadmin_cambia_la_paleta_de_cualquier_universidad(self):
        response = self.choose('teal', client=self.client)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(University.objects.get(pk=self.prueba.pk).palette, Palette.TEAL)

    def test_no_cambia_la_paleta_de_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()

        self.assertEqual(self.choose('blue', client=self.client).status_code, 409)
        self.assertEqual(University.objects.get(pk=self.prueba.pk).palette, Palette.TERRACOTTA)


class RegisterUniversityAdminTests(UniversityApiTestCase):
    """E1-07 · Registrar Admin de Universidad."""

    def register(self, email='Admin@Prueba.cl', password=PASSWORD):
        return self.client.post(
            university_url(self.prueba, 'admins/'), {'email': email, 'password': password}, format='json'
        )

    def test_registra_un_admin_para_una_universidad_existente(self):
        response = self.register()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(set(response.json()), {'id', 'email', 'is_active'})
        self.assertEqual(response.json()['email'], 'admin@prueba.cl')
        self.assertTrue(response.json()['is_active'])
        self.assertTrue(User.objects.get(email='admin@prueba.cl').has_role(Role.UNIVERSITY_ADMIN))

    def test_la_cuenta_queda_asociada_solo_a_la_universidad_seleccionada(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

        self.register()

        user = User.objects.get(email='admin@prueba.cl')
        self.assertEqual(user.university, self.prueba)
        self.assertFalse(User.objects.filter(university=otra).exists())

    def test_el_correo_debe_ser_del_dominio_de_la_universidad(self):
        University.objects.create(name='Otra Universidad', domain='otra.cl')

        response = self.register(email='admin@otra.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'email': ['El correo debe ser del dominio prueba.cl.']})
        self.assertFalse(User.objects.filter(email='admin@otra.cl').exists())

    def test_el_admin_registrado_puede_autenticarse_con_su_rol(self):
        self.register()

        admin_client = APIClient()
        self.assertTrue(admin_client.login(email='admin@prueba.cl', password=PASSWORD))
        session = admin_client.get(SESSION_URL).json()
        self.assertEqual(session['user']['roles'], [Role.UNIVERSITY_ADMIN])

    def test_permite_varios_admins_por_universidad(self):
        self.register()

        self.assertEqual(self.register(email='otro.admin@prueba.cl').status_code, 201)

    def test_no_permite_un_correo_que_ya_tiene_cuenta(self):
        self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)

        response = self.register(email='profesor@prueba.cl')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'email': ['Ya existe una cuenta con este correo.']})
        self.assertFalse(User.objects.get(email='profesor@prueba.cl').has_role(Role.UNIVERSITY_ADMIN))

    def test_rechaza_una_contrasena_debil(self):
        response = self.register(password='1234')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'password'})
        self.assertFalse(User.objects.filter(email='admin@prueba.cl').exists())

    def test_informa_los_datos_que_faltan(self):
        response = self.client.post(university_url(self.prueba, 'admins/'), {}, format='json')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {'email', 'password'})

    def test_no_registra_en_una_universidad_desactivada(self):
        self.prueba.is_active = False
        self.prueba.save()

        response = self.register()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertFalse(User.objects.filter(university=self.prueba).exists())

    def test_responde_404_si_la_universidad_no_existe(self):
        response = self.client.post(f'{UNIVERSITIES_URL}999999/admins/', {'email': 'a@b.cl', 'password': PASSWORD})

        self.assertEqual(response.status_code, 404)


class ListUniversityAdminsTests(UniversityApiTestCase):
    """E1-08 · La administración de la universidad muestra el estado de cada cuenta."""

    def test_muestra_los_admins_de_la_universidad_con_su_estado(self):
        self.add_user(self.prueba)
        inactive = self.add_user(self.prueba, name='antiguo')
        inactive.is_active = False
        inactive.save()

        response = self.client.get(university_url(self.prueba, 'admins/'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [(admin['email'], admin['is_active']) for admin in response.json()],
            [('admin@prueba.cl', True), ('antiguo@prueba.cl', False)],
        )

    def test_no_incluye_admins_de_otra_universidad_ni_otros_roles(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        self.add_user(otra)
        self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)

        response = self.client.get(university_url(self.prueba, 'admins/'))

        self.assertEqual(response.json(), [])

    def test_responde_404_si_la_universidad_no_existe(self):
        self.assertEqual(self.client.get(f'{UNIVERSITIES_URL}999999/admins/').status_code, 404)


class DeactivateUniversityAdminTests(UniversityApiTestCase):
    """E1-08 · Desactivar Admin de Universidad."""

    def setUp(self):
        super().setUp()
        self.admin = self.add_user(self.prueba)

    def deactivate(self, admin=None):
        return self.client.post(deactivate_admin_url(self.prueba, admin or self.admin))

    def test_desactiva_la_cuenta_del_admin(self):
        response = self.deactivate()

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['is_active'])
        self.assertFalse(User.objects.get(pk=self.admin.pk).is_active)

    def test_la_cuenta_desactivada_no_puede_iniciar_sesion(self):
        self.deactivate()

        self.assertFalse(APIClient().login(email='admin@prueba.cl', password=PASSWORD))

    def test_una_sesion_abierta_pierde_el_acceso(self):
        admin_client = APIClient()
        admin_client.force_login(self.admin)

        self.deactivate()

        self.assertFalse(admin_client.get(SESSION_URL).json()['authenticated'])

    def test_no_elimina_la_universidad_ni_sus_datos(self):
        self.deactivate()

        self.prueba.refresh_from_db()
        self.assertTrue(self.prueba.is_active)
        admin = User.objects.get(pk=self.admin.pk)
        self.assertEqual(admin.university, self.prueba)
        self.assertTrue(admin.has_role(Role.UNIVERSITY_ADMIN))

    def test_la_consulta_muestra_el_estado_actualizado(self):
        self.deactivate()

        response = self.client.get(university_url(self.prueba, 'admins/'))

        self.assertEqual(response.json(), [{'id': self.admin.pk, 'email': 'admin@prueba.cl', 'is_active': False}])

    def test_no_modifica_a_los_demas_admins(self):
        otro = self.add_user(self.prueba, name='otro')

        self.deactivate()

        self.assertTrue(User.objects.get(pk=otro.pk).is_active)

    def test_responde_404_con_el_admin_de_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        admin_otra = self.add_user(otra)

        response = self.deactivate(admin=admin_otra)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'detail': 'El administrador no existe en esta universidad.'})
        self.assertTrue(User.objects.get(pk=admin_otra.pk).is_active)

    def test_responde_404_con_una_cuenta_que_no_es_admin(self):
        profesor = self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)

        response = self.deactivate(admin=profesor)

        self.assertEqual(response.status_code, 404)
        self.assertTrue(User.objects.get(pk=profesor.pk).is_active)


class ActivateUniversityAdminTests(UniversityApiTestCase):
    """Reactivar un Admin de Universidad desactivado."""

    def setUp(self):
        super().setUp()
        self.admin = self.add_user(self.prueba)
        self.admin.is_active = False
        self.admin.save()

    def activate(self, admin=None):
        return self.client.post(admin_url(self.prueba, admin or self.admin, 'activate/'))

    def test_reactiva_la_cuenta(self):
        response = self.activate()

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['is_active'])
        self.assertTrue(User.objects.get(pk=self.admin.pk).is_active)

    def test_la_cuenta_reactivada_puede_volver_a_iniciar_sesion(self):
        self.activate()

        self.assertTrue(APIClient().login(email='admin@prueba.cl', password=PASSWORD))

    def test_no_reactiva_en_una_universidad_desactivada(self):
        self.client.post(university_url(self.prueba, 'deactivate/'))

        response = self.activate()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La universidad está desactivada.'})
        self.assertFalse(User.objects.get(pk=self.admin.pk).is_active)

    def test_responde_404_con_el_admin_de_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        admin_otra = self.add_user(otra)
        admin_otra.is_active = False
        admin_otra.save()

        response = self.activate(admin=admin_otra)

        self.assertEqual(response.status_code, 404)
        self.assertFalse(User.objects.get(pk=admin_otra.pk).is_active)

    def test_responde_404_con_una_cuenta_que_no_es_admin(self):
        profesor = self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)
        profesor.is_active = False
        profesor.save()

        response = self.activate(admin=profesor)

        self.assertEqual(response.status_code, 404)
        self.assertFalse(User.objects.get(pk=profesor.pk).is_active)


class DeleteUniversityAdminTests(UniversityApiTestCase):
    """E1-08 · Eliminar un Admin de Universidad ya desactivado."""

    def setUp(self):
        super().setUp()
        self.admin = self.add_user(self.prueba)
        self.admin.is_active = False
        self.admin.save()

    def delete(self, admin=None):
        return self.client.delete(admin_url(self.prueba, admin or self.admin))

    def test_elimina_la_cuenta_con_sus_roles(self):
        response = self.delete()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.admin.pk).exists())
        self.assertFalse(RoleAssignment.objects.filter(user_id=self.admin.pk).exists())
        self.assertEqual(self.client.get(university_url(self.prueba, 'admins/')).json(), [])

    def test_libera_el_correo_para_registrarlo_de_nuevo(self):
        self.delete()

        response = self.client.post(
            university_url(self.prueba, 'admins/'),
            {'email': 'admin@prueba.cl', 'password': PASSWORD},
            format='json',
        )

        self.assertEqual(response.status_code, 201)

    def test_no_elimina_la_universidad(self):
        self.delete()

        self.assertTrue(University.objects.filter(pk=self.prueba.pk, is_active=True).exists())

    def test_vaciada_la_universidad_se_puede_eliminar(self):
        self.client.post(university_url(self.prueba, 'deactivate/'))
        self.delete()

        self.assertEqual(self.client.delete(university_url(self.prueba)).status_code, 204)

    def test_no_elimina_un_admin_activo(self):
        activo = self.add_user(self.prueba, name='activo')

        response = self.delete(admin=activo)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'Primero hay que desactivar la cuenta.'})
        self.assertTrue(User.objects.filter(pk=activo.pk).exists())

    def test_no_elimina_una_cuenta_con_otros_roles(self):
        RoleAssignment.objects.create(user=self.admin, role=Role.PROFESSOR)

        response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La cuenta tiene otros roles; no se puede eliminar.'})
        self.assertTrue(User.objects.filter(pk=self.admin.pk).exists())

    def test_no_elimina_una_cuenta_que_otra_app_protege(self):
        with mock.patch.object(User, 'delete', side_effect=ProtectedError('protegida', set())):
            response = self.delete()

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {'detail': 'La cuenta tiene datos asociados; no se puede eliminar.'})

    def test_responde_404_con_el_admin_de_otra_universidad(self):
        otra = University.objects.create(name='Otra Universidad', domain='otra.cl')
        admin_otra = self.add_user(otra)
        admin_otra.is_active = False
        admin_otra.save()

        response = self.delete(admin=admin_otra)

        self.assertEqual(response.status_code, 404)
        self.assertTrue(User.objects.filter(pk=admin_otra.pk).exists())

    def test_responde_404_con_una_cuenta_que_no_es_admin(self):
        profesor = self.add_user(self.prueba, name='profesor', role=Role.PROFESSOR)
        profesor.is_active = False
        profesor.save()

        response = self.delete(admin=profesor)

        self.assertEqual(response.status_code, 404)
        self.assertTrue(User.objects.filter(pk=profesor.pk).exists())


class MinAttendanceTests(UniversityApiTestCase):
    """La asistencia mínima de la universidad, que usa la auditoría del curso (E7-03)."""

    def setUp(self):
        super().setUp()
        self.admin_client = APIClient()
        self.admin_client.force_login(self.add_user(self.prueba))

    def configure(self, value):
        return self.admin_client.patch(university_url(self.prueba), {'min_attendance': value}, format='json')

    def test_una_universidad_nueva_tiene_70_por_ciento(self):
        response = self.client.post(UNIVERSITIES_URL, {'name': 'Nueva', 'domain': 'nueva.cl'}, format='json')

        self.assertEqual(response.json()['min_attendance'], 70)

    def test_el_admin_de_universidad_la_cambia(self):
        response = self.configure(75)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['min_attendance'], 75)
        self.assertEqual(University.objects.get(pk=self.prueba.pk).min_attendance, 75)
        self.assertEqual(self.admin_client.get(university_url(self.prueba)).json()['min_attendance'], 75)

    def test_acepta_los_extremos(self):
        self.assertEqual(self.configure(0).status_code, 200)
        self.assertEqual(self.configure(100).status_code, 200)

    def test_rechaza_un_valor_fuera_de_rango(self):
        for value in (-1, 101):
            response = self.configure(value)

            self.assertEqual(response.status_code, 400, value)
            self.assertEqual(response.json()['min_attendance'], [MIN_ATTENDANCE_OUT_OF_RANGE])
        self.assertEqual(University.objects.get(pk=self.prueba.pk).min_attendance, 70)
