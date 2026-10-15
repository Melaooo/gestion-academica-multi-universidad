from rest_framework.permissions import BasePermission

from .models import Role


class IsSuperAdmin(BasePermission):
    """Permite el acceso solo a usuarios con sesión iniciada y el rol SuperAdmin."""

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.has_role(Role.SUPERADMIN))
