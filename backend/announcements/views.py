from django.db import transaction
from django.db.models import Q
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.response import Response

from academics.models import Enrollment, Section
from academics.views import SECTION_NOT_FOUND
from accounts.models import Role
from accounts.permissions import HasRole, IsNotSuperAdmin
from accounts.scoping import filter_by_university
from materials.serializers import SectionSerializer
from materials.services import upload_blocker
from organization.views import _get_or_404

from .models import Announcement
from .serializers import AnnouncementPublishSerializer, AnnouncementSerializer


class ReadOrPublish(BasePermission):
    def has_permission(self, request, view):
        roles = (Role.PROFESSOR, Role.STUDENT) if request.method in SAFE_METHODS else (Role.PROFESSOR,)
        return HasRole(*roles)().has_permission(request, view)


def _sections(user):
    return filter_by_university(Section.objects.all(), user).select_related(
        'course__program__faculty__university', 'academic_period',
    )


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
    enrolled = Q(pk__in=[])
    if user.has_role(Role.STUDENT):
        enrollments = Enrollment.objects.filter(student=user, is_active=True)
        enrolled = Q(pk__in=enrollments.values('section_id'))
    section = _get_or_404(sections.filter(assigned | enrolled), SECTION_NOT_FOUND, pk=pk)

    staff = is_professor and section.professor_id == user.pk
    blocker = upload_blocker(section) if staff else None
    return Response({
        'section': SectionSerializer(section).data,
        'viewer': 'staff' if staff else 'student',
        'can_publish': staff and blocker is None,
        'publish_blocker': blocker,
        'announcements': AnnouncementSerializer(
            section.announcements.select_related('author__profile'), many=True,
        ).data,
    })


@transaction.atomic
def _publish(request, sections, pk):
    # La asignación del profesor y la existencia de la sección se comprueban con el bloqueo tomado.
    section = _get_or_404(sections.select_for_update(of=('self',)), SECTION_NOT_FOUND, pk=pk)
    blocker = upload_blocker(section)
    if blocker is not None:
        return Response({'detail': blocker}, status=status.HTTP_409_CONFLICT)

    serializer = AnnouncementPublishSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    announcement = Announcement.objects.create(
        section=section, author=request.user, **serializer.validated_data,
    )
    return Response(AnnouncementSerializer(announcement).data, status=status.HTTP_201_CREATED)
