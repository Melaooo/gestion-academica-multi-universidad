from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction

from .models import Grade, GradeChange

FULL_WEIGHT = Decimal(100)
REASON_REQUIRED = 'Escribe el motivo: esta nota ya era oficial.'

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


class ReasonRequired(Exception):
    """
    Falta el motivo de una o más notas oficiales que cambian de valor (E7-01). `indexes` son sus
    posiciones en las notas que se iban a guardar; no se guardó ninguna.
    """

    def __init__(self, indexes):
        super().__init__(indexes)
        self.indexes = indexes


def save_official_grades(evaluation, entries, user):
    """
    Guarda notas oficiales a nombre de `user`, todas o ninguna, y registra cada cambio de una nota
    que ya era oficial (E7-01). Es el único camino para cambiar una nota oficial: lo usan el ingreso
    de notas del profesor (E6-06) y las excepciones (E7-06 y E7-09), así todo cambio queda en el
    historial venga de donde venga.

    `entries` son tríos (inscripción, nota, motivo) ya validados. El motivo solo se usa, y es
    obligatorio, en una nota oficial que cambia de valor: si falta en alguna, lanza ReasonRequired
    con sus posiciones y no guarda nada. Ingresar una nota nueva, reemplazar una pendiente o
    rechazada, o repetir el mismo valor no deja registro.
    """
    with transaction.atomic():
        # Las oficiales, bloqueadas: dos guardados a la vez no registran el mismo cambio dos veces.
        official = {
            grade.enrollment_id: grade
            for grade in evaluation.grades.select_for_update().filter(
                enrollment__in=[enrollment for enrollment, _, _ in entries], status=Grade.Status.OFFICIAL
            )
        }
        changes = []
        missing = []
        for index, (enrollment, value, reason) in enumerate(entries):
            grade = official.get(enrollment.pk)
            if grade is None or grade.value == value:
                continue
            if not reason:
                missing.append(index)
            changes.append(GradeChange(grade=grade, previous_value=grade.value, new_value=value, changed_by=user, reason=reason))
        if missing:
            raise ReasonRequired(missing)
        save_grades(evaluation, [(enrollment, value) for enrollment, value, _ in entries], user, Grade.Status.OFFICIAL)
        GradeChange.objects.bulk_create(changes)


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
