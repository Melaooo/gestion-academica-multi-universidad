from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.response import Response

from academics.models import Enrollment, Section
from academics.services import closed_grades_q
from academics.views import SECTION_NOT_FOUND
from accounts.models import Role
from accounts.permissions import HasRole, IsNotSuperAdmin
from accounts.scoping import filter_by_university
from materials.serializers import SectionSerializer
from materials.services import upload_blocker
from organization.views import _get_or_404

from .models import Announcement
from .serializers import AnnouncementSerializer, AnnouncementWriteSerializer, StudentAnnouncementSerializer

ANNOUNCEMENT_NOT_FOUND = 'El anuncio no existe.'


class ReadOrPublish(BasePermission):
    def has_permission(self, request, view):
        roles = (Role.PROFESSOR, Role.STUDENT) if request.method in SAFE_METHODS else (Role.PROFESSOR,)
        return HasRole(*roles)().has_permission(request, view)


def _sections(user):
    return filter_by_university(Section.objects.all(), user).select_related(
        'course__program__faculty__university', 'academic_period',
    )


def _enrolled_section_ids(user):
    return Enrollment.objects.filter(student=user, is_active=True).values('section_id')


@api_view(['GET'])
@permission_classes([HasRole(Role.STUDENT), IsNotSuperAdmin])
def my_announcements(request):
    """
    Lista los anuncios vigentes de las inscripciones activas del alumno cuya acta sigue abierta.

    Una sección sale de esta lista el mismo día en que entra al historial (E9-01), con la misma
    regla (`closed_grades_q`). Sus anuncios se siguen consultando en la pantalla de la sección.
    """
    user = request.user
    # El período y el curso deben pertenecer a la misma universidad que el alumno.
    announcements = filter_by_university(Announcement.objects.active(), user).filter(
        section_id__in=_enrolled_section_ids(user),
        section__course__program__faculty__university_id=user.university_id,
    ).exclude(
        closed_grades_q('section__'),
    ).select_related('section__course', 'section__academic_period', 'author__profile')
    return Response(StudentAnnouncementSerializer(announcements, many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([ReadOrPublish, IsNotSuperAdmin])
def section_announcements(request, pk):
    """Lista los anuncios de una sección o publica uno para toda la sección."""
    user = request.user
    sections = _sections(user)
    if request.method == 'POST':
        return _publish(request, sections.filter(professor=user), pk)

    # Una persona con varios roles entra según su relación con esta sección.
    is_professor = user.has_role(Role.PROFESSOR)
    assigned = Q(professor=user) if is_professor else Q(pk__in=[])
    enrolled = Q(pk__in=_enrolled_section_ids(user)) if user.has_role(Role.STUDENT) else Q(pk__in=[])
    section = _get_or_404(sections.filter(assigned | enrolled), SECTION_NOT_FOUND, pk=pk)

    staff = is_professor and section.professor_id == user.pk
    blocker = upload_blocker(section) if staff else None
    can_publish = staff and blocker is None
    return Response({
        'section': SectionSerializer(section).data,
        'viewer': 'staff' if staff else 'student',
        'can_publish': can_publish,
        'publish_blocker': blocker,
        'announcements': AnnouncementSerializer(
            section.announcements.active().select_related('author__profile'),
            many=True,
            context={'publisher_id': user.pk if can_publish else None},
        ).data,
    })


@transaction.atomic
def _publish(request, sections, pk):
    # La asignación del profesor y la existencia de la sección se comprueban con el bloqueo tomado.
    section = _get_or_404(sections.select_for_update(of=('self',)), SECTION_NOT_FOUND, pk=pk)
    blocker = upload_blocker(section)
    if blocker is not None:
        return Response({'detail': blocker}, status=status.HTTP_409_CONFLICT)

    serializer = AnnouncementWriteSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    announcement = Announcement.objects.create(
        section=section, author=request.user, **serializer.validated_data,
    )
    return Response(
        AnnouncementSerializer(announcement, context={'publisher_id': request.user.pk}).data,
        status=status.HTTP_201_CREATED,
    )


@api_view(['PATCH', 'DELETE'])
@permission_classes([HasRole(Role.PROFESSOR), IsNotSuperAdmin])
@transaction.atomic
def announcement_detail(request, pk):
    """Edita o retira un anuncio vigente del propio profesor asignado (E8-03 y E8-04)."""
    user = request.user
    announcements = Announcement.objects.active().filter(author=user)
    sections = _sections(user).filter(
        professor=user, pk__in=announcements.filter(pk=pk).values('section_id'),
    )
    # El mismo bloqueo que al publicar. Con él tomado se vuelve a leer el anuncio: si otra
    # solicitud ya lo retiró, ni PATCH ni DELETE pueden modificarlo.
    section = _get_or_404(sections.select_for_update(of=('self',)), ANNOUNCEMENT_NOT_FOUND)
    announcement = _get_or_404(
        announcements.select_related('author__profile'), ANNOUNCEMENT_NOT_FOUND, pk=pk, section=section,
    )
    blocker = upload_blocker(section)
    if blocker is not None:
        return Response({'detail': blocker}, status=status.HTTP_409_CONFLICT)

    if request.method == 'DELETE':
        announcement.deleted_at = timezone.now()
        announcement.deleted_by = user
        announcement.save(update_fields=['deleted_at', 'deleted_by'])
        return Response(status=status.HTTP_204_NO_CONTENT)

    serializer = AnnouncementWriteSerializer(data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    changes = serializer.validated_data
    if not changes:
        raise ValidationError({'detail': 'Envía un título o un mensaje para editar el anuncio.'})

    for field, value in changes.items():
        setattr(announcement, field, value)
    announcement.updated_at = timezone.now()
    announcement.save(update_fields=[*changes, 'updated_at'])
    return Response(AnnouncementSerializer(announcement, context={'publisher_id': user.pk}).data)
