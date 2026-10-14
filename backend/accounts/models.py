from django.contrib.auth.models import AbstractUser


class User(AbstractUser):
    """
    Usuario del sistema.

    Se define desde el inicio aunque todavía no agregue campos, porque cambiar
    AUTH_USER_MODEL después de la primera migración obliga a rehacer la base.
    """
