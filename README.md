# Sistema de Gestión Académica Multi-Universidad
> **Copia de portafolio.** Proyecto del equipo Berliné para ICC 4204 – Introducción a la Ingeniería de Software (Universidad de los Andes, 2026), publicado con el acuerdo del equipo. Repositorio original: `Reth01/berline-grupo04`.
>
> **Mi aporte (Tomás Melin, [@Melaooo](https://github.com/Melaooo)):** módulo de syllabus en el frontend (carga y revisión del PDF, estructura de la sección y aprobación del cronograma, a partir de los diseños en Figma) y módulo de notas (modificación de notas oficiales con motivo e historial, revisión de secciones y cierre manual y automático de actas por universidad y período), con su documentación y pruebas, integrados mediante pull requests revisados.


Proyecto del equipo **Berliné (Grupo 4)** para ICC 4204 – Introducción a la Ingeniería de Software, Universidad de los Andes.

Plataforma web que centraliza la gestión académica de dos universidades: cursos, syllabus, materiales, notas, asistencia, anuncios y reportes, con acceso según rol y datos separados por institución.

La primera iteración (Entrega 5) implementó las Épicas 1 a 3: acceso y plataforma multi-universidad, creación y mantenimiento de cursos, y syllabus con su aprobación. La segunda (17 de noviembre de 2026) agrega las Épicas 4 a 10: material, asistencia, notas, auditoría y cierre de actas, anuncios, historial académico y reportes. La documentación del proyecto, con las historias, los roles, la arquitectura y el proceso, está en [docs/](docs/README.md).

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
  academics/         Períodos, cursos, secciones e historial académico
  syllabus/          Syllabus y planificación
  grades/            Evaluaciones, ponderaciones, notas, actas y auditoría
  materials/         Material de la sección
  attendance/        Asistencia
  announcements/     Anuncios por sección
  reports/           Reportes y métricas
  exceptions/        Excepciones para cambiar una nota con el acta cerrada

frontend/
  DESIGN.md          Sistema de diseño
  src/
    api/             Cliente para llamar a la API
    components/      Marco común (navegación por rol) y componentes base
    features/
      platform/      Inicio de sesión, panel, cambio de contraseña, mi universidad y área SuperAdmin
      organization/  Facultades y carreras
      users/         Usuarios de la universidad
      academics/     Períodos, cursos, secciones, inscripciones, ayudantes, correctores e historial académico
      assignments/   Reservada; las asignaciones quedaron en academics/
      syllabus/      Syllabus, cronograma y aprobación
      grades/        Evaluaciones, ponderaciones, notas, actas y auditoría
      materials/     Material de la sección
      attendance/    Asistencia
      announcements/ Anuncios por sección
      reports/       Reportes y métricas, área Directorio
      exceptions/    Excepciones para cambiar una nota con el acta cerrada

docs/                Documentación del proyecto
```

Cada app del backend expone sus endpoints bajo `/api/<app>/` desde su propio `urls.py`, y cada feature del frontend declara sus pantallas en su `routes.jsx`. Así se agregan funcionalidades sin editar archivos compartidos.

## Cómo levantar el proyecto

Requisitos: Docker y Node.js 22.12 o superior.

**Backend y base de datos**

```
docker compose up --build
```

La API queda en http://localhost:8000 (`/api/health/` responde `{"status": "ok"}`) y aplica las migraciones al iniciar. Si ya tienes PostgreSQL usando el puerto 5432, usa otro: `POSTGRES_PORT=55432 docker compose up --build`.

Al iniciar, también se cargan los datos de prueba. Lo que crees se mantiene, pero los datos de prueba que edites vuelven a sus valores originales en el siguiente arranque. Si un registro tuyo choca con uno de prueba, por ejemplo un usuario con el RUT de una cuenta de prueba en la misma universidad, no se carga ninguno, el backend arranca igual y el error queda en sus logs. Para cargarlos a mano:

```
docker compose exec backend python manage.py loaddata demo
```

Son cuentas exclusivamente de demostración, con contraseñas públicas: no se usan con datos reales. La contraseña de cada cuenta es la cuenta y la universidad separadas por un guion; la del SuperAdmin es `super-admin`. Las cuentas de universidad entran por `/login`, el SuperAdmin por `/superadmin/login` y el Directorio por `/directorio/login`. En Render no se cargan: la producción parte vacía, solo con el SuperAdmin del servicio, y se puebla siguiendo el [manual de acceso](docs/08-manual-de-acceso.md) ([docs/deploy-render.md](docs/deploy-render.md#credenciales-de-demostración)).

| Cuenta | Rol | Contraseña |
|---|---|---|
| `superadmin@example.com` | SuperAdmin (solo en desarrollo) | `super-admin` |
| `directorio@example.com` | Directorio, con acceso a la Universidad de Prueba | `directorio-prueba` |
| `admin@prueba.cl` | Admin de Universidad de la Universidad de Prueba | `admin-prueba` |
| `decano@prueba.cl` | Admin de Facultad de la Facultad de Ingeniería | `decano-prueba` |
| `jefe@prueba.cl` | Admin de Carrera de Ingeniería Civil | `jefe-prueba` |
| `profesor@prueba.cl`, `profesor2@prueba.cl` | Profesor | `profesor-prueba`, `profesor2-prueba` |
| `profesor3@prueba.cl` | Profesor de Psicología | `profesor3-prueba` |
| `alumno@prueba.cl`, `alumno2@prueba.cl`, `alumno3@prueba.cl` | Alumno | `alumno-prueba`, `alumno2-prueba`, `alumno3-prueba` |
| `ayudante@prueba.cl` | Ayudante | `ayudante-prueba` |
| `corrector@prueba.cl` | Corrector | `corrector-prueba` |
| `admin@ensayo.cl` | Admin de Universidad de la Universidad de Ensayo | `admin-ensayo` |
| `profesor@ensayo.cl` | Profesor | `profesor-ensayo` |
| `alumno@ensayo.cl` | Alumno | `alumno-ensayo` |

Incluyen además períodos, cursos, secciones e inscripciones de las dos universidades, y datos de E3 a E10 para que cada pantalla tenga algo que mostrar; el detalle está en [docs/05-arquitectura.md](docs/05-arquitectura.md#datos-de-prueba).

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
cd frontend && npm run build                         # compila el frontend
```

**Cobertura de las pruebas**

La cobertura es el porcentaje del código de la aplicación que ejecutan las pruebas. Se mide con [coverage.py](https://coverage.readthedocs.io/) en el backend (configurada en `backend/.coveragerc`) y con [Vitest + V8](https://vitest.dev/guide/coverage) en el frontend (en `frontend/vite.config.js`). En ambos casos las pruebas y las migraciones no cuentan como código a cubrir.

```
# Backend: ejecuta las pruebas midiendo, y luego muestra el porcentaje por archivo y el total
docker compose exec backend coverage run manage.py test
docker compose exec backend coverage report          # tabla en la terminal, con las líneas sin cubrir
docker compose exec backend coverage html            # detalle en backend/htmlcov/index.html

# Frontend: ejecuta las pruebas y muestra el resumen y la tabla por archivo
cd frontend && npm run test:coverage                 # detalle en frontend/coverage/index.html
```

El total del backend es la última fila (`TOTAL`) de `coverage report`, y el del frontend, la línea `Lines` del resumen. **Dónde verla.** En la terminal sale el resumen y la tabla por archivo; para ver qué líneas exactas no se ejecutaron, abrir en el navegador `backend/htmlcov/index.html` (backend) o `frontend/coverage/index.html` (frontend), que marca en rojo el código sin cubrir.

Cobertura al 17 de noviembre de 2026, con las dos suites en verde:

| | Statements | Líneas | Funciones | Ramas | Pruebas |
|---|---:|---:|---:|---:|---:|
| Backend (coverage.py) | 99 % | 99 % | — | — | 2.288 |
| Frontend (Vitest + V8) | 98,1 % | 98,8 % | 97,2 % | 95,6 % | 1.260 |

El CI ejecuta las pruebas con cobertura y falla si baja de los mínimos: 95 % en el backend (`fail_under` en `backend/.coveragerc`) y 95 % de statements, líneas y funciones, y 90 % de ramas, en el frontend (`thresholds` en `frontend/vite.config.js`).

Las carpetas `htmlcov/` y `coverage/` no se suben a git. Si el contenedor del backend se construyó antes de agregar `coverage`, reconstruirlo con `docker compose up -d --build`.

## Despliegue

La aplicación está en <https://berline-grupo04.onrender.com/>. Cómo entrar con cada rol y recorrer sus flujos principales está en el [manual de acceso](docs/08-manual-de-acceso.md).

El entorno de prueba en Render, con su arquitectura, servicios y variables, está en [docs/deploy-render.md](docs/deploy-render.md).

## Documentación

[docs/README.md](docs/README.md) es el índice: problema y alcance, roles y permisos, una ficha por historia de usuario contra la aplicación, trazabilidad, arquitectura, proceso y cambios respecto de los informes.

## Cómo contribuir

Lee [CONTRIBUTING.md](CONTRIBUTING.md) antes de crear tu primera rama.

## Equipo

Nader Abuawad · Rodolfo Bertens · Francisco Castillo · Antonia Grandón · Maximiliano Huerta · Domingo Huidobro · Tomás Melin · Enzo Palavicino
