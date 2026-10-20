import tempfile
from pathlib import Path

from django.test import TestCase, override_settings


class HealthTests(TestCase):
    def test_responde_sin_autenticacion(self):
        response = self.client.get('/api/health/')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok'})


class FrontendTests(TestCase):
    """Las rutas de React reciben el index.html del frontend compilado."""

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        (Path(directory.name) / 'index.html').write_text('<div id="root">berline</div>', encoding='utf-8')
        settings = override_settings(FRONTEND_DIST=directory.name)
        settings.enable()
        self.addCleanup(settings.disable)

    def test_entrega_el_index_en_las_rutas_de_react(self):
        for url in ['/', '/login', '/superadmin', '/superadmin/universidades/1/editar', '/inicio']:
            with self.subTest(url=url):
                response = self.client.get(url)

                self.assertEqual(response.status_code, 200)
                self.assertIn(b'berline', b''.join(response.streaming_content))
                self.assertEqual(response['Content-Type'], 'text/html; charset=utf-8')
                self.assertIn('no-cache', response['Cache-Control'])

    def test_no_cubre_la_api_ni_los_archivos(self):
        for url in ['/api/no-existe/', '/api', '/assets/no-existe.js', '/favicon.ico', '/static/no-existe.css']:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 404)

    def test_admin_sigue_redirigiendo_a_su_ruta(self):
        response = self.client.get('/admin')

        self.assertEqual(response.status_code, 301)
        self.assertEqual(response['Location'], '/admin/')

    def test_solo_acepta_lecturas(self):
        self.assertEqual(self.client.post('/superadmin').status_code, 405)

    def test_responde_404_si_el_frontend_no_esta_compilado(self):
        with override_settings(FRONTEND_DIST='/no-existe'):
            self.assertEqual(self.client.get('/superadmin').status_code, 404)
