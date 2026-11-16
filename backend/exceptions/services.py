from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from grades.models import Grade
from grades.services import save_official_grades

from .models import PENDING_REQUEST_EXISTS, SAME_VALUE, ExceptionRequest, ExceptionStatus

GRADE_NOT_OFFICIAL = 'Solo se puede pedir una excepción para una nota oficial.'
NOT_PENDING = 'Esta solicitud ya fue resuelta.'
REASON_REQUIRED = 'El motivo de rechazo es obligatorio.'


class ExceptionConflict(Exception):
    """
    La operación no corresponde al estado de la nota o de la solicitud.

    Lleva el mensaje en español; las vistas lo responden con un 409. Los permisos no se revisan
    aquí: de eso se encargan las vistas.
    """


def request_exception(grade, proposed_value, justification, user):
    """
    Pide una excepción para cambiar una nota oficial (E7-06). La solicitud queda pendiente para el
    Admin de Facultad, a nombre de `user` y con la nota que había al pedirla; la nota oficial no
    cambia. Devuelve la solicitud.

    Lanza ExceptionConflict si la nota no es oficial o si ya tiene una solicitud pendiente. Una nota
    propuesta igual a la actual es un dato inválido y no un conflicto: lanza ValidationError en el
    campo 'proposed_value'. El estado va antes que el dato, y los dos se revisan con la nota bloqueada.
    """
    with transaction.atomic():
        # Con la nota bloqueada, dos solicitudes para la misma nota se revisan una después de la otra.
        grade = Grade.objects.select_for_update().get(pk=grade.pk)
        if grade.status != Grade.Status.OFFICIAL:
            raise ExceptionConflict(GRADE_NOT_OFFICIAL)
        if grade.exception_requests.filter(status=ExceptionStatus.PENDING).exists():
            raise ExceptionConflict(PENDING_REQUEST_EXISTS)
        if proposed_value == grade.value:
            raise ValidationError({'proposed_value': [SAME_VALUE]})
        return ExceptionRequest.objects.create(
            grade=grade,
            previous_value=grade.value,
            proposed_value=proposed_value,
            justification=justification,
            requested_by=user,
        )


def _lock_pending(exception_request):
    """
    Bloquea la solicitud hasta que termine la transacción y lanza ExceptionConflict si ya no está
    pendiente. Así dos resoluciones a la vez se revisan una después de la otra, y ninguna se cruza con
    la reapertura del acta (apply_pending_requests).
    """
    current = ExceptionRequest.objects.select_for_update().get(pk=exception_request.pk)
    if current.status != ExceptionStatus.PENDING:
        raise ExceptionConflict(NOT_PENDING)


def approve_request(exception_request, user):
    """
    Aprueba una solicitud pendiente (E7-09) a nombre de `user`: la nota oficial toma el valor
    propuesto y la solicitud queda aprobada, con quién la resolvió y cuándo. La nota queda a nombre
    de quien pidió la excepción, como si la hubiera ingresado (E6-06); quien la autorizó queda en la
    solicitud. El cambio queda en el historial de la nota (E7-01), con la justificación de la
    solicitud como motivo, igual que al aplicarse sola. Devuelve la solicitud, ya aprobada.

    Lanza ExceptionConflict si la solicitud ya no está pendiente; se revisa con la solicitud
    bloqueada. La nota y la solicitud cambian juntas, o no cambia ninguna.
    """
    with transaction.atomic():
        _lock_pending(exception_request)
        grade = exception_request.grade
        save_official_grades(
            grade.evaluation,
            [(grade.enrollment, exception_request.proposed_value, exception_request.justification)],
            exception_request.requested_by,
        )
        exception_request.status = ExceptionStatus.APPROVED
        exception_request.reviewed_by = user
        exception_request.reviewed_at = timezone.now()
        exception_request.save(update_fields=['status', 'reviewed_by', 'reviewed_at'])
    return exception_request


def reject_request(exception_request, user, reason):
    """
    Rechaza una solicitud pendiente (E7-10) a nombre de `user`, con un motivo que el profesor ve en
    su sección. La nota oficial no cambia. Devuelve la solicitud, ya rechazada.

    Lanza ExceptionConflict si la solicitud ya no está pendiente. Un motivo vacío es un dato inválido
    y no un conflicto: lanza ValidationError en el campo 'reason'. El estado va antes que el dato, y
    se revisa con la solicitud bloqueada.
    """
    reason = (reason or '').strip()
    with transaction.atomic():
        _lock_pending(exception_request)
        if not reason:
            raise ValidationError({'reason': [REASON_REQUIRED]})
        exception_request.status = ExceptionStatus.REJECTED
        exception_request.rejection_reason = reason
        exception_request.reviewed_by = user
        exception_request.reviewed_at = timezone.now()
        exception_request.save(update_fields=['status', 'rejection_reason', 'reviewed_by', 'reviewed_at'])
    return exception_request


def apply_pending_requests(period):
    """
    Aplica las solicitudes pendientes de las secciones del período cuando su acta se reabre (E7-06):
    con el acta abierta el profesor ya cambia la nota sin pedir permiso, así que la solicitud pierde
    sentido. La nota toma el valor propuesto, oficial y a nombre de quien pidió la excepción, como si
    la hubiera ingresado (E6-06), y la solicitud queda Aplicada, con la fecha y sin nadie que la haya
    resuelto. Las ya resueltas no se tocan. El cambio queda en el historial de la nota (E7-01), con la
    justificación de la solicitud como motivo y a nombre de quien la pidió.

    Corre dentro de la transacción de quien guarda el período (signals.apply_requests_on_reopen): si
    algo falla, el período tampoco cambia.
    """
    with transaction.atomic():
        pending = (
            ExceptionRequest.objects.select_for_update(of=('self',))
            .filter(status=ExceptionStatus.PENDING, grade__evaluation__section__academic_period=period)
            .select_related('grade__evaluation', 'grade__enrollment', 'requested_by')
        )
        now = timezone.now()
        for exception_request in pending:
            grade = exception_request.grade
            save_official_grades(
                grade.evaluation,
                [(grade.enrollment, exception_request.proposed_value, exception_request.justification)],
                exception_request.requested_by,
            )
            exception_request.status = ExceptionStatus.APPLIED
            exception_request.reviewed_at = now
            exception_request.save(update_fields=['status', 'reviewed_at'])
