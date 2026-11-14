from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction

from .models import Grade

FULL_WEIGHT = Decimal(100)

# Nota mínima para aprobar, una sola para todas las universidades (acuerdo común de indicadores, punto 26).
# Se compara con el promedio ya redondeado a un decimal: ver `is_passing`.
PASSING_GRADE = Decimal('4.0')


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


def compute_average(evaluations, official_values):
    """
    Promedio de un alumno en una sección (E6-07 y E6-12) y el porcentaje evaluado.

    `official_values` son las notas OFICIALES del alumno por id de evaluación: las pendientes y las
    rechazadas no se pasan, porque no cuentan. El promedio es ponderado y se calcula sobre lo ya
    evaluado, es decir, dividido por la suma de las ponderaciones de las evaluaciones que tienen
    nota. Con todas las notas, esa suma es 100 %. Devuelve `(promedio, evaluado)`:

    - `promedio` es un Decimal con dos decimales, o None si las ponderaciones no son válidas (no
      suman 100 %) o el alumno aún no tiene ninguna nota ponderada.
    - `evaluado` es la suma de las ponderaciones de las evaluaciones con nota, entre 0 y 100.
    """
    weighted = [
        (evaluation.weight, official_values[evaluation.pk])
        for evaluation in evaluations
        if evaluation.weight is not None and evaluation.pk in official_values
    ]
    evaluated = sum((weight for weight, _ in weighted), Decimal(0))
    # `evaluated` también es 0 si todas las notas son de evaluaciones con ponderación 0, que el
    # modelo y /admin/ aceptan aunque la API exija al menos 0,01.
    if not weights_summary(evaluations)['valid'] or not evaluated:
        return None, evaluated
    average = sum((weight * value for weight, value in weighted), Decimal(0)) / evaluated
    return average.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP), evaluated


def round_average(value):
    """
    Un promedio redondeado a un decimal, con la mitad hacia arriba (3,95 pasa a 4,0). Las notas
    tienen un decimal, pero el promedio ponderado se calcula con más (4,8 al 40 % y 3,4 al 60 % da
    3,96) y recién ahí se redondea. Es la regla de los indicadores de E10-04 (`group_summary`); no
    cambia lo que calculan el libro de notas ni el resumen del Directorio.
    """
    return value.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)


def is_passing(average):
    """
    Si un promedio aprueba: se redondea a un decimal, con la mitad hacia arriba, y recién ahí se
    compara con `PASSING_GRADE`. Por eso 3,95 aprueba (queda en 4,0) y 3,94 no (queda en 3,9).
    """
    return round_average(average) >= PASSING_GRADE
