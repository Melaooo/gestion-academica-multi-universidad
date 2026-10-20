# Sistema de Gestión Académica Multi-Universidad

Proyecto del equipo **Berliné (Grupo 4)** para ICC 4204 – Introducción a la Ingeniería de Software, Universidad de los Andes.

Plataforma web que centraliza la gestión académica de dos universidades: cursos, syllabus, materiales, notas, asistencia, anuncios y reportes, con acceso según rol y datos separados por institución.

## Stack

- Frontend: React 19 + Vite 8
- Backend: Django 6.1 + Django REST Framework (Python 3.14)
- Base de datos: PostgreSQL 18
- Despliegue: Docker + Render

## Estructura

```
backend/
  config/            Configuración de Django y URLs de la API
  accounts/          Autenticación y sesiones
  institutions/      Universidades
  organization/      Facultades y carreras
  user_management/   Administradores y usuarios
  academics/         Períodos, cursos y secciones
  syllabus/          Syllabus y planificación

frontend/src/
  api/               Cliente para llamar a la API
  features/
    platform/        Área SuperAdmin: universidades y sus administradores
    organization/    Facultades y carreras
    users/           Administradores y usuarios
    academics/       Períodos, cursos, secciones e inscripciones
    assignments/     Asignaciones de profesores, ayudantes y correctores
    syllabus/        Syllabus, propuestas y aprobación
```

Cada app del backend expone sus endpoints bajo `/api/<app>/` desde su propio `urls.py`, y cada feature del frontend declara sus pantallas en su `routes.jsx`. Así se agregan funcionalidades sin editar archivos compartidos.

## Cómo levantar el proyecto

Requisitos: Docker y Node.js 22.12 o superior.

**Backend y base de datos**

```
docker compose up --build
```

La API queda en http://localhost:8000 (`/api/health/` responde `{"status": "ok"}`) y aplica las migraciones al iniciar. Si ya tienes PostgreSQL usando el puerto 5432, usa otro: `POSTGRES_PORT=55432 docker compose up --build`.

Para cargar los datos de prueba (el SuperAdmin `superadmin@example.com` con contraseña `superadmin`, y la Universidad de Prueba con su Admin de Universidad `admin@prueba.cl`, su Admin de Facultad `decano@prueba.cl` y su Admin de Carrera `jefe@prueba.cl`, de la carrera Ingeniería Civil, los tres con contraseña `admin-prueba`, además de dos períodos académicos activos; no se cargan en producción):

```
docker compose exec backend python manage.py loaddata demo
```

Para crear el SuperAdmin de la plataforma, con la contraseña en la variable `DJANGO_SUPERADMIN_PASSWORD`:

```
python manage.py crear_superadmin <correo>
```

Para entrar al admin de Django (`/admin/`) se crea un superusuario, que pide correo y contraseña:

```
docker compose exec backend python manage.py createsuperuser
```

**Frontend**

```
cd frontend
npm install
npm run dev
```

La aplicación queda en http://localhost:5173. Vite redirige `/api` al backend, así que ambos comparten origen y la sesión funciona sin configurar CORS.

**Pruebas**

```
docker compose exec backend python manage.py test   # backend
cd frontend && npm test                              # frontend
```

## Despliegue

El entorno de prueba en Render, con su arquitectura, servicios y variables, está en [docs/deploy-render.md](docs/deploy-render.md).

## Cómo contribuir

Lee [CONTRIBUTING.md](CONTRIBUTING.md) antes de crear tu primera rama.

## Equipo

Nader Abuawad · Rodolfo Bertens · Francisco Castillo · Antonia Grandón · Maximiliano Huerta · Domingo Huidobro · Tomás Melin · Enzo Palavicino
