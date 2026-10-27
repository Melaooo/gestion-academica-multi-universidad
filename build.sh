#!/usr/bin/env bash
# Build del Web Service de Render con el runtime Python nativo (ver docs/deploy-render.md).
# Start Command: cd backend && sh start.sh. Los datos de prueba (preparar_demo) se preparan
# ahí, al arrancar, y no en este build: un reinicio o el despertar del plan Free no pasan
# por aquí, y el SuperAdmin de prueba debe quedar desactivado en cada arranque.
set -o errexit

# Frontend compilado: Django lo sirve desde frontend/dist, en el mismo origen que la API.
# --include=dev porque Vite es una dependencia de desarrollo.
cd frontend
npm ci --include=dev
npm run build
cd ..

# Backend. Las migraciones van aquí porque el plan Free no tiene pre-deploy command.
pip install -r requirements.txt
cd backend
python manage.py collectstatic --no-input
python manage.py migrate --no-input

# SuperAdmin inicial, opcional: se crea con DJANGO_SUPERADMIN_PASSWORD solo si la cuenta
# no existe, porque cambiar su contraseña cerraría sus sesiones en cada despliegue. Para
# cambiarla, DJANGO_SUPERADMIN_FORCE_UPDATE=1 durante un despliegue.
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
    python manage.py crear_superadmin "$DJANGO_SUPERADMIN_EMAIL"
  fi
fi
