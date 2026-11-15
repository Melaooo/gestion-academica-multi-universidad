from rest_framework.permissions import BasePermission

from .models import Role


class IsSuperAdmin(BasePermission):
    """Permite el acceso solo a usuarios con sesión iniciada y el rol SuperAdmin."""

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.has_role(Role.SUPERADMIN))


def HasRole(*roles):
    """
    Permiso para usuarios con alguno de los roles indicados. El SuperAdmin
    siempre pasa, porque puede ver y hacer todo.

    Uso: @permission_classes([HasRole(Role.PROGRAM_ADMIN)])
    """
    allowed_roles = {Role.SUPERADMIN, *roles}

    class HasAnyRole(BasePermission):
        def has_permission(self, request, view):
            user = request.user
            return bool(
                user
                and user.is_authenticated
                and user.role_assignments.filter(role__in=allowed_roles).exists()
            )

    return HasAnyRole


class IsNotSuperAdmin(BasePermission):
    """Permite el acceso a usuarios con sesión iniciada que no tienen el rol SuperAdmin."""

    message = 'Esta operación no está disponible para el SuperAdmin.'

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and not user.has_role(Role.SUPERADMIN))
