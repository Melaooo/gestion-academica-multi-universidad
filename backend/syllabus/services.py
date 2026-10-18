from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import (
    OPEN_PROPOSAL_EXISTS,
    OPEN_STATUSES,
    ProposalStatus,
    ScheduleEntry,
    SectionStructure,
    StructureUnit,
)

SECTION_INACTIVE = 'La sección está desactivada.'
NOT_EDITABLE = 'Solo se puede editar una propuesta en borrador o rechazada.'
NOT_SUBMITTABLE = 'Solo se puede enviar una propuesta en borrador o rechazada.'
INCOMPLETE = 'Para enviarla, la propuesta necesita al menos una unidad y una fila en el cronograma.'
NOT_IN_REVIEW = 'Solo se puede aprobar o rechazar una propuesta en revisión.'
REASON_REQUIRED = 'El motivo de rechazo es obligatorio.'


class ProposalConflict(Exception):
    """
    La operación no corresponde al estado de la propuesta o de su sección.

    Lleva el mensaje en español; las vistas lo responden con un 409. Los permisos
    no se revisan aquí: de eso se encargan las vistas.
    """


def open_structure(section):
    """
    Abre una propuesta de estructura para la sección: un borrador nuevo.

    Si la sección tiene una versión vigente, el borrador parte con una copia de sus
    unidades y su cronograma, para proponer un cambio sobre lo aprobado (E3-12).
    """
    if not section.is_active:
        raise ProposalConflict(SECTION_INACTIVE)
    if _has_open_proposal(section):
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


def check_editable(structure):
    """
    Revisa que la propuesta se pueda editar: en borrador o rechazada, y con su sección
    activa. Si no, lanza ProposalConflict.

    La vista la llama antes de validar los datos, para que una propuesta que no se
    puede editar responda 409 aunque los datos traigan errores. replace_content la
    vuelve a llamar con la fila bloqueada, por si el estado cambió entremedio.
    """
    if structure.status not in (ProposalStatus.DRAFT, ProposalStatus.REJECTED):
        raise ProposalConflict(NOT_EDITABLE)
    if not structure.section.is_active:
        raise ProposalConflict(SECTION_INACTIVE)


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


def submit(structure, user):
    """
    Envía la propuesta a revisión (E3-06), desde un borrador o, ya corregida, desde
    una rechazada. Conserva el último motivo de rechazo. Devuelve la propuesta actualizada.
    """
    with transaction.atomic():
        structure = _locked(structure)
        if structure.status not in (ProposalStatus.DRAFT, ProposalStatus.REJECTED):
            raise ProposalConflict(NOT_SUBMITTABLE)
        if not structure.section.is_active:
            raise ProposalConflict(SECTION_INACTIVE)
        if not (structure.units.exists() and structure.schedule.exists()):
            raise ProposalConflict(INCOMPLETE)

        structure.status = ProposalStatus.IN_REVIEW
        structure.submitted_at = timezone.now()
        structure.submitted_by = user
        structure.save(update_fields=['status', 'submitted_at', 'submitted_by', 'updated_at'])
    return structure


def approve(structure, user):
    """
    Aprueba la propuesta (E3-08): pasa a ser la versión vigente de su sección, y la
    vigente anterior, si había, pasa al historial (E3-12). Devuelve la propuesta actualizada.
    """
    with transaction.atomic():
        structure = _locked(structure)
        if structure.status != ProposalStatus.IN_REVIEW:
            raise ProposalConflict(NOT_IN_REVIEW)

        now = timezone.now()
        # Primero se reemplaza la vigente anterior: si no, la restricción de una sola
        # vigente rechazaría la nueva.
        SectionStructure.objects.filter(section_id=structure.section_id, status=ProposalStatus.APPROVED).update(
            status=ProposalStatus.SUPERSEDED, updated_at=now
        )
        structure.status = ProposalStatus.APPROVED
        structure.reviewed_at = now
        structure.reviewed_by = user
        structure.save(update_fields=['status', 'reviewed_at', 'reviewed_by', 'updated_at'])
    return structure


def reject(structure, user, reason):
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
        structure = _locked(structure)
        if structure.status != ProposalStatus.IN_REVIEW:
            raise ProposalConflict(NOT_IN_REVIEW)

        structure.status = ProposalStatus.REJECTED
        structure.rejection_reason = reason
        structure.reviewed_at = timezone.now()
        structure.reviewed_by = user
        structure.save(update_fields=['status', 'rejection_reason', 'reviewed_at', 'reviewed_by', 'updated_at'])
    return structure


def _locked(structure):
    """
    Vuelve a leer la propuesta y bloquea su fila hasta que termine la transacción: si
    dos solicitudes la cambian a la vez, la segunda espera y ve el estado ya cambiado.
    """
    return SectionStructure.objects.select_for_update().get(pk=structure.pk)


def _has_open_proposal(section):
    return section.structures.filter(status__in=OPEN_STATUSES).exists()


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
