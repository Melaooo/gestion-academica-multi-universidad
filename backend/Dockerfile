# Se construye desde la raíz del repositorio, donde está requirements.txt:
#   docker build -f backend/Dockerfile .
# docker compose usa la etapa `backend` (desarrollo). La última etapa es la imagen
# de Render: el backend más el frontend compilado, que Django sirve en el mismo origen.

# Frontend compilado con Vite.
FROM node:22-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

# Backend: Django y sus dependencias.
FROM python:3.14-slim AS backend

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .
RUN DJANGO_SECRET_KEY=build python manage.py collectstatic --noinput

# Aplica las migraciones y arranca Gunicorn en el puerto que entrega Render (ver start.sh).
CMD ["sh", "start.sh"]

# Producción (Render). settings.FRONTEND_DIST es frontend/dist junto a la carpeta del backend.
FROM backend AS production
COPY --from=frontend /frontend/dist /frontend/dist
