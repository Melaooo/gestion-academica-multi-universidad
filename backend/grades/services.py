from decimal import Decimal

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
