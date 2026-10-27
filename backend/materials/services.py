import os

from django.db import transaction

from academics.models import Section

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
    Por qué la sección no recibe material nuevo, o None si lo recibe. Solo se publica en una
    sección activa de un período activo, con su universidad, facultad, carrera y curso activos;
    el material de las secciones pasadas queda como estaba. Devuelve el mensaje del primero
    que está desactivado, en ese orden, como academics al crear una sección.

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


def _copy_name(base_name, number):
    # El número va antes de la extensión. Si no cabe, se acorta el nombre, no la extensión.
    stem, extension = os.path.splitext(base_name)
    suffix = f'-{number}{extension}'
    return stem[: NAME_MAX_LENGTH - len(suffix)] + suffix


def available_name(section, name):
    """
    El nombre con que queda un archivo nuevo en la sección y el nombre del que sale su número,
    como (name, base_name). Los nombres se comparan sin distinguir mayúsculas.

    Si `name` está libre, queda igual. Si no, se le agrega el primer número libre: guia.pdf,
    guia-1.pdf, guia-2.pdf. Si el nombre ocupado es una copia que numeró el sistema, el archivo
    nuevo es otra copia del mismo original: guia-1.pdf descargado y vuelto a subir queda como
    guia-2.pdf, no como guia-1-1.pdf. Si el número venía en el nombre, como en clase-3.pdf,
    se respeta y la copia queda como clase-3-1.pdf.
    """
    taken = {existing.lower(): base for existing, base in section.materials.values_list('name', 'base_name')}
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
        MaterialEvent.objects.create(
            material=material,
            section=section,
            action=MaterialAction.UPLOADED,
            name=name,
            content_type=content_type,
            size=len(content),
            user=user,
        )
    return material
