from rest_framework import serializers

from academics.serializers import user_data
from grades.models import MAX_GRADE, MIN_GRADE, Grade
from grades.serializers import GRADE_OUT_OF_SCALE
from grades.views import GRADE_NOT_FOUND

JUSTIFICATION_REQUIRED = 'La justificación es obligatoria.'


class ExceptionRequestSerializer(serializers.Serializer):
    """
    Lo que manda el profesor al pedir una excepción (E7-06): la nota, la nota propuesta, dentro de la
    escala, y la justificación. La nota debe ser de un alumno inscrito en la sección, que viene del
    contexto (`context={'section': ...}`); en `grade` se devuelve la nota misma.
    """

    grade = serializers.IntegerField()
    proposed_value = serializers.DecimalField(max_digits=4, decimal_places=1)
    justification = serializers.CharField(
        error_messages={key: JUSTIFICATION_REQUIRED for key in ['required', 'null', 'blank']}
    )

    def validate_grade(self, pk):
        grades = Grade.objects.filter(evaluation__section=self.context['section'], enrollment__is_active=True)
        grade = grades.filter(pk=pk).first()
        if grade is None:
            raise serializers.ValidationError(GRADE_NOT_FOUND)
        return grade

    def validate_proposed_value(self, value):
        if not MIN_GRADE <= value <= MAX_GRADE:
            raise serializers.ValidationError(GRADE_OUT_OF_SCALE)
        return value


def exception_request_data(exception_request):
    """Una solicitud de excepción con su nota, su alumno, su estado y quién la pidió y la resolvió."""
    grade = exception_request.grade
    reviewed_by = exception_request.reviewed_by
    return {
        'id': exception_request.pk,
        'grade': {
            'id': grade.pk,
            'evaluation': {'id': grade.evaluation_id, 'name': grade.evaluation.name},
            'enrollment': grade.enrollment_id,
            'student': user_data(grade.enrollment.student),
        },
        'previous_value': str(exception_request.previous_value),
        'proposed_value': str(exception_request.proposed_value),
        'justification': exception_request.justification,
        'status': exception_request.status,
        'rejection_reason': exception_request.rejection_reason,
        'requested_by': user_data(exception_request.requested_by),
        'requested_at': exception_request.requested_at,
        'reviewed_by': None if reviewed_by is None else user_data(reviewed_by),
        'reviewed_at': exception_request.reviewed_at,
    }
