from rest_framework.test import APIClient

from .models import Role, User
from .permissions import IsNotSuperAdmin
from .services import PASSWORDS_DIFFER, SAME_PASSWORD, WRONG_CURRENT_PASSWORD, create_account
from .tests import PASSWORD, SESSION_URL, InstitutionalSessionTestCase

CHANGE_PASSWORD_URL = '/api/accounts/password/'
NEW_PASSWORD = 'otra-clave-segura-456'


class ChangePasswordTests(InstitutionalSessionTestCase):
    """E1-29 · Cambiar mi contraseña."""

    def change(self, current=PASSWORD, new=NEW_PASSWORD, confirmation=None, **extra):
        data = {
            'current_password': current,
            'new_password': new,
            'new_password_confirmation': new if confirmation is None else confirmation,
        }
        return self.client.post(CHANGE_PASSWORD_URL, data, format='json', **self.csrf_header(), **extra)

    def assert_rejected(self, response, fields):
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), fields)
        self.profesor.refresh_from_db()
        self.assertTrue(self.profesor.check_password(PASSWORD))
        return response.json()

    def test_cambia_la_contrasena(self):
        self.login()

        response = self.change()

        self.assertEqual(response.status_code, 204)
        self.profesor.refresh_from_db()
        self.assertTrue(self.profesor.check_password(NEW_PASSWORD))
        self.assertFalse(self.profesor.check_password(PASSWORD))

    def test_la_sesion_sigue_iniciada(self):
        self.login()

        self.change()

        self.assertTrue(self.session()['authenticated'])

    def test_se_inicia_sesion_con_la_nueva_y_no_con_la_anterior(self):
        self.login()
        self.change()
        self.logout()

        self.assertEqual(self.login().status_code, 400)
        self.assertEqual(self.login(password=NEW_PASSWORD).status_code, 200)

    def test_cierra_las_demas_sesiones_de_la_cuenta(self):
        other_client = APIClient()
        other_client.force_login(self.profesor)
        self.login()

        self.change()

        self.assertFalse(other_client.get(SESSION_URL).json()['authenticated'])

    def test_rechaza_una_contrasena_actual_incorrecta(self):
        self.login()

        errors = self.assert_rejected(self.change(current='otra-clave'), {'current_password'})

        self.assertEqual(errors['current_password'], [WRONG_CURRENT_PASSWORD])

    def test_rechaza_una_confirmacion_que_no_coincide(self):
        self.login()

        errors = self.assert_rejected(self.change(confirmation='clave-distinta-789'), {'new_password_confirmation'})

        self.assertEqual(errors['new_password_confirmation'], [PASSWORDS_DIFFER])

    def test_rechaza_una_contrasena_nueva_debil(self):
        self.login()

        self.assert_rejected(self.change(new='1234'), {'new_password'})

    def test_rechaza_repetir_la_contrasena_actual(self):
        self.login()

        errors = self.assert_rejected(self.change(new=PASSWORD), {'new_password'})

        self.assertEqual(errors['new_password'], [SAME_PASSWORD])

    def test_informa_todos_los_errores_juntos(self):
        self.login()

        self.assert_rejected(
            self.change(current='otra-clave', new='1234', confirmation='4321'),
            {'current_password', 'new_password', 'new_password_confirmation'},
        )

    def test_informa_los_datos_que_faltan(self):
        self.login()

        response = self.client.post(CHANGE_PASSWORD_URL, {}, format='json', **self.csrf_header())

        self.assert_rejected(response, {'current_password', 'new_password', 'new_password_confirmation'})

    def test_lo_puede_hacer_cualquier_rol_institucional(self):
        for role in [Role.UNIVERSITY_ADMIN, Role.STUDENT, Role.TEACHING_ASSISTANT, Role.GRADER]:
            with self.subTest(role=role):
                user = create_account(f'{role}@prueba.cl', self.prueba, role, PASSWORD)
                self.client.force_login(user)

                self.assertEqual(self.change().status_code, 204)
                user.refresh_from_db()
                self.assertTrue(user.check_password(NEW_PASSWORD))

    def test_el_superadmin_no_puede(self):
        self.client.force_login(self.superadmin)

        response = self.change()

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {'detail': IsNotSuperAdmin.message})
        self.superadmin.refresh_from_db()
        self.assertTrue(self.superadmin.check_password(PASSWORD))

    def test_exige_una_sesion_iniciada(self):
        self.assertEqual(self.change().status_code, 403)

    def test_exige_el_token_csrf(self):
        self.login()
        data = {'current_password': PASSWORD, 'new_password': NEW_PASSWORD, 'new_password_confirmation': NEW_PASSWORD}

        response = self.client.post(CHANGE_PASSWORD_URL, data, format='json')

        self.assertEqual(response.status_code, 403)
        self.assertTrue(User.objects.get(pk=self.profesor.pk).check_password(PASSWORD))

    def test_no_puede_con_la_universidad_desactivada(self):
        self.login()
        self.prueba.is_active = False
        self.prueba.save()

        self.assertEqual(self.change().status_code, 403)
