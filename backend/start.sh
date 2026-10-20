#!/bin/sh
# Arranque del servicio en Render (CMD de backend/Dockerfile). El plan Free no tiene
# Shell ni pre-deploy command, así que las migraciones se aplican aquí.
set -e

python manage.py migrate --noinput

# SuperAdmin inicial, opcional: si DJANGO_SUPERADMIN_EMAIL está definida y la cuenta
# no existe, la crea con DJANGO_SUPERADMIN_PASSWORD (ver crear_superadmin). No se
# vuelve a ejecutar en cada arranque: cambiar la contraseña cierra sus sesiones, y en
# el plan Free el servicio reinicia en cada despliegue y al despertar. Para cambiar la
# contraseña, DJANGO_SUPERADMIN_FORCE_UPDATE=1 durante un despliegue. Si falla, el
# servicio arranca igual y el motivo queda en los logs.
if [ -n "$DJANGO_SUPERADMIN_EMAIL" ]; then
  if [ "$DJANGO_SUPERADMIN_FORCE_UPDATE" != "1" ] && python -c "
import os, sys, django
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()
from accounts.models import User
sys.exit(0 if User.objects.filter(email=os.environ['DJANGO_SUPERADMIN_EMAIL'].lower()).exists() else 1)
"; then
    echo "SuperAdmin ya existe: $DJANGO_SUPERADMIN_EMAIL (no se modifica)."
  else
    python manage.py crear_superadmin "$DJANGO_SUPERADMIN_EMAIL" \
      || echo "No se pudo crear el SuperAdmin; revisa el mensaje anterior." >&2
  fi
fi

# Workers con hilos (gthread): una conexión inactiva, como las que el navegador abre
# por adelantado, no bloquea a un worker completo. WEB_CONCURRENCY define los workers.
exec gunicorn config.wsgi --bind "0.0.0.0:${PORT:-8000}" \
  --worker-class gthread --threads 4 --access-logfile -
