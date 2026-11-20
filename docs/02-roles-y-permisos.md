# Roles y permisos

Los roles del producto son los del Informe 4 (sección 4.3). Las Entregas 2 y 3 usaban roles anteriores; la [equivalencia](#equivalencia-con-los-roles-de-las-entregas-2-y-3) está al final.

## Roles

| Rol | Responsabilidad principal | Alcance | Épicas |
|---|---|---|---|
| SuperAdmin | Administra las universidades de la plataforma y a sus administradores. Además ve y opera en todas las universidades, para que alguien tenga acceso total. | Toda la plataforma; no pertenece a ninguna universidad | E1 |
| Admin de Universidad | Configura su universidad: datos, roles de apoyo, asistencia mínima, facultades, usuarios y períodos académicos, cuya fecha de cierre de notas cierra las actas de sus secciones (E7-11). Compara el rendimiento de sus facultades, carreras y cursos (E10-05 y E10-06). | Su universidad | E1, E2, E10 |
| Admin de Facultad | Administra las carreras de su facultad y a sus Admins de Carrera. Consulta el estado de las actas de su facultad (E7-04), el historial de cambios de notas de su facultad (E7-02) y las notas de sus cursos (E10-04), revisa cada sección antes del cierre de su acta (E7-03), y revisa las solicitudes de excepción pendientes de su facultad, que aprueba o rechaza (E7-08 a E7-10). | Su facultad | E1, E7, E10 |
| Admin de Carrera | Administra cursos, secciones, planta docente e inscripciones de su carrera, y aprueba o rechaza el syllabus y la estructura. | Su carrera | E2, E3 |
| Profesor | Gestiona sus secciones: syllabus, estructura, material, asistencia, ayudantes y correctores, evaluaciones y notas, y pide excepciones para cambiar una nota oficial y consulta el estado de esas solicitudes. Publica, consulta, edita y retira los anuncios de las secciones asignadas (E8-01 a E8-04). | Las secciones donde es responsable | E2 a E8 |
| Ayudante y Corrector | Apoyan la sección. El ayudante consulta el material y, si la universidad usa roles de apoyo, lo sube, reemplaza y elimina (E4-01 a E4-04). Ingresan notas que quedan pendientes hasta que el profesor las valida (E6-08). | Las secciones donde fueron asignados | E2, E4, E6 |
| Alumno | Consulta la planificación, el material, sus notas y su asistencia de las secciones donde está inscrito. También consulta su historial académico (E9) y los anuncios de sus secciones con inscripción activa, por sección (E8-01) o juntos, los de las secciones con el acta abierta (E8-05). | Las secciones donde está inscrito | E3 a E6, E8, E9 |
| Directorio | Consulta el resumen consolidado y los indicadores de sus universidades. Rol agregado con la Épica 10. | Sus universidades | E10 |

Los nueve están implementados en `accounts.models.Role`. El Directorio no pertenece a ninguna universidad (como el SuperAdmin): su acceso a cada una se otorga por separado con `User.directorio_universities`. Lo registra y lo administra el SuperAdmin, en `/superadmin/directorio` (E1-31).

## Cuentas

- Todos inician sesión con su correo, que se guarda en minúsculas; el inicio de sesión no distingue mayúsculas.
- Cada cuenta pertenece a una sola universidad, y su correo debe ser del dominio de esa universidad. El SuperAdmin no tiene universidad.
- Una persona que está en dos universidades tiene una cuenta en cada una. El nombre de usuario, que es la parte del correo antes del arroba, se repite entre universidades pero no dentro de una.
- Una cuenta puede tener varios roles, por ejemplo Profesor y Alumno. `/inicio` muestra los enlaces de cada uno.
- El Admin de Facultad lleva la facultad que administra y el Admin de Carrera su carrera, siempre de su misma universidad. Ningún otro rol lleva facultad ni carrera.
- Las cuentas se crean con una contraseña inicial que escribe quien las registra y que debe pasar los validadores de Django (E1-07, E1-20, E1-21 y E1-25). Cada usuario, salvo el SuperAdmin, la cambia en `/mi-cuenta/contrasena` (E1-29); la del SuperAdmin se cambia con `crear_superadmin`.
- Desactivar una cuenta le quita el acceso en la siguiente solicitud, aunque tenga la sesión abierta, y conserva todo lo que tiene asociado. Desactivar una universidad hace lo mismo con todas sus cuentas.

## Permisos implementados

Cubren E1 a E6, la modificación de notas con motivo y su historial (E7-01 y E7-02), la auditoría del curso (E7-03), el estado del acta (E7-04) y su cierre automático por universidad (E7-11), la solicitud de excepción, la consulta de su estado, las pendientes de la facultad y su aprobación o rechazo (E7-06 a E7-10), los anuncios del curso (E8-01 a E8-05), el historial académico (E9-01 a E9-05) y, de la Épica 10, las historias del Directorio (E10-01, E10-02, E10-03 y E10-07), del Admin de Facultad (E10-04) y del Admin de Universidad (E10-05 y E10-06).

"Sí" significa dentro del alcance del rol. La API revisa cada permiso en cada solicitud; ocultar una opción en la pantalla solo mejora la experiencia, no reemplaza esa revisión.

| Funcionalidad | SuperAdmin | Admin de Universidad | Admin de Facultad | Admin de Carrera | Profesor | Alumno | Ayudante o Corrector | Directorio |
|---|---|---|---|---|---|---|---|---|
| Iniciar y cerrar sesión (E1-01, E1-02, E1-10, E1-11, E10-01) | `/superadmin/login` | `/login` | `/login` | `/login` | `/login` | `/login` | `/login` | `/directorio/login` |
| Cambiar mi contraseña (E1-29) | — | Sí | Sí | Sí | Sí | Sí | Sí | Sí |
| Registrar, consultar, desactivar y eliminar universidades (E1-03, E1-04, E1-06) | Sí | — | — | — | — | — | — | — |
| Editar la universidad, sus roles de apoyo, su asistencia mínima y su paleta de colores (E1-05, E1-09, E7-03, E1-30) | Todas | La suya | — | — | — | — | — | — |
| Registrar y desactivar Admins de Universidad (E1-07, E1-08) | Sí | — | — | — | — | — | — | — |
| Facultades (E1-12 a E1-15) | Sí | Sí | Solo ver la suya | — | — | — | — | — |
| Registrar Admin de Facultad (E1-20) | Sí | Sí | — | — | — | — | — | — |
| Carreras (E1-16 a E1-19) | Sí | Sí | Sí | Solo ver la suya | — | — | — | — |
| Admins de Carrera (E1-21 a E1-24) | Sí | Sí | Sí | — | — | — | — | — |
| Usuarios de la universidad (E1-25 a E1-28) | Solo por la API | Sí | — | — | — | — | — | — |
| Consultar períodos académicos (E2-02) | Sí | Sí | — | Sí | — | — | — | — |
| Crear, editar, desactivar y eliminar períodos (E2-01, E2-03, E2-04) | Sí | Sí | — | — | — | — | — | — |
| Cursos y secciones: crear, consultar, editar, desactivar y eliminar (E2-05 a E2-08, E2-11 a E2-14) | Sí | — | — | Sí | — | — | — | — |
| Planta docente, asignar profesor, traspasar e inscribir alumnos (E2-09, E2-10, E2-15 a E2-17, E2-22) | — | — | — | Sí | — | — | — | — |
| Ver mis secciones y sus alumnos (E2-20, E2-21) | — | — | — | — | Sí | — | — | — |
| Asignar y quitar ayudantes y correctores (E2-18, E2-19) | — | — | — | — | Sí | — | — | — |
| Ver las secciones de apoyo (E2-18) | — | — | — | — | — | — | Sí | — |
| Proponer, editar y enviar syllabus y estructura, también redactando el syllabus (E3-01, E3-03 a E3-06, E3-11, E3-12, E3-14) | — | — | — | — | Sí | — | — | — |
| Consultar propuestas, aprobar y rechazar (E3-07 a E3-09) | Solo por la API | — | — | Sí | — | — | — | — |
| Consultar el estado de mis propuestas (E3-10) | — | — | — | — | Sí | — | — | — |
| Consultar el syllabus y el cronograma vigentes (E3-02, E3-13) | — | — | — | — | Sí | Sí | — | — |
| Ver y descargar el material de mis secciones (E4-05, E4-06) | — | — | — | — | — | Sí, de las secciones donde está inscrito | — | — |
| Subir, consultar, abrir, reemplazar y eliminar el material de la sección (E4-01 a E4-04) | — | — | — | — | Sí | — | Solo el Ayudante; si la universidad no usa roles de apoyo, solo consulta y abre | — |
| Registrar la asistencia de una clase, consultarla y corregirla, y consultar el resumen por alumno (E5-01 a E5-04) | — | — | — | — | Sí, de sus secciones | — | — | — |
| Consultar mis marcas de asistencia y mi porcentaje (E5-05, E5-06) | — | — | — | — | — | Sí, de las secciones donde está inscrito | — | — |
| Publicar un anuncio para toda la sección (E8-01) | — | — | — | — | Sí, de sus secciones habilitadas para publicar | — | — | — |
| Consultar anuncios vigentes de una sección (E8-01 y E8-02) | — | — | — | — | Sí, de sus secciones | Sí, con inscripción activa | — | — |
| Editar o retirar un anuncio (E8-03 y E8-04) | — | — | — | — | Sí, solo sus propios anuncios vigentes en secciones asignadas y habilitadas | — | — | — |
| Consultar juntos los anuncios vigentes de mis cursos (E8-05) | — | — | — | — | — | Sí, de sus inscripciones activas en su universidad con el acta abierta | — | — |
| Evaluaciones y ponderaciones: crear, consultar, editar y eliminar (E6-01 a E6-05) | — | — | — | — | Sí, de sus secciones | — | — | — |
| Ingresar notas oficiales (E6-06) | — | — | — | — | Sí, de sus secciones | — | — | — |
| Ingresar notas pendientes de validación (E6-08) | — | — | — | — | — | — | Sí, de sus secciones y si la universidad usa roles de apoyo | — |
| Consultar, aprobar y rechazar notas pendientes (E6-09 a E6-11) | — | — | — | — | Sí, de sus secciones | — | — | — |
| Consultar el libro de notas (E6-07) | — | — | — | — | Sí, de sus secciones | — | — | — |
| Consultar mis notas oficiales y mi promedio (E6-12) | — | — | — | — | — | Sí, las propias | — | — |
| Consultar mi historial académico: secciones cursadas, nota final y filtro por período (E9-01 a E9-03) | — | — | — | — | — | Sí, el propio | — | — |
| Consultar y descargar el material de las secciones que cursé, desde mi historial (E9-04, E9-05) | — | — | — | — | — | Sí, de las secciones donde está inscrito | — | — |
| Modificar una nota oficial con un motivo, con el acta abierta (E7-01) | — | — | — | — | Sí, de sus secciones | — | — | — |
| Consultar el historial de cambios de notas (E7-02) | — | — | Sí, de su facultad | — | — | — | — | — |
| Revisar una sección antes del cierre de su acta: notas, asistencia y sus historiales (E7-03) | — | — | Sí, de su facultad | — | — | — | — | — |
| Consultar el estado del acta de las secciones (E7-04) | — | — | Sí, de su facultad | — | — | — | — | — |
| Pedir una excepción para cambiar una nota oficial, con el acta cerrada, y consultar el estado de las solicitudes (E7-06, E7-07) | — | — | — | — | Sí, de sus secciones | — | — | — |
| Consultar las solicitudes de excepción pendientes (E7-08) | — | — | Sí, de su facultad | — | — | — | — | — |
| Aprobar una solicitud de excepción pendiente: la nota toma el valor propuesto (E7-09) | — | — | Sí, de su facultad | — | — | — | — | — |
| Rechazar una solicitud de excepción pendiente, con un motivo (E7-10) | — | — | Sí, de su facultad | — | — | — | — | — |
| Consultar el resumen consolidado (E10-01) | Todas | — | — | — | — | — | — | Sus universidades |
| Filtrar el resumen y los reportes por universidad (E10-02) | Todas | — | — | — | — | — | — | Sus universidades |
| Filtrar el resumen y los reportes por período (E10-03) | Todas | — | — | — | — | — | — | Sus universidades |
| Consultar el reporte de desempeño docente (E10-07) | Todas | — | — | — | — | — | — | Sus universidades |
| Consultar el reporte de notas de un curso o sección (E10-04) | — | — | Los de su facultad | — | — | — | — | — |
| Comparar el rendimiento de las facultades y sus cursos (E10-05) | La universidad que indique | Su universidad | — | — | — | — | — | — |
| Comparar el rendimiento de las carreras y sus cursos (E10-06) | La universidad que indique | Su universidad | — | — | — | — | — | — |

Lo que el SuperAdmin no hace es lo que depende de tener una carrera, una sección o una inscripción propias: "Mi carrera", la planta docente, la asignación de profesores, las inscripciones, el material, la asistencia y los anuncios de una sección y las pantallas del Profesor y del Alumno.

## Cómo se aplican

- **Rol:** `accounts.permissions.HasRole(Role.X, ...)` deja pasar a quien tenga alguno de esos roles, y siempre al SuperAdmin. `IsSuperAdmin` es para lo que es solo suyo. `organization.permissions` agrega `IsFacultyAdmin`, `IsProgramAdmin` y `CanManagePrograms`, que además exigen que la facultad o la carrera del administrador estén activas.
- **Universidad:** toda consulta pasa por `accounts.scoping.filter_by_university(queryset, user)`. Cada modelo declara en `university_field` el camino hasta su universidad (por ejemplo `'faculty__university'`). El SuperAdmin ve todo, y una cuenta sin universidad no ve nada. Para el Directorio, que ve varias a la vez, los reportes (E10) usan en su lugar `accounts.scoping.accessible_universities(user)`.
- **Alcance dentro de la universidad:** cada endpoint filtra además por la facultad del Admin de Facultad, la carrera del Admin de Carrera, las secciones del Profesor o las inscripciones del Alumno.
- **Respuestas:** un rol sin permiso recibe 403. Un recurso fuera del alcance responde 404, igual que uno que no existe, para no revelar que existe. Una operación sobre algo desactivado responde 409.
- **Pruebas:** cada endpoint se prueba al menos con el caso que funciona, un rol sin permiso y un usuario de otra universidad (riesgos R1 y R2 de la Entrega 3).

## Equivalencia con los roles de las Entregas 2 y 3

Tomada del Informe 4 (tabla 4.4). El cambio principal es el Admin de Universidad, para que cada universidad se configure sin depender del SuperAdmin.

| Rol en las Entregas 2 y 3 | Rol del producto | Funciones que asume |
|---|---|---|
| Super Usuario | SuperAdmin | Registro y desactivación de universidades y de sus administradores (E1-01 a E1-08) |
| Directorio | Directorio | Resumen consolidado y reportes (E10-01 a E10-03 y E10-07) |
| Administrativo de Facultad | Admin de Facultad | Auditoría, cierre de actas y excepciones (E7); reporte de notas por curso (E10-04) |
| Director de Carrera | Admin de Carrera | Planta docente (E2-09 y E2-10) |
| Coordinador de Carrera | Admin de Carrera | Cursos, secciones y asignación de profesores (E2-05, E2-11 y E2-15); aprobación del syllabus y la estructura (E3-07 a E3-09) |
| (nuevo) | Admin de Universidad | Configuración de la universidad, períodos y usuarios (E1 y E2-01 a E2-04); rendimiento por facultad y por carrera (E10-05 y E10-06) |
| Profesor, Ayudante, Corrector y Alumno | Los mismos | Sin cambios de rol |

La Entrega 3 decía que el ayudante no ingresa calificaciones. El Informe 4 retomó lo relevado en la Entrega 2: el ayudante y el corrector ingresan notas, que quedan pendientes hasta que el profesor las aprueba o rechaza (E6-08 a E6-11).
