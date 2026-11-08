from institutions.models import University

from .models import Role


def filter_by_university(queryset, user):
    """
    Deja en el queryset solo los objetos de la universidad del usuario.

    El SuperAdmin ve todo; cualquier otro usuario sin universidad no ve nada.
    Cada modelo indica en `university_field` el camino hasta su universidad,
    por ejemplo 'university' o 'faculty__university'.
    """
    if not user.is_authenticated:
        return queryset.none()
    if user.has_role(Role.SUPERADMIN):
        return queryset
    if user.university_id is None:
        return queryset.none()
    return queryset.filter(**{queryset.model.university_field: user.university_id})


def accessible_universities(user):
    """
    Las universidades que el usuario puede consultar en los reportes (E10).

    El SuperAdmin ve todas; el Directorio, solo las que tiene asignadas
    (`User.directorio_universities`). Cualquier otro usuario no ve ninguna, porque
    ningún otro rol consulta este reporte.
    """
    if not user.is_authenticated:
        return University.objects.none()
    if user.has_role(Role.SUPERADMIN):
        return University.objects.all()
    if user.has_role(Role.DIRECTORIO):
        return user.directorio_universities.all()
    return University.objects.none()
