from decimal import Decimal

from academics.models import Enrollment
from accounts.models import Role, RoleAssignment, User
from grades.models import Evaluation, Grade
from grades.testing import GradesApiMixin

from .models import ExceptionRequest


class ExceptionsScenario(GradesApiMixin):
    """
    Escenario común de las pruebas de excepciones: la sección del profesor con un alumno inscrito y
    su nota oficial de 5,0 en el «Control 1». El profesor ya tiene la sesión iniciada.
    """

    def setUp(self):
        super().setUp()
        self.ana = self.registered('ana', Role.STUDENT)
        self.ana_enrollment = Enrollment.objects.create(section=self.section, student=self.ana)
        self.control = Evaluation.objects.create(section=self.section, name='Control 1')
        self.ana_grade = self.official_grade(self.ana_enrollment, '5.0')

    def official_grade(self, enrollment, value, evaluation=None):
        return Grade.objects.create(
            evaluation=evaluation or self.control,
            enrollment=enrollment,
            value=Decimal(value),
            status=Grade.Status.OFFICIAL,
            entered_by=self.profe,
        )

    def faculty_admin(self, name='decana', faculty=None):
        """
        El Admin de Facultad de `faculty`, por defecto la de la carrera del curso: quien revisa y
        resuelve las solicitudes.
        """
        faculty = faculty or self.program.faculty
        return self.registered(name, Role.FACULTY_ADMIN, university=faculty.university, faculty=faculty)

    def exception_request(self, proposed='6.0', grade=None, save=True, **fields):
        """
        Una solicitud del profesor para `grade` (por defecto, la nota de ana) con la nota propuesta.
        Con `save=False` queda sin guardar, por ejemplo para revisarla con `full_clean`.
        """
        grade = grade or self.ana_grade
        fields.setdefault('justification', 'Hubo un error al digitar la nota del control.')
        exception_request = ExceptionRequest(
            grade=grade,
            previous_value=grade.value,
            proposed_value=Decimal(proposed),
            requested_by=self.profe,
            **fields,
        )
        if save:
            exception_request.save()
        return exception_request

    def login_as_superadmin(self):
        """Inicia sesión como el SuperAdmin, que pasa los permisos por rol pero no tiene secciones propias."""
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)
