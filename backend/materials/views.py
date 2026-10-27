import io

from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Q
from django.http import FileResponse
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.response import Response

from academics.models import Enrollment, Section, SectionSupportStaffMember
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university

from .files import INLINE_CONTENT_TYPES
from .models import Material
from .serializers import MaterialSerializer, MaterialUploadSerializer, SectionSerializer, StudentMaterialSerializer
from .services import MaterialGone, change_blocker, delete_material, replace_material, upload_material

SECTION_NOT_FOUND = 'La sección no existe.'
MATERIAL_NOT_FOUND = 'El material no existe.'

# El alumno consulta y descarga; subir, reemplazar y eliminar son del profesor y del ayudante.
CAN_READ = HasRole(Role.PROFESSOR, Role.TEACHING_ASSISTANT, Role.STUDENT)
CAN_CHANGE = HasRole(Role.PROFESSOR, Role.TEACHING_ASSISTANT)


class ReadOrChange(BasePermission):
    """
    El permiso de todas las vistas del material, revisado por método en un solo lugar: leer (GET)
    con CAN_READ y cualquier otro método con CAN_CHANGE. Así un método de escritura nuevo no
    queda abierto al alumno.
    """

    def has_permission(self, request, view):
        permission = CAN_READ if request.method in SAFE_METHODS else CAN_CHANGE
        return permission().has_permission(request, view)


def _get_or_404(queryset, message, **filters):
    """Como get_object_or_404, pero con un mensaje en español en vez del de Django."""
    try:
        return queryset.get(**filters)
    except ObjectDoesNotExist:
        raise NotFound(message) from None


def _staff_sections(user):
    """
    Las secciones cuyo material sube, reemplaza y elimina quien pide: las que tiene asignadas el
    profesor y aquellas donde el profesor asignó al ayudante. Cada una cuenta mientras la cuenta
    conserve ese rol, como en my_support_sections: una cuenta que pasó de Profesor a Alumno y
    sigue asignada a sus secciones ya no entra a ellas como profesor. El corrector no cuenta.
    Cualquier otra, o una de otra universidad, responde lo mismo que una que no existe; el
    SuperAdmin no tiene secciones propias.
    """
    taught = Section.objects.filter(professor=user)
    if not user.has_role(Role.PROFESSOR):
        taught = taught.none()
    assisted = SectionSupportStaffMember.objects.filter(
        user=user, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
    )
    if not user.has_role(Role.TEACHING_ASSISTANT):
        assisted = assisted.none()
    return filter_by_university(
        Section.objects.filter(Q(pk__in=taught.values('pk')) | Q(pk__in=assisted.values('section'))), user
    )


def _readable_sections(user):
    """
    Las secciones cuyo material ve y descarga quien pide: las de _staff_sections y aquellas donde
    el alumno tiene una inscripción activa (E4-05). Como el syllabus (E3-13), incluye las de
    períodos anteriores y las desactivadas. A diferencia del syllabus, la inscripción cuenta solo
    mientras la cuenta conserve el rol Alumno, la misma regla del profesor y del ayudante.
    """
    enrolled = Enrollment.objects.filter(student=user, is_active=True)
    if not user.has_role(Role.STUDENT):
        enrolled = enrolled.none()
    return filter_by_university(
        Section.objects.filter(Q(pk__in=_staff_sections(user).values('pk')) | Q(pk__in=enrolled.values('section'))),
        user,
    )


def _with_program(sections):
    # Para change_blocker: el curso, su carrera, su facultad, su universidad y el período.
    return sections.select_related('course__program__faculty__university', 'academic_period')


@api_view(['GET', 'POST'])
@permission_classes([ReadOrChange])
def section_materials(request, pk):
    """
    El material publicado en una sección, del más nuevo al más antiguo, con la sección (E4-02 y
    E4-05). `viewer` dice cómo entra quien pide: `staff` si es el profesor o el ayudante, que ven
    quién subió y reemplazó cada archivo y si pueden subir y cambiar material (`can_upload`), o
    `student` si es un alumno inscrito, que ve el material sin esos datos y con `can_upload` en
    false. Una cuenta con varios roles entra a cada sección según lo que es en ella. El profesor
    y el alumno ven también las secciones de períodos anteriores.

    POST, en multipart/form-data, publica un archivo en `file` (E4-01) y responde el material
    con 201. Es solo del profesor y del ayudante: el alumno recibe 403 (ReadOrChange). Lo
    desactivado, y para el ayudante una universidad sin roles de apoyo, responde 409 antes de
    revisar el archivo (services.change_blocker).
    """
    if request.method == 'POST':
        return _upload(request, pk)

    section = _get_or_404(_with_program(_readable_sections(request.user)), SECTION_NOT_FOUND, pk=pk)
    if _staff_sections(request.user).filter(pk=section.pk).exists():
        materials = section.materials.select_related('uploaded_by__profile', 'replaced_by__profile')
        return Response(
            {
                'section': SectionSerializer(section).data,
                'viewer': 'staff',
                'can_upload': change_blocker(section, request.user) is None,
                'materials': MaterialSerializer(materials, many=True).data,
            }
        )
    return Response(
        {
            'section': SectionSerializer(section).data,
            'viewer': 'student',
            'can_upload': False,
            'materials': StudentMaterialSerializer(section.materials.all(), many=True).data,
        }
    )


def _upload(request, pk):
    """Publica un archivo en la sección (POST de section_materials, E4-01)."""
    section = _get_or_404(_with_program(_staff_sections(request.user)), SECTION_NOT_FOUND, pk=pk)
    blocker = change_blocker(section, request.user)
    if blocker is not None:
        return Response({'detail': blocker}, status=status.HTTP_409_CONFLICT)
    serializer = MaterialUploadSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    material = upload_material(section, serializer.validated_data['file'], request.user)
    return Response(MaterialSerializer(material).data, status=status.HTTP_201_CREATED)


@api_view(['PUT', 'DELETE'])
@permission_classes([ReadOrChange])
def material_detail(request, pk):
    """
    Reemplaza el archivo de un material (PUT, en multipart/form-data, con `file`; E4-03) y
    responde el material, o lo elimina (DELETE; E4-04) y responde 204. Lo hacen los mismos que
    lo suben: el profesor de la sección y su ayudante. Lo mismo que al subir responde 409 antes
    de revisar el archivo. Si otra solicitud lo eliminó mientras tanto, responde 404.
    """
    materials = Material.objects.filter(section__in=_staff_sections(request.user)).select_related(
        'section__course__program__faculty__university', 'section__academic_period'
    )
    material = _get_or_404(materials, MATERIAL_NOT_FOUND, pk=pk)
    blocker = change_blocker(material.section, request.user)
    if blocker is not None:
        return Response({'detail': blocker}, status=status.HTTP_409_CONFLICT)

    try:
        if request.method == 'DELETE':
            delete_material(material, request.user)
            return Response(status=status.HTTP_204_NO_CONTENT)

        serializer = MaterialUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        material = replace_material(material, serializer.validated_data['file'], request.user)
    except MaterialGone:
        raise NotFound(MATERIAL_NOT_FOUND) from None
    return Response(MaterialSerializer(material).data)


@api_view(['GET'])
@permission_classes([ReadOrChange])
def material_file(request, pk):
    """
    El archivo de un material, para quienes ven el material de su sección: el profesor, el
    ayudante y el alumno inscrito (E4-06). Entrega el archivo vigente, también después de un
    reemplazo, y no cambia nada. PDF e imágenes se abren en el navegador y el resto se descarga. El tipo es el que fijó el backend al subirlo
    y SecurityMiddleware agrega `X-Content-Type-Options: nosniff`, así que el navegador no
    lo interpreta como otro.
    """
    materials = Material.objects.filter(section__in=_readable_sections(request.user))
    material = _get_or_404(materials, MATERIAL_NOT_FOUND, pk=pk)
    return FileResponse(
        io.BytesIO(bytes(material.content)),
        content_type=material.content_type,
        as_attachment=material.content_type not in INLINE_CONTENT_TYPES,
        filename=material.name,
    )
