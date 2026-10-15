import os

from django.contrib.auth import password_validation
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from accounts.models import Role, RoleAssignment, User


class Command(BaseCommand):
    help = (
        'Crea el SuperAdmin de la plataforma con el correo indicado. Si ya existe, '
        'actualiza su contraseña y se asegura de que tenga el rol. La contraseña se '
        'lee de la variable de entorno DJANGO_SUPERADMIN_PASSWORD.'
    )

    def add_arguments(self, parser):
        parser.add_argument('email', help='Correo del SuperAdmin.')

    def handle(self, *args, **options):
        password = os.environ.get('DJANGO_SUPERADMIN_PASSWORD')
        if not password:
            raise CommandError('Falta la variable de entorno DJANGO_SUPERADMIN_PASSWORD.')

        email = options['email'].lower()
        user = User.objects.filter(email=email).first() or User(email=email)
        created = user.pk is None

        try:
            password_validation.validate_password(password, user)
            user.set_password(password)
            # username se calcula a partir del correo y su choque se revisa en User.clean().
            user.full_clean(exclude=['username'])
        except ValidationError as error:
            raise CommandError(' '.join(error.messages)) from error

        try:
            with transaction.atomic():
                user.save()
                RoleAssignment.objects.get_or_create(user=user, role=Role.SUPERADMIN)
        except ValidationError as error:
            # Por ejemplo, si el correo es de un usuario que pertenece a una universidad.
            raise CommandError(' '.join(error.messages)) from error

        action = 'creado' if created else 'actualizado'
        self.stdout.write(self.style.SUCCESS(f'SuperAdmin {action}: {user.email}'))
