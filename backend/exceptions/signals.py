from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from academics.models import AcademicPeriod

from .services import apply_pending_requests


@receiver(pre_save, sender=AcademicPeriod)
def remember_records_state(sender, instance, raw, **kwargs):
    """
    Antes de guardar un período ya existente, anota si sus actas estaban cerradas, para comparar
    después (apply_requests_on_reopen). Se lee de la base, con la fecha de cierre que tenía.
    """
    if raw or instance.pk is None:
        return
    deadline = sender.objects.filter(pk=instance.pk).values_list('grades_deadline', flat=True).first()
    instance._records_were_closed = deadline is not None and AcademicPeriod(grades_deadline=deadline).grades_closed


@receiver(post_save, sender=AcademicPeriod)
def apply_requests_on_reopen(sender, instance, created, raw, **kwargs):
    """
    Si al guardar el período sus actas pasaron de cerradas a abiertas, porque se atrasó la fecha de
    cierre de notas (E2-03), aplica sus solicitudes de excepción pendientes (E7-06). Atrasar la fecha
    sin que el acta se reabra no hace nada, y cargar datos con loaddata (raw) tampoco.
    """
    if raw or created:
        return
    if getattr(instance, '_records_were_closed', False) and not instance.grades_closed:
        apply_pending_requests(instance)
