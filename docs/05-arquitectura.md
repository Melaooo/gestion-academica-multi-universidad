# Arquitectura

Actualiza lo definido en la Entrega 3 (secciones 4, 6 y 7) con lo que se construyó. Las diferencias están resumidas en [Diferencias con la Entrega 3](#diferencias-con-la-entrega-3).

## Vista general

Es una aplicación web con el frontend y el backend separados en el código, pero servidos desde un mismo origen. El navegador carga la aplicación de React, y esta llama a la API REST de Django, que aplica las reglas de negocio, la autenticación y los permisos y es la única que accede a la base de datos.

```mermaid
flowchart LR
    U["Usuarios<br/>(navegador)"] -- HTTPS --> W
    subgraph Render
        W["Servicio web berline<br/>Gunicorn + Django"]
        DB[("PostgreSQL<br/>berline-db")]
    end
    W -- red privada --> DB
```

El servicio web responde según la ruta:

- `/api/...`: la API REST, en JSON.
- `/assets/...` y `/static/...`: los archivos del frontend compilado y de Django, servidos con WhiteNoise.
- `/admin/`: el admin de Django, solo para desarrollo.
- Cualquier otra ruta: el `index.html` de React, que resuelve la pantalla en el navegador.

Al compartir el origen, la sesión de Django y el token CSRF funcionan sin CORS ni cookies entre sitios. En desarrollo, el proxy de Vite logra lo mismo redirigiendo `/api` a `localhost:8000`. El detalle del despliegue está en [deploy-render.md](deploy-render.md).

## Tecnologías

| Capa | Tecnología | Versión |
|---|---|---|
| Frontend | React con React Router, compilado con Vite; `marked` y `DOMPurify` para el syllabus redactado (E3-14) | React 19, React Router 7, Vite 8, marked 18, DOMPurify 3 |
| Backend | Django con Django REST Framework | Django 6.1, DRF 3.18, Python 3.14 |
| Base de datos | PostgreSQL | 18 |
| Servidor | Gunicorn, con WhiteNoise para los archivos estáticos | Gunicorn 26, WhiteNoise 6.12 |
| Contenedores | Docker y Docker Compose | — |
| Despliegue | Render: un Web Service con el runtime Python 3 nativo y Render Postgres | Plan Free |
| Pruebas | Pruebas de Django (backend), Vitest con Testing Library y jsdom (frontend); cobertura con coverage.py y con Vitest y V8 | Vitest 5, coverage.py 7 |
| Integración continua | GitHub Actions | — |

Las dependencias van con versión fija en `requirements.txt` y `frontend/package-lock.json`.

## Organización del código

Un módulo por carpeta. Cada app del backend publica sus endpoints bajo su prefijo, y cada feature del frontend declara sus pantallas en su `routes.jsx`; así se agregan funcionalidades sin editar archivos compartidos.

| Backend (`backend/`) | Prefijo de la API | Contenido | Historias |
|---|---|---|---|
| `config` | — | Configuración, URLs generales, health check y entrega del frontend | — |
| `accounts` | `/api/accounts/` | Usuario, roles, sesiones, cambio de contraseña, cuentas del Directorio que administra el SuperAdmin, permisos y filtro por universidad | E1-01, E1-02, E1-10, E1-11, E1-29, E1-31, E10-01 |
| `institutions` | `/api/institutions/` | Universidades, su configuración (roles de apoyo, asistencia mínima y paleta de colores) y sus administradores | E1-03 a E1-09, E1-30 |
| `organization` | `/api/organization/` | Facultades, carreras y sus administradores | E1-12 a E1-24 |
| `user_management` | `/api/users/` | Usuarios de universidad y sus datos personales | E1-25 a E1-28 |
| `academics` | `/api/academics/` | Períodos y el estado de sus actas, cursos, secciones, planta docente, inscripciones, ayudantes y correctores, y el historial académico del alumno | E2-01 a E2-22, E7-11, E9-01 a E9-03 |
| `syllabus` | `/api/syllabus/` | Syllabus del curso, estructura de la sección y su revisión | E3-01 a E3-14 |
| `grades` | `/api/grades/` | Evaluaciones, ponderaciones, notas, su validación, el promedio, el estado de las actas, el historial de cambios de notas y la auditoría del curso | E6-01 a E6-12, E7-01 a E7-05, E7-11 |
| `materials` | `/api/materials/` | Material de cada sección, también el de las secciones cursadas, y el registro de lo que se hace con él | E4-01 a E4-06, E9-04, E9-05 |
| `attendance` | `/api/attendance/` | Clases de cada sección, la marca de asistencia de cada alumno y sus correcciones | E5-01 a E5-06 |
| `announcements` | `/api/announcements/` | Publicación y gestión por sección para el profesor asignado, y consulta de anuncios vigentes para el alumno inscrito | E8-01 a E8-05 |
| `reports` | `/api/reports/` | Reportes de la Épica 10: resumen consolidado y desempeño docente del Directorio, notas por curso y sección del Admin de Facultad, y rendimiento por facultad, carrera y curso del Admin de Universidad, filtrables por período | E10-01 a E10-07 |
| `exceptions` | `/api/exceptions/` | Solicitudes de excepción para cambiar una nota oficial después del cierre del acta | E7-06 a E7-10 |

| Frontend (`frontend/src/`) | Contenido |
|---|---|
| `api/client.js` | `apiFetch`: envía la cookie de sesión, agrega `X-CSRFToken` a lo que no es GET y lanza un error si la respuesta no es 2xx |
| `api/forbidden.js` | Avisa de cada 403 a `App`, que comprueba si la sesión venció por inactividad |
| `router.jsx`, `App.jsx` | Router principal: junta las rutas de cada feature y carga la sesión |
| `components/AppShell.jsx`, `components/navigation.js` | Marco común de todas las pantallas salvo los inicios de sesión: barra de navegación, panel según el rol y barra superior |
| `components/ui/`, `styles/` | Componentes base (botones, campos, tablas, diálogos, avisos, filtros) y los tokens del sistema de diseño, documentado en `frontend/DESIGN.md` |
| `features/platform` | Inicio de sesión, panel de inicio, cambio de contraseña, mi universidad con su paleta de colores y el área SuperAdmin |
| `features/organization` | Facultades, carreras y sus administradores |
| `features/users` | Usuarios de la universidad |
| `features/academics` | Períodos con el estado de sus actas, cursos, secciones, planta docente, inscripciones, mis secciones, apoyo e historial académico |
| `features/syllabus` | Mis cursos, syllabus (en PDF o redactado), cronograma y revisión del Admin de Carrera |
| `features/grades` | Evaluaciones, ponderaciones, ingreso y validación de notas, libro de notas, mis notas, actas, historial de cambios de notas y auditoría del curso |
| `features/materials` | Material de una sección: lo publican el profesor y el ayudante, y lo ve y descarga el alumno, también desde su historial |
| `features/attendance` | Asistencia de una sección: el profesor registra cada clase, consulta y corrige sus marcas y ve el resumen por alumno; el alumno ve sus marcas y su porcentaje |
| `features/announcements` | Publicación, consulta, edición y retiro en `/mis-cursos/<sectionId>/anuncios`. La edición y el retiro solo aparecen en los anuncios propios del profesor asignado. `/mis-anuncios` reúne los anuncios vigentes del alumno |
| `features/exceptions` | Excepciones de una sección: el profesor pide cambiar una nota oficial, con la nota propuesta y una justificación, y consulta el estado de sus solicitudes; el Admin de Facultad ve las pendientes de su facultad, y las aprueba o las rechaza con un motivo |
| `features/assignments` | Reservada; las asignaciones quedaron en `academics` |
| `features/reports` | Inicio de sesión del Directorio, resumen consolidado y reporte de desempeño docente; reporte de notas por curso y sección (Admin de Facultad); reporte de rendimiento por facultad, por carrera y por curso (Admin de Universidad) |

## Modelo de datos

```mermaid
erDiagram
    University ||--o{ User : "cuentas"
    University }o--o{ User : "universidades del Directorio"
    University ||--o{ Faculty : "facultades"
    University ||--o{ AcademicPeriod : "períodos"
    User ||--o{ RoleAssignment : "roles"
    User ||--o| UserProfile : "datos personales"
    Faculty ||--o{ Program : "carreras"
    Faculty |o--o{ RoleAssignment : "Admin de Facultad"
    Program |o--o{ RoleAssignment : "Admin de Carrera"
    Program ||--o{ Course : "cursos"
    Program ||--o{ TeachingStaffMember : "planta docente"
    User ||--o{ TeachingStaffMember : "profesor"
    Course ||--o{ Section : "secciones"
    AcademicPeriod ||--o{ Section : "secciones"
    User |o--o{ Section : "profesor responsable"
    Section ||--o{ Enrollment : "inscripciones"
    User ||--o{ Enrollment : "alumno"
    Section ||--o{ SectionSupportStaffMember : "apoyo"
    User ||--o{ SectionSupportStaffMember : "ayudante o corrector"
    Section ||--o{ Evaluation : "evaluaciones"
    Evaluation ||--o{ Grade : "notas"
    Enrollment ||--o{ Grade : "notas del alumno"
    User ||--o{ Grade : "ingresa y revisa"
    Course ||--o{ CourseSyllabus : "versiones del syllabus"
    Section ||--o{ SectionStructure : "versiones de la estructura"
    SectionStructure ||--o{ StructureUnit : "unidades"
    SectionStructure ||--o{ ScheduleEntry : "cronograma"
    StructureUnit |o--o{ ScheduleEntry : "unidad"
    Section ||--o{ Material : "material"
    User ||--o{ Material : "subido por, reemplazado por"
    Section ||--o{ MaterialEvent : "registro del material"
    Material |o--o{ MaterialEvent : "acciones"
    User ||--o{ MaterialEvent : "quién"
    Section ||--o{ Announcement : "anuncios"
    User ||--o{ Announcement : "autor"
    User |o--o{ Announcement : "retirado por"
    Section ||--o{ ClassSession : "clases"
    User ||--o{ ClassSession : "registrada por"
    ClassSession ||--o{ AttendanceRecord : "marcas"
    Enrollment ||--o{ AttendanceRecord : "asistencia del alumno"
    AttendanceRecord ||--o{ AttendanceEvent : "correcciones"
    User ||--o{ AttendanceEvent : "quién"
    Grade ||--o{ ExceptionRequest : "solicitudes de excepción"
    User ||--o{ ExceptionRequest : "pedida y resuelta por"

    University {
        string name
        string domain
        bool is_active
        bool uses_support_roles
        int min_attendance
        string palette
    }
    User {
        string email
        string username
        bool is_active
    }
    RoleAssignment {
        string role
    }
    UserProfile {
        string full_name
        string nationality
        string rut
        string address
    }
    Faculty {
        string name
        bool is_active
    }
    Program {
        string name
        bool is_active
    }
    AcademicPeriod {
        int year
        string term
        date start_date
        date end_date
        date grades_deadline
        bool is_active
    }
    Course {
        string code
        string name
        bool is_active
    }
    Section {
        int number
        int capacity
        bool is_active
    }
    Enrollment {
        bool is_active
    }
    SectionSupportStaffMember {
        string role
    }
    Evaluation {
        string name
        date date
        decimal weight
    }
    Grade {
        decimal value
        string status
    }
    CourseSyllabus {
        string status
        bytes pdf
        string content
        string change_reason
        string rejection_reason
    }
    SectionStructure {
        string status
        string rejection_reason
    }
    StructureUnit {
        int order
        string title
        string description
    }
    ScheduleEntry {
        date date
        string activity
    }
    Material {
        string name
        string base_name
        string content_type
        int size
        bytes content
        datetime created_at
        datetime replaced_at
    }
    MaterialEvent {
        string action
        string name
        string content_type
        int size
        datetime created_at
    }
    Announcement {
        string title
        string body
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }
    ClassSession {
        date date
        datetime created_at
    }
    AttendanceRecord {
        string status
    }
    AttendanceEvent {
        string previous_status
        string new_status
        datetime created_at
    }
    ExceptionRequest {
        decimal previous_value
        decimal proposed_value
        string justification
        string status
        string rejection_reason
        datetime requested_at
        datetime reviewed_at
    }
```

El SuperAdmin y el Directorio no tienen una universidad propia (`User.university` es `null` para los dos). El Directorio, a diferencia del SuperAdmin, no ve todas las universidades: `User.directorio_universities` (M2M, "universidades del Directorio" en el diagrama) guarda a cuáles tiene acceso.

`CourseSyllabus` y `SectionStructure` comparten los campos de una propuesta: estado, motivo de rechazo, fechas de creación, modificación, envío y revisión, y quién la envió y quién la revisó. Un `CourseSyllabus` es un PDF (`pdf`) o un texto en Markdown (`content`, E3-14), nunca los dos: lo exige una restricción de la base de datos.

`Material` guarda el archivo en la base de datos (`content`), igual que el PDF del syllabus; las consultas no lo traen y se lee solo al descargarlo. `base_name` es el nombre del que salió el número de una copia (`guia.pdf` para `guia-1.pdf`). Al reemplazar el archivo, quién lo publicó y cuándo no cambian; `replaced_by` y `replaced_at` dicen quién lo reemplazó y cuándo. `MaterialEvent` registra cada acción sobre el material con el nombre, el tipo y el tamaño del archivo, sin su contenido, y sobrevive cuando el material se elimina.

`ClassSession` es una clase de la sección en una fecha, con quién la registró y cuándo. `AttendanceRecord` es la marca de un alumno en esa clase: Presente, Ausente o Justificado. Cuelga de la inscripción, como la nota, así que se conserva si el alumno se desinscribe. `AttendanceEvent` registra cada corrección de una marca (E5-03), con la marca anterior, la nueva, quién y cuándo.

`Announcement` pertenece a una sección y conserva su autor y fecha de publicación aunque se edite o la sección se traspase. `updated_at` se fija al editar. Los retiros conservan la fila en PostgreSQL y registran `deleted_at` y `deleted_by` juntos; las relaciones usan `PROTECT`. La universidad es la del período de la sección. La consulta excluye retirados y conserva el orden por fecha de publicación e ID descendentes.

`ExceptionRequest` es la solicitud de un profesor para cambiar una nota oficial (E7-06 a E7-10). Guarda la nota que había al pedirla (`previous_value`), la propuesta, la justificación, su estado (Pendiente, Aprobada, Rechazada o Aplicada) y el motivo si se rechaza, con quién la pidió y quién la resolvió, y cuándo. Cuelga de la nota, y las resueltas se conservan. Una señal de `exceptions` sobre `AcademicPeriod` aplica las pendientes cuando el acta del período se reabre, en la misma transacción que guarda el período; `academics` no depende de `exceptions`.

Reglas que garantiza la base de datos, además de las validaciones de la API:

- El dominio de la universidad no se repite. Los nombres de universidades, facultades y carreras no se repiten entre las activas del mismo nivel.
- El nombre de usuario no se repite dentro de una universidad, y el RUT tampoco.
- Un usuario no repite un rol. Solo el Admin de Facultad lleva facultad y solo el Admin de Carrera lleva carrera.
- Un período por año y semestre en cada universidad. La sigla del curso no se repite en la carrera. El número de sección no se repite para un mismo curso y período.
- Un profesor no se repite en la planta docente de una carrera, un alumno no se repite en una sección y un usuario no repite el mismo rol de apoyo en una sección.
- Una evaluación no repite su nombre dentro de la sección, sin distinguir mayúsculas. Un alumno tiene una sola nota por evaluación, y toda nota está entre 1,0 y 7,0.
- Un curso o una sección tiene a lo más una propuesta abierta y una versión vigente, y una propuesta rechazada siempre tiene motivo.
- El nombre de un material no se repite en su sección, sin distinguir mayúsculas.
- Una sección tiene a lo más una clase por fecha, y un alumno tiene una sola marca por clase.
- Una nota tiene a lo más una solicitud de excepción pendiente. Las dos notas de una solicitud están entre 1,0 y 7,0 y son distintas, toda solicitud tiene justificación y una rechazada siempre tiene motivo.
- Las relaciones usan `PROTECT`: no se borra nada que tenga datos asociados. Por eso eliminar solo funciona con lo que no tiene nada asociado, y lo demás se desactiva ([07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#eliminar-o-desactivar)).

## API

API REST con JSON, autenticada con la sesión de Django. Toda vista exige sesión iniciada salvo las marcadas como públicas: `GET /api/health/`, `GET /api/accounts/session/` y los inicios y cierres de sesión. El detalle de cada endpoint por historia está en [04-trazabilidad.md](04-trazabilidad.md#de-historia-a-implementación).

Formato de errores, el de Django REST Framework:

- `{"detail": "..."}` para errores generales, con 403, 404, 409 o 429.
- Un objeto con una lista de errores por campo para las validaciones (400), por ejemplo `{"email": ["El correo debe ser del dominio prueba.cl."]}`.
- Todos los mensajes están en español.

Para anuncios, `GET /api/announcements/sections/<id>/` devuelve la sección con su curso y período, cómo entra quien pide (`viewer`), si puede publicar y, si no, por qué (`can_publish` y `publish_blocker`), y la lista de anuncios. Cada anuncio trae su título, su mensaje, su fecha y quién lo publicó (`author`: id, correo y nombre). El `POST` a la misma ruta valida `title` (hasta 150 caracteres) y `body` (hasta 5000), y responde el anuncio creado con 201. Una sección fuera del alcance responde 404, y una desactivada, o con algo de lo que depende desactivado, no recibe anuncios (409) pero se sigue consultando.

`PATCH /api/announcements/<id>/` acepta título o mensaje, aplica las mismas validaciones de publicación y devuelve el anuncio actualizado (200). `DELETE` en esa ruta lo retira (204); un retirado ya no es editable ni se puede retirar de nuevo (404). Ambas operaciones requieren al autor con rol Profesor y asignación vigente, y respetan el bloqueo por estructura desactivada (409). Cada anuncio vigente incluye `updated_at` y `can_manage` para que la pantalla sepa si presenta las acciones.

`GET /api/announcements/my-announcements/` reúne los anuncios vigentes de las inscripciones activas del Alumno en su universidad cuya acta sigue abierta. Excluye las secciones con el acta cerrada con `closed_grades_q` (`academics/services.py`), la misma condición del historial (E9-01), para que la regla viva en un solo lugar. Devuelve una lista con `id`, `section` (incluye curso y período), `title`, `body`, `author` y `created_at`, ordenada por fecha e identificador descendentes. La consulta por sección conserva su propio alcance.

## Seguridad

Lo que pedía la Entrega 3 (secciones 4.2 a 4.4) y cómo está hoy.

| Medida | Estado |
|---|---|
| Sesión creada solo después de validar las credenciales | Implementada |
| HTTPS | Implementado: Render sirve HTTPS, Django redirige HTTP a HTTPS y envía HSTS |
| Expiración por inactividad | Implementada: la sesión vence tras 15 minutos sin solicitudes (`SESSION_COOKIE_AGE`), y cada solicitud vuelve a contar el plazo (`SESSION_SAVE_EVERY_REQUEST`). Desde entonces la API responde 403; el frontend vuelve a consultar la sesión y, si venció, lleva al login de la cuenta con el aviso "Tu sesión expiró" |
| Invalidar la sesión al cerrarla | Implementado (E1-02 y E1-11) |
| Cookies `HttpOnly`, `Secure` y `SameSite` | Implementado: la cookie de sesión es `HttpOnly`, ambas son `Secure` fuera de desarrollo y `SameSite=Lax`. La de CSRF no es `HttpOnly` porque el frontend la lee |
| Límite de intentos | Implementado: 5 intentos fallidos cada 10 minutos por correo e IP, con 429. Ver [limitaciones](#limitaciones-conocidas) |
| Mensajes de error sin información sensible | Implementado: mismo mensaje para credenciales incorrectas, cuenta desactivada o sin acceso; `DEBUG` desactivado en producción |
| Contraseñas como hash | Implementado con el hasher de Django (PBKDF2) y sus validadores de contraseña |
| Autorización por rol y alcance en el backend | Implementada ([02-roles-y-permisos.md](02-roles-y-permisos.md#cómo-se-aplican)) |
| Validación de los datos recibidos | Implementada con serializers de DRF, validaciones de los modelos y restricciones de la base |
| Protección frente a inyección SQL | Todo el acceso a datos pasa por el ORM de Django, con consultas parametrizadas |
| Protección CSRF | Implementada, también en el inicio de sesión |
| Bitácora de auditoría de cambios sensibles | Los cambios de notas oficiales quedan en `GradeChange`, inmutable, con el motivo (E7-01 y E7-02). Además, las propuestas guardan quién las envió y quién las revisó, y cuándo; lo que se hace con el material queda en `MaterialEvent`, y las correcciones de asistencia, en `AttendanceEvent` |
| Archivos subidos por los usuarios | Implementado: solo se aceptan los tipos de una lista, revisando la extensión y los primeros bytes, de hasta 10 MB. El tipo lo fija el backend, la respuesta lleva `X-Content-Type-Options: nosniff` y solo PDF e imágenes se abren en el navegador; ningún tipo aceptado ejecuta código (no hay HTML ni SVG) |
| Acceso directo a la base restringido | **Pendiente en Render:** el servicio se conecta por la red privada, pero el Access Control de `berline-db` admite hoy cualquier IP (`0.0.0.0/0`). Debe quedar sin reglas, como declara `render.yaml` ([deploy-render.md](deploy-render.md#base-de-datos-y-migraciones)) |
| Copias de seguridad | **Pendiente:** el plan Free de Render no tiene backups |
| Secretos fuera del repositorio | Implementado: variables de entorno; `.env` está en `.gitignore`, y Render genera `DJANGO_SECRET_KEY` |
| Registro de errores | Logs de Render: cada solicitud de Gunicorn y los errores de Django con su traza |

## Despliegue y ambientes

| Ambiente | Cómo se levanta | Datos |
|---|---|---|
| Desarrollo | `docker compose up --build` (backend y PostgreSQL) y `npm run dev` (frontend en `localhost:5173`) | Datos de prueba, cargados con `loaddata demo` en cada arranque |
| Render | Web Service `berline-grupo04` con el runtime Python 3 nativo, que sirve la API y el frontend compilado, y una base Render Postgres, en la región `virginia` | Vacía, solo con el SuperAdmin inicial, que se crea desde las variables de entorno: con `DJANGO_EMPTY_DATABASE=1`, `preparar_demo` no carga los datos de prueba |

En cada despliegue, `build.sh` compila el frontend, instala el backend, ejecuta `collectstatic` y las migraciones, y crea el SuperAdmin si corresponde. Al arrancar, con el Start Command `cd backend && sh start.sh`, `backend/start.sh` aplica las migraciones, prepara los datos de prueba, crea el SuperAdmin si corresponde y lanza Gunicorn. `render.yaml` y `backend/Dockerfile` describen la alternativa con Docker, que hoy no se usa y corre el mismo `start.sh`. Variables, costos, logs, errores frecuentes y cómo revertir: [deploy-render.md](deploy-render.md).

## Pruebas e integración continua

- Backend: pruebas de Django por app (`python manage.py test`), con PostgreSQL. Cada endpoint se prueba al menos con el caso que funciona, un rol sin permiso y un usuario de otra universidad.
- Frontend: Vitest con Testing Library y jsdom (`npm test`), en archivos `*.test.js` y `*.test.jsx` junto a cada pantalla.
- Cobertura: `coverage run manage.py test` y `coverage report` en el backend, y `npm run test:coverage` en el frontend. Cómo verla y la cobertura actual están en el [README](../README.md).
- CI (`.github/workflows/ci.yml`), en cada PR y push hacia `develop` y `main`: revisa que no falten migraciones (`makemigrations --check`), corre las pruebas del backend con PostgreSQL 18 y las del frontend midiendo la cobertura, y compila el frontend. Falla si la cobertura baja de los mínimos: 95 % en el backend (`fail_under` en `backend/.coveragerc`) y, en el frontend, 95 % de statements, líneas y funciones y 90 % de ramas (`thresholds` en `frontend/vite.config.js`). No se integra un PR con el CI en rojo.

## Datos de prueba

`python manage.py loaddata demo` carga los `fixtures/demo.json` de cada app. Se pueden cargar más de una vez: los datos de prueba se actualizan a sus valores originales y lo creado aparte se mantiene. Los de `accounts`, `institutions`, `organization`, `user_management` y `academics` usan claves naturales. Los de `syllabus`, `materials`, `attendance`, `grades`, `exceptions` y `announcements` usan `pk` fijas desde 9001, porque sus modelos no tienen claves naturales; empiezan en 9001 para no pisar lo que cada uno creó en su base local. Se cargan en dos lugares:

- **Desarrollo:** `docker compose up` los carga en cada arranque. Si un registro local choca con uno de prueba, no se carga ninguno, el backend arranca igual y el error queda en los logs; si fallan las migraciones, no arranca.
- **Render:** `preparar_demo` (app `accounts`), desde `start.sh`. Hoy no los carga, porque la producción parte vacía con `DJANGO_EMPTY_DATABASE=1`: un valor nuevo de `DJANGO_RESET_DEMO` solo vacía la base ([08-manual-de-acceso.md](08-manual-de-acceso.md)). Sin esa variable, si la base no tiene ninguna universidad, los carga. Si `DJANGO_RESET_DEMO` tiene un valor distinto al último aplicado, vacía la base, los carga y guarda el valor en `DemoReset`, de modo que cada valor limpia la base una sola vez ([deploy-render.md](deploy-render.md#limpiar-la-base-antes-de-una-demo)). En todos los casos deja inactivo y sin contraseña utilizable al SuperAdmin de prueba, porque su contraseña es pública y el servicio también: en Render se entra con el SuperAdmin de `DJANGO_SUPERADMIN_EMAIL` ([deploy-render.md](deploy-render.md#credenciales-de-demostración)).

Son datos ficticios. La contraseña de cada cuenta es la cuenta y la universidad separadas por un guion; la del SuperAdmin es `super-admin`, y solo sirve en desarrollo.

| Cuenta | Rol | Contraseña |
|---|---|---|
| `superadmin@example.com` | SuperAdmin (solo en desarrollo; en Render queda desactivado) | `super-admin` |
| `directorio@example.com` | Directorio, con acceso a la Universidad de Prueba | `directorio-prueba` |
| `admin@prueba.cl` | Admin de Universidad de la Universidad de Prueba | `admin-prueba` |
| `decano@prueba.cl` | Admin de Facultad de la Facultad de Ingeniería | `decano-prueba` |
| `jefe@prueba.cl` | Admin de Carrera de Ingeniería Civil | `jefe-prueba` |
| `profesor@prueba.cl` | Profesor | `profesor-prueba` |
| `profesor2@prueba.cl` | Profesor | `profesor2-prueba` |
| `profesor3@prueba.cl` | Profesor de Psicología | `profesor3-prueba` |
| `alumno@prueba.cl` | Alumno | `alumno-prueba` |
| `alumno2@prueba.cl` | Alumno | `alumno2-prueba` |
| `alumno3@prueba.cl` | Alumno | `alumno3-prueba` |
| `ayudante@prueba.cl` | Ayudante | `ayudante-prueba` |
| `corrector@prueba.cl` | Corrector | `corrector-prueba` |
| `admin@ensayo.cl` | Admin de Universidad de la Universidad de Ensayo | `admin-ensayo` |
| `profesor@ensayo.cl` | Profesor | `profesor-ensayo` |
| `alumno@ensayo.cl` | Alumno | `alumno-ensayo` |

**Universidad de Prueba** (`prueba.cl`, con roles de apoyo): Facultad de Ingeniería, carrera Ingeniería Civil, con `profesor` y `profesor2` en su planta docente, y Facultad de Ciencias Sociales, carrera Psicología, con `profesor3`. Las dos facultades sirven para comparar facultades y carreras en los reportes (E10-05 y E10-06). Períodos 2026-10, con el acta cerrada (cierre de notas el 10 de julio), 2026-20, con el acta abierta hasta el 11 de diciembre, y 2027-10.

| Sección | Profesor | Alumnos | Apoyo |
|---|---|---|---|
| ICC1001 · Programación, 2026-20, sección 1 | `profesor` | `alumno`, `alumno2`, `alumno3` | `ayudante` y `corrector` |
| ICC2002 · Bases de Datos, 2026-20, sección 1 | `profesor2` | `alumno`, `alumno2` | — |
| ICC3003 · Ingeniería de Software, 2026-20, sección 1 | `profesor` | `alumno`, `alumno2` | — |
| ICC3003 · Ingeniería de Software, 2026-20, sección 2 | `profesor2` | `alumno3` | — |
| ICC1001 · Programación, 2026-10, sección 1 | `profesor` | `alumno` | — |
| PSI1001 · Psicología General, 2026-20, sección 1 | `profesor3` | `alumno2`, `alumno3` | — |

**Universidad de Ensayo** (`ensayo.cl`, sin roles de apoyo y con la paleta Azul de E1-30): Facultad de Ciencias, carrera Biología, período 2026-20 y BIO1001 · Biología General, sección 1, con `profesor@ensayo.cl` y `alumno@ensayo.cl`. Sirve para comprobar que una universidad no ve los datos de la otra.

Con estos datos, cada pantalla de E3 a E10 tiene algo que mostrar:

| Épica | Qué traen |
|---|---|
| E3 · Syllabus | ICC1001 con el syllabus vigente redactado (E3-14) y su estructura vigente (3 unidades y cronograma), ICC2002 con el syllabus vigente en PDF y BIO1001 con uno redactado. ICC3003 tiene el syllabus y la estructura de la sección 1 en revisión, para `jefe@`. |
| E4 · Material | Dos archivos en ICC1001 (uno lo subió el ayudante), uno en ICC3003 sección 1 y unos apuntes en ICC1001 de 2026-10, que `alumno@` ve en su historial (E9-05). |
| E5 · Asistencia | Clases en todas las secciones de 2026-20. En ICC1001, `alumno3@` queda con 33 % (bajo el 70 % de la auditoría) y una marca de `alumno2@` está corregida de ausente a justificado. |
| E6 · Notas | Evaluaciones con ponderaciones que suman 100 % en todas las secciones con notas. En ICC1001 hay notas oficiales, una pendiente del ayudante, una rechazada del corrector y un examen sin notas. |
| E7 · Auditoría y actas | Una nota oficial de ICC1001 corregida con su motivo (E7-01 y E7-02). En el acta cerrada de 2026-10, una solicitud de excepción pendiente para `decano@` y otra rechazada. |
| E8 · Anuncios | Dos en ICC1001, uno de ellos editado, y uno en ICC3003 sección 1. |
| E9 · Historial | `alumno@` tiene ICC1001 de 2026-10, con promedio final 4,37 y aprobada. |
| E10 · Reportes | Los calculan desde las notas y la asistencia: tres profesores, dos facultades y dos carreras en Prueba. |

`decano@` y `jefe@` tienen perfil para que la demo muestre su nombre, aunque las cuentas de administración se crean sin perfil.

El fixture de `accounts` se carga antes que el de `institutions`, así que sus usuarios quedan un momento sin universidad: dos de ellos no pueden repetir la parte del correo antes del arroba. Por eso el admin de Ensayo está en el fixture de `institutions`.

## Diferencias con la Entrega 3

| Entrega 3 | Implementación | Detalle |
|---|---|---|
| Frontend como servicio estático aparte del backend (tabla 4.1) | Un solo servicio sirve la API y el frontend en el mismo origen | Con la API en otro dominio, la cookie de sesión y el token CSRF no funcionan bien entre subdominios de `onrender.com` (ver [deploy-render.md](deploy-render.md)). |
| Archivos en un almacenamiento aparte, Cloud Storage o S3 (tabla 6.1) | El PDF del syllabus y el material del curso se guardan en PostgreSQL, hasta 10 MB por archivo | El disco de Render se borra en cada despliegue, así que un archivo guardado en el servidor se perdería. |
| El servicio de correo institucional como sistema externo que valida el dominio (figura 1) | El dominio se valida comparando el correo con el dominio registrado de la universidad | No hay integración con un servicio de correo. |
| Componente de Auditoría (figura 3) | `GradeChange` y las pantallas de Auditoría (E7-01 a E7-03) | Registra los cambios de notas y revisa cada sección antes del cierre: notas, asistencia y sus historiales. |
| Roles del Superusuario, Director, Coordinador y Administrativo de Facultad (tabla 4.2) | Roles del Informe 4 | Ver [02-roles-y-permisos.md](02-roles-y-permisos.md#equivalencia-con-los-roles-de-las-entregas-2-y-3). |

## Limitaciones conocidas

- **Límite de intentos por proceso:** el contador usa la caché local de Django, que es de cada proceso de Gunicorn. Con los 2 workers configurados en Render, el límite efectivo puede llegar al doble.
- **Base de datos de Render Free:** expira 30 días después de crearse y no tiene backups. Pasar a un plan pago tiene costo y requiere la aprobación del equipo.
- **Servicio Free:** se duerme tras 15 minutos sin tráfico y tarda cerca de un minuto en despertar.
- **Espacio para archivos:** el syllabus y el material se guardan en la base Free, que tiene 1 GB para todo. Con archivos de hasta 10 MB caben unos 100 grandes.