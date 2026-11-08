from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from academics.models import AcademicPeriod, Section
from accounts.models import Role
from accounts.permissions import HasRole
from accounts.scoping import accessible_universities

from . import indicators

NOT_AN_INTEGER = 'Debe ser un número entero.'


def _int_param(request, name):
    """
    El valor de `?name=` como entero, o None si no viene. Uno que no es un número entero
    responde 400; uno que no corresponde a nada visible simplemente no filtra nada, como el
    resto del proyecto (ver academics.views.sections).
    """
    value = request.query_params.get(name)
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise ValidationError({name: [NOT_AN_INTEGER]})


def _scoped_universities(request):
    """Universidades accesibles del Directorio, acotadas a `?university=<id>` si viene (E10-02)."""
    universities_qs = accessible_universities(request.user)
    university_id = _int_param(request, 'university')
    if university_id is not None:
        universities_qs = universities_qs.filter(pk=university_id)
    return universities_qs


def _resolve_period(request, universities_qs):
    """
    El período pedido por `?period=<id>` (E10-03), ya validado contra `universities_qs`, y si se
    pidió uno y no calzó con el alcance del Directorio (para que la vista no ignore el filtro
    silenciosamente, sino que lo trate como "sin datos"). `(period, found)`: `found` es True tanto
    si no se pidió ningún período como si el pedido calzó.
    """
    period_id = _int_param(request, 'period')
    if period_id is None:
        return None, True
    period = AcademicPeriod.objects.filter(pk=period_id, university__in=universities_qs).first()
    return period, period is not None


@api_view(['GET'])
@permission_classes([HasRole(Role.DIRECTORIO)])
def universities(request):
    """Universidades del Directorio (E10-02), para el filtro de los reportes."""
    universities_qs = accessible_universities(request.user).order_by('name')
    return Response([{'id': u.pk, 'name': u.name} for u in universities_qs])


@api_view(['GET'])
@permission_classes([HasRole(Role.DIRECTORIO)])
def periods(request):
    """
    Períodos académicos de las universidades accesibles, para el filtro de los reportes (E10-03).
    Se puede acotar a una sola con `?university=<id>`.
    """
    universities_qs = _scoped_universities(request)
    periods_qs = AcademicPeriod.objects.filter(university__in=universities_qs)
    return Response([{'id': p.pk, 'code': p.code, 'university_id': p.university_id} for p in periods_qs])


@api_view(['GET'])
@permission_classes([HasRole(Role.DIRECTORIO)])
def summary(request):
    """
    Resumen consolidado del Directorio (E10-01): estructura institucional e indicadores
    académicos de las universidades a las que tiene acceso. Se puede filtrar por `?university=<id>`
    (E10-02) y por `?period=<id>` (E10-03); un id que no es un número entero responde 400, y uno
    fuera del alcance del Directorio deja los indicadores en 0 o None, no un 404.
    """
    universities_qs = _scoped_universities(request)
    period, found = _resolve_period(request, universities_qs)
    sections = indicators.professor_sections(universities_qs, period=period) if found else Section.objects.none()
    return Response(indicators.summary(universities_qs, sections))


@api_view(['GET'])
@permission_classes([HasRole(Role.DIRECTORIO)])
def professors(request):
    """
    Indicadores académicos por profesor (E10-07): secciones a cargo, nota oficial promedio y
    porcentaje de asistencia, de las universidades a las que el Directorio tiene acceso.

    Se puede filtrar por `?university=<id>` y por `?period=<id>` (id de un período académico);
    un id que no es un número entero responde 400, y uno fuera del alcance del Directorio no
    deja ninguna sección para calcular, así que el resultado queda vacío.
    """
    universities_qs = _scoped_universities(request)
    period, found = _resolve_period(request, universities_qs)
    if not found:
        return Response([])
    sections = indicators.professor_sections(universities_qs, period=period)
    return Response(indicators.professor_report(sections))
