from rest_framework import serializers

from academics.serializers import user_data
from materials.serializers import SectionSerializer

from .models import BODY_MAX_LENGTH, TITLE_MAX_LENGTH, Announcement


class AnnouncementSerializer(serializers.ModelSerializer):
    """
    Un anuncio publicado, con quién lo publicó: id, correo y nombre, como las solicitudes de
    excepción. Después de un traspaso (E2-22), el profesor nuevo ve los anuncios del anterior con
    su nombre. Necesita el autor con su perfil.
    """

    author = serializers.SerializerMethodField()
    can_manage = serializers.SerializerMethodField()

    class Meta:
        model = Announcement
        fields = ['id', 'section', 'title', 'body', 'author', 'created_at', 'updated_at', 'can_manage']
        read_only_fields = fields

    def get_author(self, announcement):
        return user_data(announcement.author)

    def get_can_manage(self, announcement):
        return announcement.author_id == self.context.get('publisher_id')


class StudentAnnouncementSerializer(AnnouncementSerializer):
    section = SectionSerializer(read_only=True)
    can_manage = None

    class Meta(AnnouncementSerializer.Meta):
        fields = ['id', 'section', 'title', 'body', 'author', 'created_at']
        read_only_fields = fields


class AnnouncementWriteSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=TITLE_MAX_LENGTH)
    body = serializers.CharField(max_length=BODY_MAX_LENGTH)
