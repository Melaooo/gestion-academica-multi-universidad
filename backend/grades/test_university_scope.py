from django.test import TestCase

from academics.models import SectionSupportStaffMember
from accounts.models import Role
from institutions.models import University

from .models import Evaluation, Grade
from .test_grades import GradesScenario


class OtherUniversityTests(GradesScenario, TestCase):
    """Un usuario de otra universidad no ve ni cambia nada de esta (riesgos R1 y R2 de la Entrega 3)."""

    def setUp(self):
        super().setUp()
        self.grade(self.ana_enrollment, 5.0, evaluation=self.control)
        self.pendiente = self.grade(self.beto_enrollment, 4.0, Grade.Status.PENDING, by=self.ayudante)
        self.otra = University.objects.create(name='Otra Universidad', domain='otra.cl')

    def sections(self, evaluation=None):
        base = f'/api/grades/my-sections/{self.section.pk}'
        evaluation = evaluation or self.control
        return {
            'get': [
                f'{base}/evaluations/',
                f'{base}/evaluations/{evaluation.pk}/grades/',
                f'{base}/gradebook/',
                f'{base}/pending-grades/',
            ],
            'post': [
                f'{base}/evaluations/',
                f'{base}/pending-grades/{self.pendiente.pk}/approve/',
                f'{base}/pending-grades/{self.pendiente.pk}/reject/',
            ],
        }

    def test_un_profesor_de_otra_universidad_no_llega_a_la_seccion(self):
        self.client.force_login(self.registered('intruso', Role.PROFESSOR, university=self.otra))

        for url in self.sections()['get']:
            self.assertEqual(self.client.get(url).status_code, 404, url)
        for url in self.sections()['post']:
            self.assertEqual(self.client.post(url, {'name': 'X'}).status_code, 404, url)
        self.assertEqual(self.client.put(f'/api/grades/my-sections/{self.section.pk}/weights/', {'weights': []}, format='json').status_code, 404)
        self.assertEqual(Grade.objects.get(pk=self.pendiente.pk).status, Grade.Status.PENDING)

    def test_un_profesor_de_otra_universidad_no_cambia_evaluaciones_ni_notas(self):
        self.client.force_login(self.registered('intruso', Role.PROFESSOR, university=self.otra))
        base = f'/api/grades/my-sections/{self.section.pk}/evaluations'

        response = self.client.patch(f'{base}/{self.examen.pk}/', {'name': 'Otro nombre'}, format='json')
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.client.delete(f'{base}/{self.examen.pk}/').status_code, 404)
        response = self.client.put(
            f'{base}/{self.control.pk}/grades/',
            {'grades': [{'enrollment': self.ana_enrollment.pk, 'value': 1.0}]},
            format='json',
        )
        self.assertEqual(response.status_code, 404)

        self.assertEqual(Evaluation.objects.get(pk=self.examen.pk).name, 'Examen')
        self.assertEqual(self.stored(), [('ana@prueba.cl', '5.0', 'official'), ('beto@prueba.cl', '4.0', 'pending')])

    def test_un_ayudante_de_otra_universidad_no_llega_a_la_hoja_de_apoyo(self):
        intruso = self.registered('intruso', Role.TEACHING_ASSISTANT, university=self.otra)
        SectionSupportStaffMember.objects.create(
            section=self.section, user=intruso, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
        )
        self.client.force_login(intruso)

        self.assertEqual(self.client.get(f'/api/grades/my-support-sections/{self.section.pk}/grades/').status_code, 404)
        response = self.client.put(
            f'/api/grades/my-support-sections/{self.section.pk}/evaluations/{self.examen.pk}/grades/',
            {'grades': [{'enrollment': self.ana_enrollment.pk, 'value': 7.0}]},
            format='json',
        )
        self.assertEqual(response.status_code, 404)

    def test_un_alumno_de_otra_universidad_no_ve_estas_notas(self):
        intruso = self.registered('intruso', Role.STUDENT, university=self.otra)
        self.client.force_login(intruso)

        self.assertEqual(self.client.get('/api/grades/my-grades/').json()['sections'], [])
