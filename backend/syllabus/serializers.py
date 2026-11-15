from django.urls import reverse
from rest_framework import serializers

from academics.models import Course, Section

from .models import (
    CONTENT_MAX_LENGTH,
    PDF_AND_CONTENT,
    CourseSyllabus,
    ScheduleEntry,
    SectionStructure,
    StructureUnit,
    date_outside_period_message,
)

# El syllabus es un PDF de hasta 10 MB o un texto redactado de hasta 50.000 caracteres.
PDF_MAX_SIZE = 10 * 1024 * 1024
NOT_A_PDF = 'El archivo debe ser un PDF.'
PDF_TOO_LARGE = 'El archivo no puede pesar más de 10 MB.'
CONTENT_TOO_LONG = 'El syllabus redactado no puede tener más de 50.000 caracteres.'


class SectionSerializer(serializers.ModelSerializer):
    """Sección con su curso y su período. Las fechas del período limitan las del cronograma."""

    course = serializers.SerializerMethodField()
    period = serializers.SerializerMethodField()

    class Meta:
        model = Section
        fields = ['id', 'number', 'is_active', 'course', 'period']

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


class CurrentStructureSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = SectionStructure
        fields = ['id', 'reviewed_at']


class OpenStructureSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = SectionStructure
        fields = ['id', 'status']


class MySectionSerializer(SectionSerializer):
    """
    Sección del profesor, con su versión vigente y su propuesta abierta, o `null` si no hay.

    Necesita las propuestas precargadas en `current_structures` y `open_structures`,
    como hace la vista `my_sections`, para no consultar una vez por sección.
    """

    current_structure = serializers.SerializerMethodField()
    open_structure = serializers.SerializerMethodField()

    class Meta(SectionSerializer.Meta):
        fields = [*SectionSerializer.Meta.fields, 'current_structure', 'open_structure']

    def get_current_structure(self, section):
        current = next(iter(section.current_structures), None)
        return current and CurrentStructureSummarySerializer(current).data

    def get_open_structure(self, section):
        proposal = next(iter(section.open_structures), None)
        return proposal and OpenStructureSummarySerializer(proposal).data


class UnitSerializer(serializers.ModelSerializer):
    class Meta:
        model = StructureUnit
        fields = ['order', 'title', 'description']


class ScheduleEntrySerializer(serializers.ModelSerializer):
    # La unidad se identifica por su número, igual que al guardar.
    unit = serializers.SerializerMethodField()

    class Meta:
        model = ScheduleEntry
        fields = ['date', 'activity', 'unit']

    def get_unit(self, entry):
        return entry.unit and entry.unit.order


class StructureSerializer(serializers.ModelSerializer):
    """
    Propuesta de estructura, con el formato del contrato de E3. Un motivo de rechazo
    vacío, y quien todavía no la envía o no la revisa, salen como null.
    """

    section = SectionSerializer(read_only=True)
    rejection_reason = serializers.SerializerMethodField()
    units = UnitSerializer(many=True, read_only=True)
    schedule = ScheduleEntrySerializer(many=True, read_only=True)
    submitted_by = serializers.SerializerMethodField()
    reviewed_by = serializers.SerializerMethodField()

    class Meta:
        model = SectionStructure
        fields = [
            'id',
            'section',
            'status',
            'rejection_reason',
            'units',
            'schedule',
            'updated_at',
            'submitted_at',
            'submitted_by',
            'reviewed_at',
            'reviewed_by',
        ]

    def get_rejection_reason(self, structure):
        return structure.rejection_reason or None

    def get_submitted_by(self, structure):
        return structure.submitted_by and structure.submitted_by.email

    def get_reviewed_by(self, structure):
        return structure.reviewed_by and structure.reviewed_by.email


class StudentStructureSerializer(StructureSerializer):
    """
    La versión vigente tal como la ve el alumno (E3-13): su contenido y desde cuándo rige. Sin los
    datos internos de la revisión: ni el motivo de un rechazo anterior, que la propuesta conserva al
    aprobarse, ni quién la envió y la aprobó.
    """

    rejection_reason = None
    submitted_by = None
    reviewed_by = None

    class Meta(StructureSerializer.Meta):
        fields = ['id', 'section', 'status', 'units', 'schedule', 'reviewed_at']


class ReviewStructureSerializer(serializers.ModelSerializer):
    """
    Propuesta de estructura en la lista del Admin de Carrera: su sección, su estado y
    quién la envió y cuándo (E3-07). El detalle completo está en structures/<id>/.
    """

    section = SectionSerializer(read_only=True)
    submitted_by = serializers.SerializerMethodField()

    class Meta:
        model = SectionStructure
        fields = ['id', 'section', 'status', 'submitted_at', 'submitted_by']

    def get_submitted_by(self, structure):
        return structure.submitted_by and structure.submitted_by.email


class UnitInputSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=200)
    description = serializers.CharField(allow_blank=True, default='')


class ScheduleEntryInputSerializer(serializers.Serializer):
    date = serializers.DateField()
    activity = serializers.CharField(max_length=200)
    unit = serializers.IntegerField(min_value=1, allow_null=True, default=None)

    def validate_date(self, value):
        period = self.context['period']
        if not (period.start_date <= value <= period.end_date):
            raise serializers.ValidationError(date_outside_period_message(period))
        return value

    def validate_unit(self, value):
        # La unidad tiene que estar en la lista enviada. Si la lista no es válida, no hay
        # contra qué comparar, y su propio error ya lo informa.
        unit_count = self.context.get('unit_count')
        if value is not None and unit_count is not None and value > unit_count:
            raise serializers.ValidationError(f'No existe la unidad {value}.')
        return value


class StructureContentSerializer(serializers.Serializer):
    """
    Lo que guarda el profesor (PUT): todas las unidades y todo el cronograma. El número de
    cada unidad es su posición en la lista, y cada fila indica su unidad con ese número.

    Los errores de una lista salen con el formato de DRF: un objeto con la posición de
    cada fila que tiene errores, por ejemplo {"schedule": {"1": {"date": [...]}}}.
    Necesita el período de la sección en el contexto: `context={'period': ...}`.
    """

    units = UnitInputSerializer(many=True)
    schedule = ScheduleEntryInputSerializer(many=True)

    def to_internal_value(self, data):
        # Cada fila revisa su unidad mientras se valida, para que ese error salga junto con
        # los demás y no recién cuando todo lo otro esté bien. Para eso necesita saber
        # cuántas unidades vienen.
        units = data.get('units') if isinstance(data, dict) else None
        self.context['unit_count'] = len(units) if isinstance(units, list) else None
        return super().to_internal_value(data)


class CourseSerializer(serializers.ModelSerializer):
    """Curso de un syllabus. Si está desactivado, su syllabus se puede consultar, pero no cambiar."""

    class Meta:
        model = Course
        fields = ['id', 'code', 'name', 'is_active']


class CurrentSyllabusSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = CourseSyllabus
        fields = ['id', 'reviewed_at']


class OpenSyllabusSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = CourseSyllabus
        fields = ['id', 'status']


class MyCourseSerializer(CourseSerializer):
    """
    Curso del profesor, con la versión vigente y la propuesta abierta de su syllabus, o
    `null` si no hay.

    Necesita las propuestas precargadas en `current_syllabi` y `open_syllabi`, como hace
    la vista `my_courses`, para no consultar una vez por curso.
    """

    current_syllabus = serializers.SerializerMethodField()
    open_syllabus = serializers.SerializerMethodField()

    class Meta(CourseSerializer.Meta):
        fields = [*CourseSerializer.Meta.fields, 'current_syllabus', 'open_syllabus']

    def get_current_syllabus(self, course):
        current = next(iter(course.current_syllabi), None)
        return current and CurrentSyllabusSummarySerializer(current).data

    def get_open_syllabus(self, course):
        proposal = next(iter(course.open_syllabi), None)
        return proposal and OpenSyllabusSummarySerializer(proposal).data


class SyllabusSerializer(serializers.ModelSerializer):
    """
    Propuesta de syllabus, con el formato del contrato de E3. Un motivo de rechazo
    vacío, y quien todavía no la envía o no la revisa, salen como null. Trae `file`
    si el syllabus es un PDF y `content`, el Markdown, si es un texto redactado
    (E3-14); el otro sale como null.
    """

    course = CourseSerializer(read_only=True)
    rejection_reason = serializers.SerializerMethodField()
    file = serializers.SerializerMethodField()
    content = serializers.SerializerMethodField()
    submitted_by = serializers.SerializerMethodField()
    reviewed_by = serializers.SerializerMethodField()

    class Meta:
        model = CourseSyllabus
        fields = [
            'id',
            'course',
            'status',
            'rejection_reason',
            'file',
            'content',
            'change_reason',
            'updated_at',
            'submitted_at',
            'submitted_by',
            'reviewed_at',
            'reviewed_by',
        ]

    def get_rejection_reason(self, syllabus):
        return syllabus.rejection_reason or None

    def get_file(self, syllabus):
        # Solo los datos del PDF: el archivo mismo se descarga aparte, desde su url.
        if not syllabus.pdf_size:
            return None
        return {
            'name': syllabus.pdf_name,
            'size': syllabus.pdf_size,
            'url': reverse('syllabus-file', args=[syllabus.pk]),
        }

    def get_content(self, syllabus):
        return syllabus.content or None

    def get_submitted_by(self, syllabus):
        return syllabus.submitted_by and syllabus.submitted_by.email

    def get_reviewed_by(self, syllabus):
        return syllabus.reviewed_by and syllabus.reviewed_by.email


class StudentSyllabusSerializer(SyllabusSerializer):
    """
    El syllabus vigente tal como lo ve el alumno (E3-13): su PDF o su texto redactado (E3-14) y desde cuándo rige. Sin los datos
    internos de la revisión: ni el motivo de un rechazo anterior ni el del cambio, ni quién lo envió
    y lo aprobó.
    """

    rejection_reason = None
    submitted_by = None
    reviewed_by = None

    class Meta(SyllabusSerializer.Meta):
        fields = ['id', 'course', 'status', 'file', 'content', 'reviewed_at']


class ReviewSyllabusSerializer(serializers.ModelSerializer):
    """
    Propuesta de syllabus en la lista del Admin de Carrera: su curso, su estado y quién la
    envió y cuándo (E3-07). El detalle completo, con el PDF o el texto, está en syllabi/<id>/.
    """

    course = CourseSerializer(read_only=True)
    submitted_by = serializers.SerializerMethodField()

    class Meta:
        model = CourseSyllabus
        fields = ['id', 'course', 'status', 'submitted_at', 'submitted_by']

    def get_submitted_by(self, syllabus):
        return syllabus.submitted_by and syllabus.submitted_by.email


class NewlineCharField(serializers.CharField):
    """
    Texto con los saltos de línea como \\n. Al enviar un formulario multipart, el navegador manda
    cada salto como \\r\\n; sin esto, el largo no coincidiría con el contador de la pantalla, que los
    cuenta como uno. DRF corre to_internal_value antes de revisar max_length.
    """

    def to_internal_value(self, data):
        return super().to_internal_value(data).replace('\r\n', '\n').replace('\r', '\n')


class SyllabusContentSerializer(serializers.Serializer):
    """
    Lo que guarda el profesor (PUT, en multipart/form-data): el motivo del cambio y, si
    viene, un PDF de hasta 10 MB en `file` o el syllabus redactado en `content` (E3-14),
    en Markdown y de hasta 50.000 caracteres. No vienen los dos: guardar uno borra el
    otro (ver save_syllabus). El motivo puede ir vacío, pero tiene que venir.
    """

    change_reason = serializers.CharField(allow_blank=True)
    file = serializers.FileField(required=False)
    content = NewlineCharField(
        required=False,
        allow_blank=True,
        trim_whitespace=False,
        max_length=CONTENT_MAX_LENGTH,
        error_messages={'max_length': CONTENT_TOO_LONG},
    )

    def validate(self, data):
        if 'file' in data and 'content' in data:
            raise serializers.ValidationError({'content': [PDF_AND_CONTENT]})
        return data

    def validate_file(self, file):
        if file.size > PDF_MAX_SIZE:
            raise serializers.ValidationError(PDF_TOO_LARGE)
        # Se revisa el contenido y no el nombre ni el tipo que manda el navegador: todo
        # PDF empieza con %PDF-.
        header = file.read(5)
        file.seek(0)
        if header != b'%PDF-':
            raise serializers.ValidationError(NOT_A_PDF)
        return file
