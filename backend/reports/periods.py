from django.utils import timezone


def _days_from(period, today):
    """
    Cuántos días separan a `today` del período: 0 si hoy cae dentro de él (entre su inicio y su
    término), y si no, los días hasta la fecha del período que queda más cerca.
    """
    if period.start_date <= today <= period.end_date:
        return 0
    return min(abs((period.start_date - today).days), abs((period.end_date - today).days))


def default_period(periods, today=None):
    """
    El período que un reporte muestra por defecto (punto 17): el período activo más cercano a hoy.
    Si hoy cae dentro de uno, ese es el más cercano; si no, gana el que empieza o termina más
    cerca de hoy. Con la misma distancia, el más reciente (año y semestre mayores).

    `periods` son los períodos que el usuario puede ver, de una sola universidad: los períodos de
    universidades distintas no se comparan entre sí. Los desactivados no se consideran. Devuelve
    None si no queda ninguno, y el reporte se muestra entonces sobre todos los períodos.
    `today` existe para poder probar la regla con una fecha fija.
    """
    today = today or timezone.localdate()
    active = [period for period in periods if period.is_active]
    if not active:
        return None
    return min(active, key=lambda period: (_days_from(period, today), -period.year, -int(period.term)))
