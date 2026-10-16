from rest_framework.permissions import BasePermission

from accounts.models import Role


class IsFacultyAdmin(BasePermission):
    """
    Permite el acceso solo a usuarios con sesión iniciada, el rol Admin de Facultad,
    y cuya facultad esté activa.

    A diferencia de HasRole, no deja pasar al SuperAdmin: "mi facultad" (E1-20) es una
    vista sin selector, igual que MyUniversityPage excluye al SuperAdmin del lado del
    frontend. No hay "mi facultad" para quien no administra ninguna.

    La facultad desactivada se revisa aquí, no en la autenticación de accounts: así
    una cuenta con otro rol además de Admin de Facultad (por ejemplo Profesor) no
    pierde ese otro acceso, y no se agrega una consulta a cada solicitud del sistema.
    """

    message = 'No administras ninguna facultad.'

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        assignment = user.role_assignments.filter(role=Role.FACULTY_ADMIN).select_related('faculty').first()
        if assignment is None:
            return False
        if not assignment.faculty.is_active:
            self.message = 'Tu facultad está desactivada.'
            return False
        return True
