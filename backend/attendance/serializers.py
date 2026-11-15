from django.utils import timezone
from rest_framework import serializers

from academics.models import Section
from academics.serializers import user_data

from .models import DATE_TAKEN, AttendanceStatus

DATE_IN_FUTURE = 'La fecha no puede ser posterior a hoy.'
DATE_OUTSIDE_PERIOD = 'La fecha debe estar dentro del período {code}: del {start:%d/%m/%Y} al {end:%d/%m/%Y}.'
NO_STUDENTS = 'La sección no tiene alumnos inscritos.'
UNKNOWN_STUDENT = 'La inscripción {pk} no es de un alumno inscrito en esta sección.'
REPEATED_STUDENT = 'La inscripción {pk} viene más de una vez.'
MISSING_MARKS = 'Falta la marca de: {names}.'
NO_CORRECTIONS = 'No hay marcas que corregir.'


class SectionSerializer(serializers.ModelSerializer):
    """
    La sección, con su curso y su período, para el encabezado de la pantalla. Las fechas del
    período limitan la fecha de una clase.
    """

    course = serializers.SerializerMethodField()
    period = serializers.SerializerMethodField()

    class Meta:
        model = Section
        fields = ['id', 'number', 'course', 'period']

    def get_course(self, section):
        course = section.course
        return {'id': course.pk, 'code': course.code, 'name': course.name}

    def get_period(self, section):
        period = section.academic_period
        return {
            'id': period.pk,
            'code': period.code,
            'start_date': period.start_date.isoformat(),
            'end_date': period.end_date.isoformat(),
        }


class MarkSerializer(serializers.Serializer):
    enrollment = serializers.IntegerField()
    status = serializers.ChoiceField(choices=AttendanceStatus.choices)


class ClassRecordSerializer(serializers.Serializer):
    """
    Lo que envía el profesor al registrar una clase (E5-01): la fecha y la marca de cada alumno
    inscrito. La sección viene del contexto (`context={'section': ...}`).

    La fecha debe estar dentro del período de la sección, no ser posterior a hoy y no tener ya
    una clase. Cada alumno inscrito debe venir una vez, con su marca; si falta alguno, sobra uno
    o la sección no tiene alumnos, no se guarda nada. Devuelve las marcas como pares
    (inscripción, marca).
    """

    date = serializers.DateField()
    records = MarkSerializer(many=True)

    def validate_date(self, value):
        section = self.context['section']
        period = section.academic_period
        # La fecha de hoy en Chile (TIME_ZONE), no la del servidor en UTC.
        if value > timezone.localdate():
            raise serializers.ValidationError(DATE_IN_FUTURE)
        if not period.start_date <= value <= period.end_date:
            raise serializers.ValidationError(
                DATE_OUTSIDE_PERIOD.format(code=period.code, start=period.start_date, end=period.end_date)
            )
        if section.class_sessions.filter(date=value).exists():
            raise serializers.ValidationError(DATE_TAKEN)
        return value

    def validate_records(self, items):
        enrollments = _enrolled_by_pk(self.context['section'])
        if not enrollments:
            raise serializers.ValidationError(NO_STUDENTS)
        marks = _paired(items, enrollments)
        seen = {enrollment.pk for enrollment, _ in marks}
        missing = [student_name(e.student) for pk, e in enrollments.items() if pk not in seen]
        if missing:
            raise serializers.ValidationError(MISSING_MARKS.format(names=', '.join(missing)))
        return marks


class CorrectionSerializer(serializers.Serializer):
    """
    Lo que envía el profesor al corregir una clase (E5-03): las marcas que cambian. La sección viene
    del contexto (`context={'section': ...}`).

    Cada marca debe ser de un alumno inscrito hoy en la sección, una sola vez. Los alumnos que no
    vienen quedan como estaban, así que no se le quita la marca a nadie. Devuelve las marcas como
    pares (inscripción, marca).
    """

    records = MarkSerializer(many=True)

    def validate_records(self, items):
        if not items:
            raise serializers.ValidationError(NO_CORRECTIONS)
        return _paired(items, _enrolled_by_pk(self.context['section']))


def _enrolled_by_pk(section):
    """Los alumnos inscritos hoy en la sección, por inscripción."""
    return {e.pk: e for e in section.enrollments.filter(is_active=True).select_related('student__profile')}


def _paired(items, enrollments):
    """
    Las marcas como pares (inscripción, marca). Rechaza una inscripción que no está entre
    `enrollments` o que viene más de una vez.
    """
    marks = {}
    for item in items:
        pk = item['enrollment']
        if pk not in enrollments:
            raise serializers.ValidationError(UNKNOWN_STUDENT.format(pk=pk))
        if pk in marks:
            raise serializers.ValidationError(REPEATED_STUDENT.format(pk=pk))
        marks[pk] = item['status']
    return [(enrollments[pk], status) for pk, status in marks.items()]


def student_name(user):
    return user.profile.full_name or user.email


def student_data(enrollment):
    """Un alumno inscrito: su inscripción, que es lo que se marca, y sus datos."""
    return {'enrollment': enrollment.pk, 'student': user_data(enrollment.student)}


def class_data(class_session):
    """Una clase: su fecha y quién la registró y cuándo."""
    return {
        'id': class_session.pk,
        'date': class_session.date,
        'recorded_by': user_data(class_session.recorded_by),
        'created_at': class_session.created_at,
    }
