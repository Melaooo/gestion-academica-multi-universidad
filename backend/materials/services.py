import os

from django.db import transaction
from django.utils import timezone

from academics.models import Section
from user_management.services import SUPPORT_ROLES_DISABLED

from .files import file_type_for
from .models import NAME_MAX_LENGTH, Material, MaterialAction, MaterialEvent

# Los mismos mensajes de academics: lo desactivado no admite nuevas operaciones.
UNIVERSITY_INACTIVE = 'La universidad está desactivada.'
FACULTY_INACTIVE = 'La facultad está desactivada.'
PROGRAM_INACTIVE = 'La carrera está desactivada.'
COURSE_INACTIVE = 'El curso está desactivado.'
PERIOD_INACTIVE = 'El período académico está desactivado.'
SECTION_INACTIVE = 'La sección está desactivada.'


def upload_blocker(section):
    """
    Por qué la sección no recibe material nuevo ni cambios en el que tiene, o None si los
    recibe. Solo se publica, reemplaza o elimina en una sección activa de un período activo,
    con su universidad, facultad, carrera y curso activos; el material de las secciones
    pasadas queda como estaba. Devuelve el mensaje del primero que está desactivado, en ese
    orden, como academics al crear una sección.

    Necesita la sección con su curso, su carrera, su facultad, su universidad y su período.
    """
    program = section.course.program
    checks = [
        (program.faculty.university.is_active, UNIVERSITY_INACTIVE),
        (program.faculty.is_active, FACULTY_INACTIVE),
        (program.is_active, PROGRAM_INACTIVE),
        (section.course.is_active, COURSE_INACTIVE),
        (section.academic_period.is_active, PERIOD_INACTIVE),
        (section.is_active, SECTION_INACTIVE),
    ]
    return next((message for active, message in checks if not active), None)


def change_blocker(section, user):
    """
    Por qué `user` no puede subir, reemplazar ni eliminar material en la sección, o None si puede.
    Al ayudante, además de lo desactivado (upload_blocker), lo detiene que la universidad no use
    roles de apoyo (E1-09), igual que al ingresar notas: puede consultar, pero no cambiar nada.

    Necesita la sección con su curso, su carrera, su facultad, su universidad y su período.
    """
    if section.professor_id != user.pk and not section.course.program.faculty.university.uses_support_roles:
        return SUPPORT_ROLES_DISABLED
    return upload_blocker(section)


class MaterialGone(Exception):
    """El material ya no existe: otra solicitud lo eliminó mientras esta lo reemplazaba o eliminaba."""


def _lock_section(material):
    """
    Bloquea la sección del material hasta que termine la transacción y comprueba que el material
    siga existiendo. Subir, reemplazar y eliminar bloquean la sección, así que se hacen de a uno:
    si otra solicitud lo eliminó antes, lanza MaterialGone en vez de fallar al guardarlo.
    """
    Section.objects.select_for_update().get(pk=material.section_id)
    if not Material.objects.filter(pk=material.pk).exists():
        raise MaterialGone()


def _copy_name(base_name, number):
    # El número va antes de la extensión. Si no cabe, se acorta el nombre, no la extensión.
    stem, extension = os.path.splitext(base_name)
    suffix = f'-{number}{extension}'
    return stem[: NAME_MAX_LENGTH - len(suffix)] + suffix


def available_name(section, name, exclude=None):
    """
    El nombre con que queda un archivo nuevo en la sección y el nombre del que sale su número,
    como (name, base_name). Los nombres se comparan sin distinguir mayúsculas. `exclude` es el
    material que se reemplaza: su propio nombre no cuenta como ocupado.

    Si `name` está libre, queda igual. Si no, se le agrega el primer número libre: guia.pdf,
    guia-1.pdf, guia-2.pdf. Si el nombre ocupado es una copia que numeró el sistema, el archivo
    nuevo es otra copia del mismo original: guia-1.pdf descargado y vuelto a subir queda como
    guia-2.pdf, no como guia-1-1.pdf. Si el número venía en el nombre, como en clase-3.pdf,
    se respeta y la copia queda como clase-3-1.pdf.
    """
    materials = section.materials.all()
    if exclude is not None:
        materials = materials.exclude(pk=exclude.pk)
    taken = {existing.lower(): base for existing, base in materials.values_list('name', 'base_name')}
    base_name = taken.get(name.lower())
    if base_name is None:
        return name, name
    if base_name.lower() == name.lower():
        # No es una copia numerada: la numeración parte del nombre tal como llegó.
        base_name = name
    number = 1
    while _copy_name(base_name, number).lower() in taken:
        number += 1
    return _copy_name(base_name, number), base_name


def upload_material(section, file, user):
    """
    Publica un archivo en la sección (E4-01) y lo deja en el registro. `file` es un archivo
    subido, ya validado por MaterialUploadSerializer; si su nombre está ocupado, queda con
    un número (available_name).
    """
    content = file.read()
    content_type = file_type_for(file.name).content_type
    with transaction.atomic():
        # Bloquea la sección, para que dos subidas al mismo tiempo no elijan el mismo nombre.
        Section.objects.select_for_update().get(pk=section.pk)
        name, base_name = available_name(section, file.name)
        material = Material.objects.create(
            section=section,
            name=name,
            base_name=base_name,
            content_type=content_type,
            size=len(content),
            content=content,
            uploaded_by=user,
        )
        _record(material, MaterialAction.UPLOADED, user)
    return material


def replace_material(material, file, user):
    """
    Reemplaza el archivo de un material (E4-03): la misma fila pasa a tener el contenido, el tipo
    y el tamaño del archivo nuevo, y queda en el registro. Se conservan quién lo publicó y
    cuándo, y se guarda quién lo reemplazó y cuándo. `file` es un archivo subido, ya validado
    por MaterialUploadSerializer.

    Si el archivo nuevo se llama como el actual, sin distinguir mayúsculas, el nombre no cambia.
    Si no, se elige como al subirlo (available_name), sin contar el del propio material. Lanza
    MaterialGone si otra solicitud lo eliminó antes.
    """
    content = file.read()
    with transaction.atomic():
        _lock_section(material)
        if file.name.lower() != material.name.lower():
            material.name, material.base_name = available_name(material.section, file.name, exclude=material)
        material.content_type = file_type_for(file.name).content_type
        material.size = len(content)
        material.content = content
        material.replaced_at = timezone.now()
        material.replaced_by = user
        material.save(
            update_fields=['name', 'base_name', 'content_type', 'size', 'content', 'replaced_at', 'replaced_by']
        )
        _record(material, MaterialAction.REPLACED, user)
    return material


def delete_material(material, user):
    """
    Elimina un material (E4-04): borra la fila con su archivo. En el registro queda qué archivo
    era, sin su contenido; la fila del registro sobrevive sin material. Lanza MaterialGone si otra
    solicitud lo eliminó antes.
    """
    with transaction.atomic():
        _lock_section(material)
        _record(material, MaterialAction.DELETED, user)
        material.delete()


def _record(material, action, user):
    # El registro guarda el archivo como quedó después de la acción (o, al eliminar, el que se eliminó).
    MaterialEvent.objects.create(
        material=material,
        section_id=material.section_id,
        action=action,
        name=material.name,
        content_type=material.content_type,
        size=material.size,
        user=user,
    )
