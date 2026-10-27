#!/bin/sh
# Arranque del servicio en Render: Start Command del runtime Python nativo
# (cd backend && sh start.sh) y CMD de backend/Dockerfile. El plan Free no tiene
# Shell ni pre-deploy command, así que las migraciones se aplican aquí.
set -e

python manage.py migrate --noinput

# Datos de prueba de la demo (ver preparar_demo): los carga si la base no tiene
# ninguna universidad, y la vacía y los vuelve a cargar una vez por cada valor nuevo
# de DJANGO_RESET_DEMO. Siempre desactiva el SuperAdmin de prueba, antes de que Gunicorn
# acepte solicitudes. Va antes del SuperAdmin, porque vaciar la base lo borra.
# Si falla, el servicio arranca igual y el motivo queda en los logs.
python manage.py preparar_demo \
  || echo "No se pudieron preparar los datos de prueba; revisa el mensaje anterior." >&2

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
