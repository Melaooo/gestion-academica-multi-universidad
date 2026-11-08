from django.conf import settings
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.core.exceptions import ValidationError
from django.db import models


class Role(models.TextChoices):
    """Roles del producto (Informe 4, tabla 4.3)."""

    SUPERADMIN = 'superadmin', 'SuperAdmin'
    UNIVERSITY_ADMIN = 'university_admin', 'Admin de Universidad'
    FACULTY_ADMIN = 'faculty_admin', 'Admin de Facultad'
    PROGRAM_ADMIN = 'program_admin', 'Admin de Carrera'
    PROFESSOR = 'professor', 'Profesor'
    STUDENT = 'student', 'Alumno'
    TEACHING_ASSISTANT = 'teaching_assistant', 'Ayudante'
    GRADER = 'grader', 'Corrector'
    DIRECTORIO = 'directorio', 'Directorio'


class UserManager(BaseUserManager):
    """Crea usuarios a partir de su correo, que es con lo que inician sesión."""

    use_in_migrations = True

    def _create_user(self, email, password, **extra_fields):
        if not email:
            raise ValueError('El correo es obligatorio.')
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', False)
        extra_fields.setdefault('is_superuser', False)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email, password=None, **extra_fields):
        # Superusuario de Django, para entrar a /admin/. No es el SuperAdmin de
        # la plataforma: ese es un rol y se crea con `crear_superadmin`.
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        if extra_fields['is_staff'] is not True:
            raise ValueError('Un superusuario debe tener is_staff=True.')
        if extra_fields['is_superuser'] is not True:
            raise ValueError('Un superusuario debe tener is_superuser=True.')
        return self._create_user(email, password, **extra_fields)

    def get_by_natural_key(self, email):
        # Los correos se guardan en minúsculas, así que el inicio de sesión no
        # distingue mayúsculas.
        return self.get(email=email.lower())


class User(AbstractUser):
    """
    Usuario del sistema. Inicia sesión con su correo.

    El correo se guarda en minúsculas y `username` se calcula a partir de él,
    con la parte antes del arroba, así que nunca se edita a mano. Cada cuenta
    pertenece a una sola universidad, y su correo debe ser del dominio de esa
    universidad; el SuperAdmin no pertenece a ninguna, y el Directorio tampoco
    (ve varias, no una). `username` no se repite dentro de una misma universidad.
    """

    email = models.EmailField('correo', unique=True)
    username = models.CharField('nombre de usuario', max_length=150, editable=False)
    university = models.ForeignKey(
        'institutions.University',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='users',
        verbose_name='universidad',
    )
    # Solo para el Directorio (E10): universidades a las que tiene acceso. Vacío para
    # cualquier otro rol, que usa `university` en vez de esto.
    directorio_universities = models.ManyToManyField(
        'institutions.University',
        blank=True,
        related_name='directorio_members',
        verbose_name='universidades',
    )

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = []

    objects = UserManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'university'

    class Meta(AbstractUser.Meta):
        constraints = [
            models.UniqueConstraint(
                fields=['university', 'username'],
                name='accounts_user_username_unico_por_universidad',
            ),
            models.UniqueConstraint(
                fields=['username'],
                condition=models.Q(university__isnull=True),
                name='accounts_user_username_unico_sin_universidad',
            ),
        ]

    def clean(self):
        super().clean()
        self._sync_username()
        # username no está en los formularios, así que su choque se informa en el correo.
        same_username = User.objects.exclude(pk=self.pk).filter(
            username=self.username, university_id=self.university_id
        )
        if same_username.exists():
            raise ValidationError(
                {'email': 'Ya existe un usuario con la misma parte del correo antes del arroba.'}
            )
        if self.university_id is not None:
            domain = self.university.domain
            if self.email.rpartition('@')[2] != domain:
                raise ValidationError({'email': f'El correo debe ser del dominio {domain}.'})

    def save(self, **kwargs):
        self._sync_username()
        update_fields = kwargs.get('update_fields')
        if update_fields is not None and 'email' in update_fields:
            kwargs['update_fields'] = {*update_fields, 'username'}
        super().save(**kwargs)

    def _sync_username(self):
        self.email = self.email.lower()
        self.username = self.email.rpartition('@')[0]

    def has_role(self, role):
        """Indica si el usuario tiene asignado el rol, un valor de `Role`."""
        return self.role_assignments.filter(role=role).exists()


class RoleAssignmentManager(models.Manager):
    def get_by_natural_key(self, email, role):
        return self.get(user__email=email, role=role)


UNIVERSITY_ROLES = {
    Role.UNIVERSITY_ADMIN,
    Role.FACULTY_ADMIN,
    Role.PROGRAM_ADMIN,
    Role.PROFESSOR,
    Role.STUDENT,
    Role.TEACHING_ASSISTANT,
    Role.GRADER,
}


class RoleAssignment(models.Model):
    """
    Rol asignado a un usuario. Un usuario puede tener varios roles.

    El SuperAdmin no tiene universidad y los roles de universidad exigen una; la
    universidad del rol es la del usuario. El Admin de Facultad (E1-20) tiene
    además la facultad que administra, y el Admin de Carrera (E1-21) la carrera;
    una y otra deben ser de su universidad, y ningún otro rol lleva facultad ni
    carrera.
    Las reglas están en clean(), y save() siempre las revisa.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='role_assignments',
        verbose_name='usuario',
    )
    role = models.CharField('rol', max_length=32, choices=Role.choices)
    # Solo para el Admin de Facultad: la facultad que administra.
    faculty = models.ForeignKey(
        'organization.Faculty',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='role_assignments',
        verbose_name='facultad',
    )
    # Solo para el Admin de Carrera: la carrera que administra.
    program = models.ForeignKey(
        'organization.Program',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='role_assignments',
        verbose_name='carrera',
    )

    objects = RoleAssignmentManager()

    class Meta:
        verbose_name = 'rol asignado'
        verbose_name_plural = 'roles asignados'
        constraints = [
            models.UniqueConstraint(fields=['user', 'role'], name='accounts_roleassignment_unico_por_usuario'),
            # Solo el Admin de Facultad lleva facultad, y siempre la lleva.
            models.CheckConstraint(
                condition=(
                    models.Q(role=Role.FACULTY_ADMIN, faculty__isnull=False)
                    | (~models.Q(role=Role.FACULTY_ADMIN) & models.Q(faculty__isnull=True))
                ),
                name='accounts_roleassignment_facultad_solo_admin_de_facultad',
            ),
            # Solo el Admin de Carrera lleva carrera, y siempre la lleva.
            models.CheckConstraint(
                condition=(
                    models.Q(role=Role.PROGRAM_ADMIN, program__isnull=False)
                    | (~models.Q(role=Role.PROGRAM_ADMIN) & models.Q(program__isnull=True))
                ),
                name='accounts_roleassignment_carrera_solo_admin_de_carrera',
            ),
        ]

    def __str__(self):
        return f'{self.user} · {self.get_role_display()}'

    def clean(self):
        super().clean()
        # En el admin, el usuario puede no estar guardado todavía; igual trae su universidad.
        user = getattr(self, 'user', None)
        if user is None:
            return
        has_university = user.university_id is not None
        if self.role == Role.SUPERADMIN and has_university:
            raise ValidationError({'role': 'El SuperAdmin no pertenece a ninguna universidad.'})
        if self.role == Role.DIRECTORIO and has_university:
            raise ValidationError({'role': 'El Directorio no pertenece a ninguna universidad.'})
        if self.role in UNIVERSITY_ROLES and not has_university:
            raise ValidationError({'role': 'Este rol exige que el usuario pertenezca a una universidad.'})
        if self.role == Role.FACULTY_ADMIN:
            if self.faculty_id is None:
                raise ValidationError({'faculty': 'El Admin de Facultad necesita una facultad.'})
            if self.faculty.university_id != user.university_id:
                raise ValidationError({'faculty': 'La facultad debe ser de la universidad del usuario.'})
        elif self.faculty_id is not None:
            raise ValidationError({'faculty': 'Solo el Admin de Facultad tiene una facultad.'})
        if self.role == Role.PROGRAM_ADMIN:
            if self.program_id is None:
                raise ValidationError({'program': 'El Admin de Carrera necesita una carrera.'})
            if self.program.faculty.university_id != user.university_id:
                raise ValidationError({'program': 'La carrera debe ser de la universidad del usuario.'})
        elif self.program_id is not None:
            raise ValidationError({'program': 'Solo el Admin de Carrera tiene una carrera.'})

    def save(self, **kwargs):
        self.full_clean()
        super().save(**kwargs)

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (self.user.email, self.role)

    natural_key.dependencies = ['accounts.user']


class DemoReset(models.Model):
    """
    Último valor de DJANGO_RESET_DEMO con el que `preparar_demo` vació la base.

    Tiene a lo más una fila. Así un mismo valor limpia la base una sola vez, aunque
    el servicio arranque muchas veces con él: en Render, en cada despliegue y cada
    vez que despierta.
    """

    value = models.CharField('valor aplicado', max_length=100)
    applied_at = models.DateTimeField('aplicado el', auto_now=True)

    class Meta:
        verbose_name = 'limpieza de la demo'
        verbose_name_plural = 'limpiezas de la demo'

    def __str__(self):
        return self.value
