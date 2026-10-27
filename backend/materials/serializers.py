from django.urls import reverse
from rest_framework import serializers

from academics.models import Section
from academics.serializers import user_data

from .files import MAX_SIZE, TOO_LARGE, TYPE_NOT_ALLOWED, file_type_for, mismatch_message
from .models import Material


class SectionSerializer(serializers.ModelSerializer):
    """La sección del material, con su curso y su período, para el encabezado de la pantalla."""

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
        return {'id': period.pk, 'code': period.code}


class MaterialSerializer(serializers.ModelSerializer):
    """
    Un material publicado, con su información de publicación (E4-01 y E4-02) y, si se
    reemplazó, quién y cuándo (E4-03). El archivo mismo se abre o se descarga aparte, desde su url.
    """

    uploaded_by = serializers.SerializerMethodField()
    replaced_by = serializers.SerializerMethodField()
    url = serializers.SerializerMethodField()

    class Meta:
        model = Material
        fields = [
            'id', 'name', 'content_type', 'size', 'uploaded_by', 'created_at', 'replaced_by', 'replaced_at', 'url'
        ]

    def get_uploaded_by(self, material):
        return user_data(material.uploaded_by)

    def get_replaced_by(self, material):
        # null si nunca se reemplazó (E4-03).
        return material.replaced_by and user_data(material.replaced_by)

    def get_url(self, material):
        return reverse('material-file', args=[material.pk])


class StudentMaterialSerializer(MaterialSerializer):
    """
    Un material como lo ve el alumno inscrito (E4-05): el archivo vigente y cuándo se publicó y se
    reemplazó, sin quién lo hizo, como el syllabus vigente del alumno (E3-13).
    """

    uploaded_by = None
    replaced_by = None

    class Meta(MaterialSerializer.Meta):
        fields = ['id', 'name', 'content_type', 'size', 'created_at', 'replaced_at', 'url']


class MaterialUploadSerializer(serializers.Serializer):
    """
    Lo que sube el profesor o el ayudante (POST al publicar y PUT al reemplazar, en
    multipart/form-data): un archivo en `file`, de hasta 10 MB y de un tipo aceptado
    (files.FILE_TYPES), cuyo contenido corresponda a su extensión. Se sube uno por solicitud.
    """

    file = serializers.FileField()

    def validate_file(self, file):
        if file.size > MAX_SIZE:
            raise serializers.ValidationError(TOO_LARGE)
        file_type = file_type_for(file.name)
        if file_type is None:
            raise serializers.ValidationError(TYPE_NOT_ALLOWED)
        # Se lee entero porque el CSV se revisa completo; pesa a lo más 10 MB.
        content = file.read()
        file.seek(0)
        if not file_type.matches(content):
            raise serializers.ValidationError(mismatch_message(file.name))
        return file
