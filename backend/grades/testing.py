from datetime import date, timedelta
from unittest.mock import patch

from rest_framework.test import APIClient

from academics.models import Section
from academics.tests import PASSWORD, create_course, create_period, create_program
from accounts.models import Role, RoleAssignment, User
from institutions.models import University
from user_management.models import UserProfile


class GradesApiMixin:
    """
    Escenario común de las pruebas de notas: una universidad con un curso, un período, un
    profesor y su sección. El profesor ya tiene la sesión iniciada.
    """

    def setUp(self):
        # El acta depende de la fecha de hoy: las pruebas fijan el día para no vencer con el tiempo.
        # Ojo: el parche reemplaza `django.utils.timezone.localdate` en todo el proceso mientras dura
        # cada prueba, no solo en academics.models. Todo código que llame a localdate() durante
        # estas pruebas recibe este día; si una prueba necesita la fecha real, que no use este mixin.
        today = patch('academics.models.timezone.localdate', return_value=date(2026, 9, 1))
        self.today = today.start()
        self.addCleanup(today.stop)
        self.client = APIClient()
        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.program = create_program(self.prueba, name='Ingeniería Civil')
        self.course = create_course(self.prueba, program=self.program)
        self.period = create_period(self.prueba)
        self.profe = self.registered('profe', Role.PROFESSOR)
        self.section = self.new_section(1, self.profe)
        self.client.force_login(self.profe)

    def registered(self, name, role=Role.STUDENT, rut=None, university=None, faculty=None):
        university = university or self.prueba
        user = User.objects.create_user(f'{name}@{university.domain}', PASSWORD, university=university)
        RoleAssignment.objects.create(user=user, role=role, faculty=faculty)
        UserProfile.objects.create(
            user=user,
            full_name=name.title(),
            nationality='Chilena',
            rut=rut or f'{abs(hash(name)) % 90000000 + 10000000}-1',
            address='Calle 1',
        )
        return user

    def new_section(self, number, professor=None, **fields):
        return Section.objects.create(
            course=self.course, academic_period=self.period, number=number, capacity=40, professor=professor, **fields
        )

    def close_record(self):
        """Deja el día siguiente a la fecha de cierre de notas: el acta queda cerrada."""
        self.today.return_value = self.period.grades_deadline + timedelta(days=1)
