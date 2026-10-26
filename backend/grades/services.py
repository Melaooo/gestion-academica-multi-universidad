from decimal import Decimal

from django.db import transaction

from .models import Grade

FULL_WEIGHT = Decimal(100)


def weights_summary(evaluations):
    """
    Resumen de las ponderaciones de una sección (E6-05): lo que suman y si son válidas.

    Las ponderaciones son válidas cuando las evaluaciones ponderadas suman exactamente 100 %.
    Mientras no lo sean, no se calcula ningún promedio. Una evaluación sin ponderación no
    cuenta: no entra al promedio.
    """
    total = sum((e.weight for e in evaluations if e.weight is not None), Decimal(0))
    return {'total': str(total), 'valid': total == FULL_WEIGHT}


def save_grades(evaluation, entries, user, status):
    """
    Guarda las notas de una evaluación, todas o ninguna (E6-06 y E6-08).

    `entries` son pares (inscripción, nota) ya validados. Una nota que ya existía se reemplaza, también
    la que estaba pendiente o rechazada; la vista decide si hay notas que no se pueden reemplazar. El
    profesor guarda con estado oficial y el ayudante o corrector con estado pendiente. Cualquier
    revisión anterior se descarta, porque la nota es otra.
    """
    with transaction.atomic():
        for enrollment, value in entries:
            Grade.objects.update_or_create(
                evaluation=evaluation,
                enrollment=enrollment,
                defaults={'value': value, 'status': status, 'entered_by': user, 'reviewed_by': None},
            )
