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


class CanManagePrograms(BasePermission):
    """
    Permite administrar carreras (E1-16 a E1-19) al SuperAdmin y al Admin de
    Universidad siempre, y al Admin de Facultad solo si su facultad está activa.

    Con la facultad desactivada, el Admin de Facultad pierde las carreras por
    completo (igual que pierde my_faculty), no solo las operaciones de escritura:
    de lo contrario seguiría pudiendo listarlas, verlas, desactivarlas y
    eliminarlas por la API aunque la pantalla ya no se lo permita.
    """

    message = 'No tienes acceso a las carreras.'

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if user.has_role(Role.SUPERADMIN) or user.has_role(Role.UNIVERSITY_ADMIN):
            return True
        assignment = user.role_assignments.filter(role=Role.FACULTY_ADMIN).select_related('faculty').first()
        if assignment is None:
            return False
        if not assignment.faculty.is_active:
            self.message = 'Tu facultad está desactivada.'
            return False
        return True


class IsProgramAdmin(BasePermission):
    """
    Permite el acceso solo a usuarios con sesión iniciada, el rol Admin de Carrera,
    y cuya carrera y facultad estén activas (E1-21).

    Igual que IsFacultyAdmin, no deja pasar al SuperAdmin: "mi carrera" es una vista
    sin selector. Una carrera o facultad desactivada se revisa aquí, no en la
    autenticación, para que una cuenta con otro rol además de Admin de Carrera no
    pierda ese otro acceso.
    """

    message = 'No administras ninguna carrera.'

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        assignment = user.role_assignments.filter(role=Role.PROGRAM_ADMIN).select_related('program__faculty').first()
        if assignment is None:
            return False
        if not assignment.program.faculty.is_active:
            self.message = 'Tu facultad está desactivada.'
            return False
        if not assignment.program.is_active:
            self.message = 'Tu carrera está desactivada.'
            return False
        return True
