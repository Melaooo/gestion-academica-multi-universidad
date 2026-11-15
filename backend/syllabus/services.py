from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import (
    OPEN_PROPOSAL_EXISTS,
    OPEN_STATUSES,
    OPEN_SYLLABUS_EXISTS,
    CourseSyllabus,
    ProposalStatus,
    ScheduleEntry,
    SectionStructure,
    StructureUnit,
)

SECTION_INACTIVE = 'La sección está desactivada.'
COURSE_INACTIVE = 'El curso está desactivado.'
NOT_EDITABLE = 'Solo se puede editar una propuesta en borrador o rechazada.'
NOT_SUBMITTABLE = 'Solo se puede enviar una propuesta en borrador o rechazada.'
INCOMPLETE = 'Para enviarla, la propuesta necesita al menos una unidad y una fila en el cronograma.'
CONTENT_REQUIRED = 'Para enviarla, falta adjuntar el PDF o redactar el syllabus.'
CHANGE_REASON_REQUIRED = 'Para enviar un cambio al syllabus vigente, falta indicar el motivo del cambio.'
NOT_IN_REVIEW = 'Solo se puede aprobar o rechazar una propuesta en revisión.'
REASON_REQUIRED = 'El motivo de rechazo es obligatorio.'


class ProposalConflict(Exception):
    """
    La operación no corresponde al estado de la propuesta, ni al de su sección o su curso.

    Lleva el mensaje en español; las vistas lo responden con un 409. Los permisos
    no se revisan aquí: de eso se encargan las vistas.
    """


def open_structure(section):
    """
    Abre una propuesta de estructura para la sección: un borrador nuevo.

    Si la sección tiene una versión vigente, el borrador parte con una copia de sus
    unidades y su cronograma, para proponer un cambio sobre lo aprobado.
    """
    if not section.is_active:
        raise ProposalConflict(SECTION_INACTIVE)
    if _has_open_proposal(section.structures):
        raise ProposalConflict(OPEN_PROPOSAL_EXISTS)

    current = section.structures.filter(status=ProposalStatus.APPROVED).first()
    try:
        with transaction.atomic():
            structure = SectionStructure.objects.create(section=section)
            if current is not None:
                _copy_content(current, structure)
    except IntegrityError as error:
        # Otra solicitud abrió una propuesta al mismo tiempo y la restricción de una
        # sola propuesta abierta la detuvo.
        raise ProposalConflict(OPEN_PROPOSAL_EXISTS) from error
    return structure


def check_editable(proposal):
    """
    Revisa que la propuesta se pueda editar: en borrador o rechazada, y con su sección
    o su curso activo. Si no, lanza ProposalConflict.

    Las vistas la llaman antes de validar los datos, para que una propuesta que no se
    puede editar responda 409 aunque los datos traigan errores. replace_content y
    save_syllabus la vuelven a llamar con la fila bloqueada, por si el estado cambió
    entremedio.
    """
    if proposal.status not in (ProposalStatus.DRAFT, ProposalStatus.REJECTED):
        raise ProposalConflict(NOT_EDITABLE)
    _check_active(proposal)


def replace_content(structure, units, schedule):
    """
    Guarda el contenido completo de la propuesta: reemplaza sus unidades y su cronograma.

    Acepta una propuesta incompleta, porque el contenido completo se exige al enviarla.
    Una propuesta rechazada sigue rechazada hasta que se vuelve a enviar.

    `units` es una lista de dicts con `title` y `description`; el número de cada unidad
    es su posición, desde 1. `schedule` es una lista de dicts con `date`, `activity` y
    `unit`, que es el número de una unidad de la lista o None. Los datos llegan ya
    validados por StructureContentSerializer. Devuelve la propuesta actualizada.
    """
    with transaction.atomic():
        structure = _locked(structure)
        check_editable(structure)

        structure.schedule.all().delete()
        structure.units.all().delete()
        # bulk_create: la misma cantidad de consultas sin importar cuántas filas se guarden.
        new_units = StructureUnit.objects.bulk_create(
            StructureUnit(structure=structure, order=number, title=unit['title'], description=unit['description'])
            for number, unit in enumerate(units, start=1)
        )
        ScheduleEntry.objects.bulk_create(
            ScheduleEntry(
                structure=structure,
                date=entry['date'],
                activity=entry['activity'],
                unit=new_units[entry['unit'] - 1] if entry['unit'] else None,
            )
            for entry in schedule
        )
        structure.save(update_fields=['updated_at'])
    return structure


def open_syllabus(course):
    """
    Abre una propuesta de syllabus para el curso: un borrador nuevo (E3-01).

    Si el curso tiene una versión vigente, el borrador parte con una copia de su PDF o
    de su texto redactado (E3-14), para proponer un cambio sobre lo aprobado (E3-12).
    El motivo del cambio no se copia: cada cambio indica el suyo.
    """
    if not course.is_active:
        raise ProposalConflict(COURSE_INACTIVE)
    if _has_open_proposal(course.syllabi):
        raise ProposalConflict(OPEN_SYLLABUS_EXISTS)

    current = course.syllabi.filter(status=ProposalStatus.APPROVED).first()
    copied = (
        {'pdf': current.pdf, 'pdf_name': current.pdf_name, 'pdf_size': current.pdf_size, 'content': current.content}
        if current
        else {}
    )
    try:
        with transaction.atomic():
            syllabus = CourseSyllabus.objects.create(course=course, **copied)
    except IntegrityError as error:
        # Otra solicitud abrió una propuesta al mismo tiempo y la restricción de una
        # sola propuesta abierta la detuvo.
        raise ProposalConflict(OPEN_SYLLABUS_EXISTS) from error
    return syllabus


def save_syllabus(syllabus, change_reason, pdf=None, content=None):
    """
    Guarda la propuesta de syllabus: el motivo del cambio y, si viene, un PDF nuevo que
    reemplaza al anterior (E3-03) o el texto redactado en la plataforma (E3-14).

    Un syllabus es un PDF o un texto, nunca los dos: un PDF nuevo borra el texto, y un
    texto con contenido quita el PDF. Un texto vacío solo borra el texto. Sin PDF ni
    texto, los dos quedan igual. Un texto de solo espacios cuenta como vacío.

    Acepta una propuesta sin contenido, porque se exige al enviarla. Una propuesta
    rechazada sigue rechazada hasta que se vuelve a enviar. `pdf` es un PDF subido, ya
    validado por SyllabusContentSerializer, o None; `content`, el Markdown o None, y no
    vienen los dos. Devuelve la propuesta actualizada.
    """
    with transaction.atomic():
        syllabus = _locked(syllabus)
        check_editable(syllabus)

        syllabus.change_reason = change_reason
        fields = ['change_reason', 'updated_at']
        if pdf is not None:
            data = pdf.read()
            _set_pdf(syllabus, data, pdf.name)
            syllabus.content = ''
            fields += ['pdf', 'pdf_name', 'pdf_size', 'content']
        elif content is not None:
            syllabus.content = content if content.strip() else ''
            fields.append('content')
            if syllabus.content:
                _set_pdf(syllabus, None, '')
                fields += ['pdf', 'pdf_name', 'pdf_size']
        syllabus.save(update_fields=fields)
    return syllabus


def _set_pdf(syllabus, data, name):
    """Pone el PDF de la propuesta, o lo quita con `data` en None."""
    syllabus.pdf = data
    syllabus.pdf_name = name
    syllabus.pdf_size = None if data is None else len(data)


def submit(proposal, user):
    """
    Envía la propuesta a revisión (E3-06), desde un borrador o, ya corregida, desde
    una rechazada. Conserva el último motivo de rechazo. Devuelve la propuesta actualizada.
    """
    with transaction.atomic():
        proposal = _locked(proposal)
        if proposal.status not in (ProposalStatus.DRAFT, ProposalStatus.REJECTED):
            raise ProposalConflict(NOT_SUBMITTABLE)
        _check_active(proposal)
        _check_complete(proposal)

        proposal.status = ProposalStatus.IN_REVIEW
        proposal.submitted_at = timezone.now()
        proposal.submitted_by = user
        proposal.save(update_fields=['status', 'submitted_at', 'submitted_by', 'updated_at'])
    return proposal


def approve(proposal, user):
    """
    Aprueba la propuesta (E3-08): pasa a ser la versión vigente de su sección o de su
    curso, y la vigente anterior, si había, pasa al historial. Solo así cambia lo
    vigente (E3-12). Devuelve la propuesta actualizada.
    """
    with transaction.atomic():
        proposal = _locked(proposal)
        if proposal.status != ProposalStatus.IN_REVIEW:
            raise ProposalConflict(NOT_IN_REVIEW)

        now = timezone.now()
        # Primero se reemplaza la vigente anterior: si no, la restricción de una sola
        # vigente rechazaría la nueva.
        proposal.versions().filter(status=ProposalStatus.APPROVED).update(
            status=ProposalStatus.SUPERSEDED, updated_at=now
        )
        proposal.status = ProposalStatus.APPROVED
        proposal.reviewed_at = now
        proposal.reviewed_by = user
        proposal.save(update_fields=['status', 'reviewed_at', 'reviewed_by', 'updated_at'])
    return proposal


def reject(proposal, user, reason):
    """
    Rechaza la propuesta con un motivo, que el profesor ve para corregirla. La versión
    vigente, si hay, no cambia. Devuelve la propuesta actualizada.

    Un motivo vacío es un dato inválido y no un conflicto: lanza ValidationError en
    el campo 'reason', igual que create_account en accounts.
    """
    reason = (reason or '').strip()
    if not reason:
        raise ValidationError({'reason': [REASON_REQUIRED]})

    with transaction.atomic():
        proposal = _locked(proposal)
        if proposal.status != ProposalStatus.IN_REVIEW:
            raise ProposalConflict(NOT_IN_REVIEW)

        proposal.status = ProposalStatus.REJECTED
        proposal.rejection_reason = reason
        proposal.reviewed_at = timezone.now()
        proposal.reviewed_by = user
        proposal.save(update_fields=['status', 'rejection_reason', 'reviewed_at', 'reviewed_by', 'updated_at'])
    return proposal


def _locked(proposal):
    """
    Vuelve a leer la propuesta y bloquea su fila hasta que termine la transacción: si
    dos solicitudes la cambian a la vez, la segunda espera y ve el estado ya cambiado.
    """
    return type(proposal).objects.select_for_update().get(pk=proposal.pk)


def _check_active(proposal):
    """Una estructura no cambia mientras su sección está desactivada, ni un syllabus mientras su curso lo está."""
    if isinstance(proposal, CourseSyllabus):
        if not proposal.course.is_active:
            raise ProposalConflict(COURSE_INACTIVE)
    elif not proposal.section.is_active:
        raise ProposalConflict(SECTION_INACTIVE)


def _check_complete(proposal):
    """
    Lo que necesita una propuesta para enviarla: una estructura, al menos una unidad y
    una fila en el cronograma; un syllabus, lo que revisa _check_syllabus_complete.
    """
    if isinstance(proposal, CourseSyllabus):
        _check_syllabus_complete(proposal)
    elif not (proposal.units.exists() and proposal.schedule.exists()):
        raise ProposalConflict(INCOMPLETE)


def _check_syllabus_complete(syllabus):
    """
    Para enviarlo, un syllabus necesita su PDF o su texto redactado (E3-14) y, si
    propone un cambio sobre la versión vigente, el motivo del cambio (E3-12).
    """
    if not (syllabus.pdf_size or syllabus.content.strip()):
        raise ProposalConflict(CONTENT_REQUIRED)
    has_current = syllabus.versions().filter(status=ProposalStatus.APPROVED).exists()
    if has_current and not syllabus.change_reason.strip():
        raise ProposalConflict(CHANGE_REASON_REQUIRED)


def _has_open_proposal(proposals):
    """Si entre las propuestas de una sección o de un curso hay alguna abierta."""
    return proposals.filter(status__in=OPEN_STATUSES).exists()


def _copy_content(source, target):
    """Copia las unidades y el cronograma de una versión a otra; cada fila apunta a la unidad copiada."""
    copied_units = {}
    for unit in source.units.all():
        copied_units[unit.pk] = StructureUnit.objects.create(
            structure=target,
            order=unit.order,
            title=unit.title,
            description=unit.description,
        )
    for entry in source.schedule.all():
        ScheduleEntry.objects.create(
            structure=target,
            date=entry.date,
            activity=entry.activity,
            unit=copied_units.get(entry.unit_id),
        )
