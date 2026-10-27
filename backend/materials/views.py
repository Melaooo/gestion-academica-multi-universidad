import io

from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Q
from django.http import FileResponse
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from academics.models import Section, SectionSupportStaffMember
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university

from .files import INLINE_CONTENT_TYPES
from .models import Material
from .serializers import MaterialSerializer, MaterialUploadSerializer, SectionSerializer
from .services import upload_blocker, upload_material

SECTION_NOT_FOUND = 'La sección no existe.'
MATERIAL_NOT_FOUND = 'El material no existe.'


def _get_or_404(queryset, message, **filters):
    """Como get_object_or_404, pero con un mensaje en español en vez del de Django."""
    try:
        return queryset.get(**filters)
    except ObjectDoesNotExist:
        raise NotFound(message) from None


def _material_sections(user):
    """
    Las secciones cuyo material ve y sube quien pide: las que tiene asignadas el profesor y
    aquellas donde el profesor asignó al ayudante, mientras la cuenta conserve el rol, como
    en my_support_sections. El corrector no cuenta. Cualquier otra, o una de otra universidad,
    responde lo mismo que una que no existe; el SuperAdmin no tiene secciones propias.
    """
    assisted = SectionSupportStaffMember.objects.filter(
        user=user, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
    )
    if not user.has_role(Role.TEACHING_ASSISTANT):
        assisted = assisted.none()
    return filter_by_university(
        Section.objects.filter(Q(professor=user) | Q(pk__in=assisted.values('section'))), user
    )


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.PROFESSOR, Role.TEACHING_ASSISTANT)])
def section_materials(request, pk):
    """
    El material publicado en una sección del profesor o del ayudante, del más nuevo al más
    antiguo, con la sección y si recibe material nuevo (E4-02). El profesor ve el de todas sus
    secciones, también las de períodos anteriores.

    POST, en multipart/form-data, publica un archivo en `file` (E4-01) y responde el material
    con 201. Lo desactivado responde 409 antes de revisar el archivo (services.upload_blocker).
    """
    section = _get_or_404(
        _material_sections(request.user).select_related('course__program__faculty__university', 'academic_period'),
        SECTION_NOT_FOUND,
        pk=pk,
    )

    if request.method == 'GET':
        materials = section.materials.select_related('uploaded_by__profile')
        return Response(
            {
                'section': SectionSerializer(section).data,
                'can_upload': upload_blocker(section) is None,
                'materials': MaterialSerializer(materials, many=True).data,
            }
        )

    blocker = upload_blocker(section)
    if blocker is not None:
        return Response({'detail': blocker}, status=status.HTTP_409_CONFLICT)
    serializer = MaterialUploadSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    material = upload_material(section, serializer.validated_data['file'], request.user)
    return Response(MaterialSerializer(material).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([HasRole(Role.PROFESSOR, Role.TEACHING_ASSISTANT)])
def material_file(request, pk):
    """
    El archivo de un material, para quienes ven el material de su sección. PDF e imágenes se
    abren en el navegador y el resto se descarga. El tipo es el que fijó el backend al subirlo
    y SecurityMiddleware agrega `X-Content-Type-Options: nosniff`, así que el navegador no
    lo interpreta como otro.
    """
    materials = Material.objects.filter(section__in=_material_sections(request.user))
    material = _get_or_404(materials, MATERIAL_NOT_FOUND, pk=pk)
    return FileResponse(
        io.BytesIO(bytes(material.content)),
        content_type=material.content_type,
        as_attachment=material.content_type not in INLINE_CONTENT_TYPES,
        filename=material.name,
    )
