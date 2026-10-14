# Se construye desde la raíz del repositorio, donde está requirements.txt:
#   docker build -f backend/Dockerfile .
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .
RUN DJANGO_SECRET_KEY=build python manage.py collectstatic --noinput

# Render entrega el puerto en PORT.
CMD ["sh", "-c", "python manage.py migrate --noinput && gunicorn config.wsgi --bind 0.0.0.0:${PORT:-8000}"]
