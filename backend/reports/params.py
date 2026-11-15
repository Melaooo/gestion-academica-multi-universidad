from rest_framework.exceptions import ValidationError

NOT_AN_INTEGER = 'Debe ser un número entero.'


def int_param(request, name):
    """
    El valor de `?name=` como entero, o None si no viene. Uno que no es un número entero
    responde 400; uno que no corresponde a nada visible simplemente no filtra nada, como el
    resto del proyecto (ver academics.views.sections). Lo comparten las vistas de todos los
    reportes (Directorio y Admin de Facultad).
    """
    value = request.query_params.get(name)
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise ValidationError({name: [NOT_AN_INTEGER]})
