from django.core.exceptions import ObjectDoesNotExist
from django.db.models import ProtectedError, RestrictedError
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from accounts.models import Role, RoleAssignment
from accounts.permissions import HasRole
from accounts.scoping import filter_by_university
from institutions.models import University

from .models import ACTIVE_NAME_TAKEN, PROGRAM_ACTIVE_NAME_TAKEN, Faculty, Program
from .permissions import CanManagePrograms, IsFacultyAdmin, IsProgramAdmin
from .serializers import (
    FacultyAdminSerializer,
    FacultySerializer,
    ProgramAdminAccountSerializer,
    ProgramAdminSerializer,
    ProgramAdminUpdateSerializer,
    ProgramSerializer,
)

FACULTY_NOT_FOUND = 'La facultad no existe.'
PROGRAM_NOT_FOUND = 'La carrera no existe.'
UNIVERSITY_NOT_FOUND = 'La universidad no existe.'
# Una universidad desactivada no admite nuevas operaciones (E1-06), tampoco sobre sus facultades.
UNIVERSITY_INACTIVE = 'La universidad está desactivada.'
# Una facultad desactivada no admite nuevas operaciones (E1-15), tampoco sobre sus carreras.
FACULTY_INACTIVE = 'La facultad está desactivada.'
# Una carrera desactivada no admite nuevas operaciones (E1-19).
PROGRAM_INACTIVE = 'La carrera está desactivada.'


def _get_or_404(queryset, message, **filters):
    """Como get_object_or_404, pero con un mensaje en español en vez del de Django."""
    try:
        return queryset.get(**filters)
    except ObjectDoesNotExist:
        raise NotFound(message) from None


def _target_university(request):
    # El SuperAdmin no tiene universidad propia: indica en cuál crear la facultad.
    # Al Admin de Universidad se le ignora este campo si lo envía: siempre es la suya.
    if not request.user.has_role(Role.SUPERADMIN):
        return request.user.university
    university_id = request.data.get('university')
    if not university_id:
        raise ValidationError({'university': ['Este campo es obligatorio para el SuperAdmin.']})
    try:
        university_id = int(university_id)
    except (TypeError, ValueError):
        raise ValidationError({'university': ['Debe ser un número entero.']})
    return _get_or_404(University.objects.all(), UNIVERSITY_NOT_FOUND, pk=university_id)


@api_view(['GET', 'POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def faculties(request):
    """Lista las facultades (E1-13) o crea una nueva (E1-12). El SuperAdmin ve y opera sobre todas."""
    if request.method == 'GET':
        visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
        return Response(FacultySerializer(visible, many=True).data)

    university = _target_university(request)
    if not university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = FacultySerializer(data=request.data, context={'university': university})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def faculty_detail(request, pk):
    """Muestra una facultad (E1-13), edita su nombre (E1-14) o la elimina si está desactivada (E1-15)."""
    visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
    faculty = _get_or_404(visible, FACULTY_NOT_FOUND, pk=pk)

    if request.method == 'GET':
        return Response(FacultySerializer(faculty).data)
    if request.method == 'PATCH':
        return _edit_faculty(request, faculty)

    if faculty.is_active:
        return Response(
            {'detail': 'Primero hay que desactivar la facultad.'},
            status=status.HTTP_409_CONFLICT,
        )
    try:
        faculty.delete()
    except (ProtectedError, RestrictedError):
        return Response(
            {'detail': 'La facultad tiene datos asociados; no se puede eliminar.'},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(status=status.HTTP_204_NO_CONTENT)


def _edit_faculty(request, faculty):
    if not faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Igual que con las universidades: una facultad desactivada no se edita.
    if not faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = FacultySerializer(
        faculty, data=request.data, partial=True, context={'university': faculty.university}
    )
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def deactivate_faculty(request, pk):
    """Desactiva una facultad: deja de estar disponible para nuevas operaciones (E1-15)."""
    visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
    faculty = _get_or_404(visible, FACULTY_NOT_FOUND, pk=pk)
    faculty.is_active = False
    faculty.save(update_fields=['is_active'])
    return Response(FacultySerializer(faculty).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def activate_faculty(request, pk):
    """Reactiva una facultad, si no hay otra activa con el mismo nombre en su universidad."""
    visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
    faculty = _get_or_404(visible, FACULTY_NOT_FOUND, pk=pk)
    if not faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    name_taken = (
        Faculty.objects.filter(university=faculty.university, is_active=True, name__iexact=faculty.name)
        .exclude(pk=faculty.pk)
        .exists()
    )
    if name_taken:
        return Response({'detail': ACTIVE_NAME_TAKEN}, status=status.HTTP_409_CONFLICT)
    faculty.is_active = True
    faculty.save(update_fields=['is_active'])
    return Response(FacultySerializer(faculty).data)


@api_view(['POST'])
@permission_classes([HasRole(Role.UNIVERSITY_ADMIN)])
def faculty_admins(request, pk):
    """
    Registra un Admin de Facultad para una facultad de la universidad del Admin (E1-20).
    El SuperAdmin puede hacerlo para una facultad de cualquier universidad.

    Una facultad fuera del alcance de quien pide responde lo mismo que una que no
    existe, y una facultad desactivada no admite nuevas cuentas.
    """
    visible = filter_by_university(Faculty.objects.select_related('university'), request.user)
    faculty = _get_or_404(visible, FACULTY_NOT_FOUND, pk=pk)
    if not faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = FacultyAdminSerializer(data=request.data, context={'faculty': faculty})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsFacultyAdmin])
def my_faculty(request):
    """
    Muestra la facultad del Admin de Facultad (E1-20): la única a la que tiene acceso.

    Las demás facultades de su universidad, y su administración, son del Admin de Universidad.
    """
    assignment = request.user.role_assignments.select_related('faculty__university').get(role=Role.FACULTY_ADMIN)
    return Response(FacultySerializer(assignment.faculty).data)


def _visible_programs(request):
    """
    Las carreras que puede ver y administrar quien pide: el SuperAdmin todas, el
    Admin de Universidad las de las facultades de su universidad, el Admin de
    Facultad solo las de la suya (E1-17).
    """
    user = request.user
    qs = filter_by_university(Program.objects.select_related('faculty__university'), user)
    if user.has_role(Role.SUPERADMIN) or user.has_role(Role.UNIVERSITY_ADMIN):
        return qs
    assignment = user.role_assignments.filter(role=Role.FACULTY_ADMIN).select_related('faculty').first()
    if assignment is None:
        return qs.none()
    return qs.filter(faculty=assignment.faculty)


def _target_faculty(request):
    user = request.user
    # El Admin de Facultad siempre crea en la suya; se le ignora este campo si lo envía.
    if not (user.has_role(Role.SUPERADMIN) or user.has_role(Role.UNIVERSITY_ADMIN)):
        assignment = user.role_assignments.filter(role=Role.FACULTY_ADMIN).select_related('faculty').first()
        return assignment.faculty

    # El Admin de Universidad y el SuperAdmin indican en cuál facultad crear la carrera.
    faculty_id = request.data.get('faculty')
    if not faculty_id:
        raise ValidationError({'faculty': ['Este campo es obligatorio.']})
    try:
        faculty_id = int(faculty_id)
    except (TypeError, ValueError):
        raise ValidationError({'faculty': ['Debe ser un número entero.']})
    visible = filter_by_university(Faculty.objects.select_related('university'), user)
    return _get_or_404(visible, FACULTY_NOT_FOUND, pk=faculty_id)


@api_view(['GET', 'POST'])
@permission_classes([CanManagePrograms])
def programs(request):
    """
    Lista las carreras visibles (E1-17) o crea una nueva (E1-16).

    Se puede filtrar por `?faculty=<id>`, por ejemplo para ver solo las de una
    facultad puntual; el filtro se aplica sobre lo que ya es visible, así que no
    amplía el alcance de quien consulta.
    """
    if request.method == 'GET':
        programs_qs = _visible_programs(request)
        faculty_id = request.query_params.get('faculty')
        if faculty_id:
            try:
                programs_qs = programs_qs.filter(faculty_id=int(faculty_id))
            except (TypeError, ValueError):
                return Response({'faculty': ['Debe ser un número entero.']}, status=status.HTTP_400_BAD_REQUEST)
        return Response(ProgramSerializer(programs_qs, many=True).data)

    faculty = _target_faculty(request)
    if not faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = ProgramSerializer(data=request.data, context={'faculty': faculty})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([CanManagePrograms])
def program_detail(request, pk):
    """Muestra una carrera (E1-17), edita su nombre (E1-18) o la elimina si está desactivada (E1-19)."""
    program = _get_or_404(_visible_programs(request), PROGRAM_NOT_FOUND, pk=pk)

    if request.method == 'GET':
        return Response(ProgramSerializer(program).data)
    if request.method == 'PATCH':
        return _edit_program(request, program)

    if program.is_active:
        return Response(
            {'detail': 'Primero hay que desactivar la carrera.'},
            status=status.HTTP_409_CONFLICT,
        )
    try:
        program.delete()
    except (ProtectedError, RestrictedError):
        return Response(
            {'detail': 'La carrera tiene datos asociados; no se puede eliminar.'},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(status=status.HTTP_204_NO_CONTENT)


def _edit_program(request, program):
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    # Igual que con las facultades: una carrera desactivada no se edita.
    if not program.is_active:
        return Response({'detail': PROGRAM_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = ProgramSerializer(
        program, data=request.data, partial=True, context={'faculty': program.faculty}
    )
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([CanManagePrograms])
def deactivate_program(request, pk):
    """Desactiva una carrera: deja de estar disponible para nuevas operaciones (E1-19)."""
    program = _get_or_404(_visible_programs(request), PROGRAM_NOT_FOUND, pk=pk)
    program.is_active = False
    program.save(update_fields=['is_active'])
    return Response(ProgramSerializer(program).data)


@api_view(['POST'])
@permission_classes([CanManagePrograms])
def activate_program(request, pk):
    """Reactiva una carrera, si no hay otra activa con el mismo nombre en su facultad."""
    program = _get_or_404(_visible_programs(request), PROGRAM_NOT_FOUND, pk=pk)
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    name_taken = (
        Program.objects.filter(faculty=program.faculty, is_active=True, name__iexact=program.name)
        .exclude(pk=program.pk)
        .exists()
    )
    if name_taken:
        return Response({'detail': PROGRAM_ACTIVE_NAME_TAKEN}, status=status.HTTP_409_CONFLICT)
    program.is_active = True
    program.save(update_fields=['is_active'])
    return Response(ProgramSerializer(program).data)


@api_view(['POST'])
@permission_classes([CanManagePrograms])
def program_admins(request, pk):
    """
    Registra un Admin de Carrera para una carrera visible para quien pide (E1-21): el
    Admin de Facultad, las de su facultad; el Admin de Universidad, las de su universidad;
    el SuperAdmin, cualquiera.

    Una carrera fuera del alcance de quien pide responde lo mismo que una que no
    existe, y una carrera (o su facultad) desactivada no admite nuevas cuentas.
    """
    program = _get_or_404(_visible_programs(request), PROGRAM_NOT_FOUND, pk=pk)
    if not program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.faculty.is_active:
        return Response({'detail': FACULTY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    if not program.is_active:
        return Response({'detail': PROGRAM_INACTIVE}, status=status.HTTP_409_CONFLICT)

    serializer = ProgramAdminSerializer(data=request.data, context={'program': program})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsProgramAdmin])
def my_program(request):
    """
    Muestra la carrera del Admin de Carrera (E1-21): la única a la que tiene acceso.

    Sus funciones académicas se agregan sobre esta carrera en las tarjetas que las piden.
    """
    assignment = request.user.role_assignments.select_related('program__faculty__university').get(
        role=Role.PROGRAM_ADMIN
    )
    return Response(ProgramSerializer(assignment.program).data)


def _visible_program_admins(request):
    """
    Las asignaciones de Admin de Carrera que puede ver quien pide: las de las carreras
    visibles para él (E1-22). Incluye las cuentas desactivadas, con su estado.
    """
    return (
        RoleAssignment.objects.filter(role=Role.PROGRAM_ADMIN, program__in=_visible_programs(request))
        .select_related('user', 'program__faculty')
        .order_by('program__name', 'user__email')
    )


@api_view(['GET'])
@permission_classes([CanManagePrograms])
def program_admin_list(request):
    """
    Lista los Admins de Carrera de las carreras visibles para quien pide, con su
    estado y su carrera (E1-22): el Admin de Facultad, los de su facultad; el
    Admin de Universidad, los de su universidad; el SuperAdmin, todos.

    Se puede filtrar con `?program=<id>` y `?faculty=<id>`; el filtro se aplica
    sobre lo que ya es visible, así que no amplía el alcance de quien consulta.
    """
    admins = _visible_program_admins(request)
    for param, field in (('program', 'program_id'), ('faculty', 'program__faculty_id')):
        value = request.query_params.get(param)
        if value:
            try:
                admins = admins.filter(**{field: int(value)})
            except (TypeError, ValueError):
                return Response({param: ['Debe ser un número entero.']}, status=status.HTTP_400_BAD_REQUEST)
    return Response(ProgramAdminAccountSerializer(admins, many=True).data)


# Campos que la edición de un Admin de Carrera no acepta (E1-23), con el motivo.
PROGRAM_ADMIN_NOT_EDITABLE = {
    'password': 'La contraseña no se cambia desde aquí.',
    'university': 'No se puede cambiar la universidad de una cuenta.',
}
PROGRAM_ADMIN_NOT_FOUND = 'El administrador no existe.'


@api_view(['GET', 'PATCH'])
@permission_classes([CanManagePrograms])
def program_admin_detail(request, pk):
    """
    Muestra un Admin de Carrera visible para quien pide (E1-22) o edita su correo y su
    carrera (E1-23). La nueva carrera tiene que ser una que quien edita también ve, así
    que el Admin de Facultad no puede pasar a nadie a una carrera de otra facultad, y el
    cambio no entrega permisos sobre ninguna otra carrera: el administrador sigue
    teniendo una sola.

    Un administrador fuera del alcance de quien pide responde lo mismo que uno que no existe.
    """
    assignment = _get_or_404(_visible_program_admins(request), PROGRAM_ADMIN_NOT_FOUND, user_id=pk)
    if request.method == 'GET':
        return Response(ProgramAdminAccountSerializer(assignment).data)

    rejected = {
        field: [message] for field, message in PROGRAM_ADMIN_NOT_EDITABLE.items() if field in request.data
    }
    if rejected:
        return Response(rejected, status=status.HTTP_400_BAD_REQUEST)
    if not assignment.program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    serializer = ProgramAdminUpdateSerializer(
        assignment,
        data=request.data,
        partial=True,
        context={'programs': _visible_programs(request).select_related('faculty'), 'assignment': assignment},
    )
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(ProgramAdminAccountSerializer(assignment).data)


@api_view(['POST'])
@permission_classes([CanManagePrograms])
def deactivate_program_admin(request, pk):
    """
    Desactiva la cuenta de un Admin de Carrera visible para quien pide (E1-24): no puede
    volver a entrar, ni sigue con la sesión que tuviera abierta. No borra nada: su
    asignación y la carrera se conservan, y la cuenta aparece desactivada en la lista.
    Repetirlo no cambia nada.

    Es la cuenta la que se desactiva, así que también pierde cualquier otro rol que tenga.
    """
    return _set_program_admin_active(request, pk, False)


@api_view(['POST'])
@permission_classes([CanManagePrograms])
def activate_program_admin(request, pk):
    """Reactiva la cuenta de un Admin de Carrera desactivado."""
    return _set_program_admin_active(request, pk, True)


def _set_program_admin_active(request, pk, is_active):
    assignment = _get_or_404(_visible_program_admins(request), PROGRAM_ADMIN_NOT_FOUND, user_id=pk)
    # Una universidad desactivada no admite reactivar cuentas, pero sí quitar acceso.
    if is_active and not assignment.program.faculty.university.is_active:
        return Response({'detail': UNIVERSITY_INACTIVE}, status=status.HTTP_409_CONFLICT)
    user = assignment.user
    user.is_active = is_active
    user.save(update_fields=['is_active'])
    return Response(ProgramAdminAccountSerializer(assignment).data)
