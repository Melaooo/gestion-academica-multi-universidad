import os

from django.contrib.auth.hashers import UNUSABLE_PASSWORD_PREFIX, make_password
from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Q

from accounts.models import DemoReset, User
from institutions.models import University

# SuperAdmin de accounts/fixtures/demo.json. Su contraseña está en el repositorio y este
# comando corre en el servicio público (start.sh), así que aquí queda desactivado y sin
# contraseña utilizable. El SuperAdmin del servicio es el de DJANGO_SUPERADMIN_EMAIL.
DEMO_SUPERADMIN_EMAIL = 'superadmin@example.com'


def empty_database():
    """Con DJANGO_EMPTY_DATABASE=1 el servicio parte vacío: nunca se cargan los datos de prueba."""
    return os.environ.get('DJANGO_EMPTY_DATABASE', '').strip() == '1'


class Command(BaseCommand):
    help = (
        'Prepara los datos de prueba al arrancar. Si la variable de entorno '
        'DJANGO_RESET_DEMO tiene un valor distinto al último aplicado, vacía la base, '
        'carga los datos de prueba (loaddata demo) y guarda el valor. Si no, los carga '
        'solo si la base no tiene ninguna universidad. Con DJANGO_EMPTY_DATABASE=1 nunca '
        'los carga: un valor nuevo de DJANGO_RESET_DEMO solo vacía la base. En todos los '
        f'casos desactiva el SuperAdmin de prueba ({DEMO_SUPERADMIN_EMAIL}), cuya contraseña es pública.'
    )

    def handle(self, *args, **options):
        try:
            self.prepare()
        finally:
            # También si la carga falla o no se carga nada: la cuenta pudo quedar de antes.
            self.disable_demo_superadmin()

    def prepare(self):
        value = os.environ.get('DJANGO_RESET_DEMO', '').strip()
        applied = DemoReset.objects.values_list('value', flat=True).first()
        empty = empty_database()

        if value and value != applied:
            # Todo en una transacción: si la carga falla, la base queda como estaba y el
            # valor no se guarda, así que el próximo arranque lo vuelve a intentar.
            with transaction.atomic():
                call_command('flush', interactive=False, verbosity=0)
                if not empty:
                    self.load()
                DemoReset.objects.update_or_create(pk=1, defaults={'value': value})
            if empty:
                self.stdout.write(self.style.SUCCESS(
                    f'Base vaciada sin datos de prueba (DJANGO_RESET_DEMO={value}, DJANGO_EMPTY_DATABASE=1).'
                ))
            else:
                self.stdout.write(self.style.SUCCESS(f'Base vaciada y datos de prueba cargados (DJANGO_RESET_DEMO={value}).'))
        elif empty:
            self.stdout.write('DJANGO_EMPTY_DATABASE=1: no se cargan los datos de prueba.')
        elif not University.objects.exists():
            self.load()
            self.stdout.write(self.style.SUCCESS('Datos de prueba cargados en la base vacía.'))
        else:
            self.stdout.write('La base ya tiene datos: no se cargan los datos de prueba.')

    def load(self):
        # En la misma transacción que la carga, para que el SuperAdmin de prueba no quede
        # habilitado ni un instante, tampoco para el servicio anterior que sigue atendiendo.
        with transaction.atomic():
            call_command('loaddata', 'demo', verbosity=0)
            self.disable_demo_superadmin()

    def disable_demo_superadmin(self):
        disabled = (
            User.objects
                .filter(email=DEMO_SUPERADMIN_EMAIL)
                .filter(Q(is_active=True) | ~Q(password__startswith=UNUSABLE_PASSWORD_PREFIX))
                .update(is_active=False, password=make_password(None))
        )
        if disabled:
            # Solo si se confirma: si la carga falla, la desactivación se deshace con ella.
            transaction.on_commit(lambda: self.stdout.write(f'SuperAdmin de prueba desactivado: {DEMO_SUPERADMIN_EMAIL}.'))
