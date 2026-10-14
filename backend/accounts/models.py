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
    con la parte antes del arroba, así que nunca se edita a mano.
    """

    email = models.EmailField('correo', unique=True)
    username = models.CharField('nombre de usuario', max_length=150, unique=True, editable=False)

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = []

    objects = UserManager()

    def clean(self):
        super().clean()
        self._sync_username()
        # username no está en los formularios, así que su choque se informa en el correo.
        if User.objects.exclude(pk=self.pk).filter(username=self.username).exists():
            raise ValidationError(
                {'email': 'Ya existe un usuario con la misma parte del correo antes del arroba.'}
            )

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


class RoleAssignment(models.Model):
    """
    Rol asignado a un usuario. Un usuario puede tener varios roles.

    Por ahora solo se asigna SuperAdmin: los demás roles necesitan saber de qué
    universidad, facultad o carrera son, y esos modelos se agregan por etapas.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='role_assignments',
        verbose_name='usuario',
    )
    role = models.CharField('rol', max_length=32, choices=Role.choices)

    objects = RoleAssignmentManager()

    class Meta:
        verbose_name = 'rol asignado'
        verbose_name_plural = 'roles asignados'
        constraints = [
            models.UniqueConstraint(fields=['user', 'role'], name='accounts_roleassignment_unico_por_usuario'),
            models.CheckConstraint(
                condition=models.Q(role=Role.SUPERADMIN),
                name='accounts_roleassignment_solo_superadmin',
                violation_error_message=(
                    'Por ahora solo se puede asignar el rol SuperAdmin: '
                    'los demás roles necesitan una universidad.'
                ),
            ),
        ]

    def __str__(self):
        return f'{self.user} · {self.get_role_display()}'

    # Permite que los fixtures, como demo.json, se carguen más de una vez.
    def natural_key(self):
        return (self.user.email, self.role)

    natural_key.dependencies = ['accounts.user']
