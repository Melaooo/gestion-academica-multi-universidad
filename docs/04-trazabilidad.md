# Trazabilidad: historias, pantallas, API y pull requests

Este documento permite comprobar en ambos sentidos que la documentación y la aplicación coinciden:

1. [Cada historia tiene su pantalla, su API y su PR](#de-historia-a-implementación).
2. [Cada pantalla de la aplicación pertenece a una historia](#de-pantalla-a-historia).
3. [Lo que la aplicación hace sin una tarjeta propia está identificado](#funcionalidades-sin-tarjeta-propia).

Repositorio: <https://github.com/Reth01/berline-grupo04> (los PR se citan por número). Tablero: <https://trello.com/b/GQfuPWYo/proyecto-berline>. Las rutas de la API van sin el prefijo `/api/`.

## De historia a implementación

### Épica 1

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E1-01 Iniciar sesión como SuperAdmin | `/superadmin/login`, `/superadmin` | `POST accounts/superadmin/login/`, `GET accounts/session/` | #2, #3, #29 | Terminado |
| E1-02 Cerrar sesión como SuperAdmin | área SuperAdmin | `POST accounts/superadmin/logout/` | #3, #29 | Terminado |
| E1-03 Registrar universidad | `/superadmin/universidades/nueva` | `POST institutions/universities/` | #5, #29 | Terminado |
| E1-04 Consultar universidades | `/superadmin/universidades` | `GET institutions/universities/` | #5, #29 | Terminado |
| E1-05 Editar mi universidad | `/mi-universidad`, `/superadmin/universidades/<id>/editar` | `GET`, `PATCH institutions/universities/<id>/` | #8, #29 | Terminado |
| E1-06 Eliminar universidad | `/superadmin/universidades` | `POST institutions/universities/<id>/deactivate/`, `.../activate/`, `DELETE institutions/universities/<id>/` | #5, #6, #29 | Terminado |
| E1-07 Registrar Admin de Universidad | `/superadmin/universidades/<id>/administradores/nuevo` | `POST institutions/universities/<id>/admins/` | #6, #29 | Terminado |
| E1-08 Desactivar Admin de Universidad | `/superadmin/universidades/<id>` | `GET .../admins/`, `POST .../admins/<user_id>/deactivate/`, `.../activate/`, `DELETE .../admins/<user_id>/` | #6, #29 | Terminado |
| E1-09 Configurar roles de apoyo | `/mi-universidad` | `PATCH institutions/universities/<id>/` | #8 | Terminado |
| E1-10 Iniciar sesión institucional | `/login`, `/inicio` | `POST accounts/login/`, `GET accounts/session/` | #7 | Terminado |
| E1-11 Cerrar sesión institucional | `/inicio` | `POST accounts/logout/` | #7 | Terminado |
| E1-12 Crear facultad | `/facultades/nueva` | `POST organization/faculties/` | #9 | Terminado |
| E1-13 Consultar facultades | `/facultades`, `/facultades/<id>` | `GET organization/faculties/`, `GET organization/faculties/<id>/` | #9 | Terminado |
| E1-14 Editar facultad | `/facultades/<id>/editar` | `PATCH organization/faculties/<id>/` | #9 | Terminado |
| E1-15 Eliminar facultad | `/facultades` | `POST organization/faculties/<id>/deactivate/`, `.../activate/`, `DELETE organization/faculties/<id>/` | #9 | Terminado |
| E1-16 Crear carrera | `/facultades/<id>/carreras/nueva` | `POST organization/programs/` | #16 | Terminado |
| E1-17 Consultar carreras | `/mi-facultad`, `/facultades/<id>`, `/facultades/<id>/carreras/<programId>` | `GET organization/programs/`, `GET organization/my-faculty/` | #16 | Terminado |
| E1-18 Editar carrera | `/facultades/<id>/carreras/<programId>/editar` | `PATCH organization/programs/<id>/` | #16 | Terminado |
| E1-19 Eliminar carrera | `/mi-facultad`, `/facultades/<id>` | `POST organization/programs/<id>/deactivate/`, `.../activate/`, `DELETE organization/programs/<id>/` | #16 | Terminado |
| E1-20 Registrar Admin de Facultad | `/facultades/<id>/administradores/nuevo`, `/mi-facultad` | `POST organization/faculties/<id>/admins/`, `GET organization/my-faculty/` | #11 | Terminado |
| E1-21 Registrar Admin de Carrera | `/facultades/<id>/carreras/<programId>/administradores/nuevo`, `/mi-carrera` | `POST organization/programs/<id>/admins/`, `GET organization/my-program/` | #20 | Terminado |
| E1-22 Consultar Admins de Carrera | `/mi-facultad`, `/facultades/<id>` | `GET organization/program-admins/`, `GET organization/program-admins/<id>/` | #20 | Terminado |
| E1-23 Editar Admin de Carrera | `/facultades/<id>/administradores-carrera/<adminId>/editar` | `PATCH organization/program-admins/<id>/` | #22 | Terminado |
| E1-24 Desactivar Admin de Carrera | `/mi-facultad`, `/facultades/<id>` | `POST organization/program-admins/<id>/deactivate/`, `.../activate/` | #23 | Terminado |
| E1-25 Registrar usuario de universidad | `/usuarios/nuevo` | `POST users/` | #12 | Terminado |
| E1-26 Consultar usuarios de universidad | `/usuarios` | `GET users/`, `GET users/<id>/` | #19 | Terminado |
| E1-27 Editar usuario de universidad | `/usuarios/<id>/editar` | `PATCH users/<id>/` | #19 | Terminado |
| E1-28 Desactivar usuario de universidad | `/usuarios` | `POST users/<id>/deactivate/`, `.../activate/` | #19 | Terminado |
| E1-29 Cambiar mi contraseña | `/mi-cuenta/contrasena`, `/inicio` | `POST accounts/password/` | #64, #103 | Terminado |
| E1-30 Configurar paleta de colores institucional | `/mi-universidad`, `/superadmin/universidades/nueva`, `/superadmin/universidades/<id>/editar` | `PATCH institutions/universities/<id>/`, `POST institutions/universities/`, `GET accounts/session/` | #99 | Terminado |
| E1-31 Administrar cuentas del Directorio | `/superadmin/directorio`, `/superadmin/directorio/nuevo`, `/superadmin/directorio/<id>/editar` | `GET`, `POST accounts/directorio/`, `GET`, `PATCH accounts/directorio/<id>/`, `POST accounts/directorio/<id>/deactivate/`, `.../activate/` | #110 | Terminado |

### Épica 2

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E2-01 Crear período académico | `/periodos/nuevo` | `POST academics/periods/` | #25 | Terminado |
| E2-02 Consultar períodos académicos | `/periodos` | `GET academics/periods/` | #25 | Terminado |
| E2-03 Editar período académico | `/periodos/<id>/editar` | `GET`, `PATCH academics/periods/<id>/` | #25 | Terminado |
| E2-04 Eliminar período académico | `/periodos` | `POST academics/periods/<id>/deactivate/`, `.../activate/`, `DELETE academics/periods/<id>/` | #25 | Terminado |
| E2-05 Crear curso | `/cursos/nuevo` | `POST academics/courses/` | #10, #27 | Terminado |
| E2-06 Consultar cursos | `/cursos`, `/cursos/<id>` | `GET academics/courses/`, `GET academics/courses/<id>/` | #30 | Terminado |
| E2-07 Editar curso | `/cursos/<id>/editar` | `PATCH academics/courses/<id>/` | #50 | Terminado |
| E2-08 Eliminar curso | `/cursos/<id>` | `POST academics/courses/<id>/deactivate/`, `.../activate/`, `DELETE academics/courses/<id>/` | #52 | Terminado |
| E2-09 Agregar profesor a planta docente | `/mi-carrera` | `GET`, `POST academics/my-program/staff/`, `GET .../staff/candidates/` | #31 | Terminado |
| E2-10 Quitar profesor de planta docente | `/mi-carrera` | `DELETE academics/my-program/staff/<id>/` | #31 | Terminado |
| E2-11 Crear sección | `/cursos/nuevo`, `/cursos/<id>` | `POST academics/courses/` (secciones iniciales), `POST academics/sections/` | #27, #36, #53 | Terminado |
| E2-12 Consultar secciones de la carrera | `/secciones` | `GET academics/sections/` | #41 | Terminado |
| E2-13 Editar sección | `/cursos/<id>` | `PATCH academics/sections/<id>/` | #53 | Terminado |
| E2-14 Eliminar sección | `/cursos/<id>` | `POST academics/sections/<id>/deactivate/`, `.../activate/`, `DELETE academics/sections/<id>/` | #56 | Terminado |
| E2-15 Asignar profesor a sección | `/secciones` | `PUT academics/sections/<id>/professor/` | #34, #48 | Terminado |
| E2-16 Inscribir alumno en sección | `/secciones`, `/secciones/<id>/alumnos` | `GET`, `POST academics/sections/<id>/students/`, `GET .../students/candidates/` | #39, #55 | Terminado |
| E2-17 Desinscribir alumno de sección | `/secciones/<id>/alumnos` | `DELETE academics/sections/<id>/students/<id>/` | #55 | Terminado |
| E2-18 Asignar ayudante o corrector | `/mis-secciones/<id>/apoyo`, `/secciones-de-apoyo` | `GET`, `POST academics/my-sections/<id>/support/`, `GET academics/my-support-sections/` | #46 | Terminado |
| E2-19 Quitar ayudante o corrector | `/mis-secciones/<id>/apoyo` | `DELETE academics/my-sections/<id>/support/<id>/` | #46 | Terminado |
| E2-20 Ver mis secciones | `/mis-secciones` | `GET academics/my-sections/` | #46 | Terminado |
| E2-21 Ver alumnos de la sección | `/mis-secciones/<id>/alumnos` | `GET academics/my-sections/<id>/students/` | #46 | Terminado |
| E2-22 Traspasar sección a otro profesor | `/cursos/<id>` | `POST academics/sections/<id>/transfer/` | #47, #103 | Terminado |

### Épica 3

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E3-01 Crear syllabus de curso | `/mis-cursos/<sectionId>/syllabus` | `POST syllabus/courses/<id>/syllabi/`, `PUT syllabus/syllabi/<id>/` | #33, #49 | Terminado |
| E3-02 Consultar syllabus vigente | `/mis-cursos/<sectionId>/syllabus` | `GET syllabus/courses/<id>/current-syllabus/`, `GET syllabus/syllabi/<id>/file/` | #33, #49 | Terminado |
| E3-03 Editar syllabus propuesto | `/mis-cursos/<sectionId>/syllabus` | `PUT syllabus/syllabi/<id>/` | #33, #49 | Terminado |
| E3-04 Crear propuesta de estructura | `/mis-cursos/<sectionId>/cronograma` | `POST syllabus/sections/<id>/structures/`, `PUT syllabus/structures/<id>/` | #28, #32 | Terminado |
| E3-05 Editar propuesta de estructura | `/mis-cursos/<sectionId>/cronograma` | `PUT syllabus/structures/<id>/` | #28, #32 | Terminado |
| E3-06 Enviar propuesta a revisión | `/mis-cursos/<sectionId>/syllabus`, `/mis-cursos/<sectionId>/cronograma` | `POST syllabus/syllabi/<id>/submit/`, `POST syllabus/structures/<id>/submit/` | #28, #32, #33, #49 | Terminado |
| E3-07 Consultar propuestas pendientes | `/coordinacion/por-aprobar` | `GET syllabus/syllabi/`, `GET syllabus/structures/`, `GET` del detalle de cada una | #35, #38, #42, #49 | Terminado |
| E3-08 Aprobar propuesta | `/coordinacion/por-aprobar`, `/coordinacion/cronogramas/<id>` | `POST syllabus/syllabi/<id>/approve/`, `POST syllabus/structures/<id>/approve/` | #35, #38, #42, #49 | Terminado |
| E3-09 Rechazar propuesta | `/coordinacion/por-aprobar`, `/coordinacion/cronogramas/<id>` | `POST syllabus/syllabi/<id>/reject/`, `POST syllabus/structures/<id>/reject/` | #35, #38, #42, #49 | Terminado |
| E3-10 Consultar estado de propuesta | `/mis-cursos` y sus pantallas de syllabus y cronograma | `GET syllabus/my-courses/`, `GET syllabus/my-sections/`, `GET syllabus/syllabi/<id>/`, `GET syllabus/structures/<id>/` | #28, #32, #33, #49 | Terminado |
| E3-11 Corregir propuesta rechazada | `/mis-cursos/<sectionId>/syllabus`, `/mis-cursos/<sectionId>/cronograma` | `PUT` y `submit` de E3-03, E3-05 y E3-06 | #28, #32, #33, #49 | Terminado |
| E3-12 Solicitar cambio al syllabus autorizado | `/mis-cursos/<sectionId>/syllabus` | `POST syllabus/courses/<id>/syllabi/`, `PUT syllabus/syllabi/<id>/` (motivo del cambio) | #33, #38, #49 | Terminado |
| E3-13 Consultar syllabus y cronograma | `/mis-cursos`, `/mis-cursos/<sectionId>/syllabus`, `/mis-cursos/<sectionId>/cronograma` | `GET syllabus/my-courses/`, `GET syllabus/courses/<id>/current-syllabus/`, `GET syllabus/syllabi/<id>/file/`, `GET syllabus/sections/<id>/current-structure/` | #40, #54 | Terminado |
| E3-14 Redactar syllabus manualmente | `/mis-cursos/<sectionId>/syllabus`, `/coordinacion/por-aprobar` | `PUT syllabus/syllabi/<id>/` (campo `content`), `submit`, `GET syllabus/syllabi/<id>/`, `GET syllabus/courses/<id>/current-syllabus/` | #99 | Terminado |

### Épica 4

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E4-01 Subir material | `/mis-cursos/<sectionId>/material`, `/secciones-de-apoyo/<sectionId>/material` | `POST materials/sections/<id>/` | #68 | Terminado |
| E4-02 Consultar material publicado | `/mis-cursos/<sectionId>/material`, `/secciones-de-apoyo/<sectionId>/material` | `GET materials/sections/<id>/`, `GET materials/<id>/file/` | #68 | Terminado |
| E4-03 Reemplazar material | `/mis-cursos/<sectionId>/material`, `/secciones-de-apoyo/<sectionId>/material` | `PUT materials/<id>/` | #70 | Terminado |
| E4-04 Eliminar material | `/mis-cursos/<sectionId>/material`, `/secciones-de-apoyo/<sectionId>/material` | `DELETE materials/<id>/` | #70 | Terminado |
| E4-05 Ver material del curso | `/mis-cursos/<sectionId>/material` | `GET materials/sections/<id>/` | #71 | Terminado |
| E4-06 Descargar material | `/mis-cursos/<sectionId>/material` | `GET materials/<id>/file/` | #71 | Terminado |

### Épica 5

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E5-01 Registrar asistencia | `/mis-cursos/<sectionId>/asistencia/nueva` | `POST attendance/sections/<id>/` | #73 | Terminado |
| E5-02 Consultar asistencia por clase | `/mis-cursos/<sectionId>/asistencia`, `/mis-cursos/<sectionId>/asistencia/<classId>` | `GET attendance/sections/<id>/`, `GET attendance/classes/<id>/` | #73 | Terminado |
| E5-03 Corregir asistencia | `/mis-cursos/<sectionId>/asistencia/<classId>` | `PUT attendance/classes/<id>/` | #74 | Terminado |
| E5-04 Consultar asistencia consolidada | `/mis-cursos/<sectionId>/asistencia/resumen` | `GET attendance/sections/<id>/summary/` | #74 | Terminado |
| E5-05 Consultar mi asistencia | `/mis-cursos/<sectionId>/asistencia` | `GET attendance/sections/<id>/` | #75 | Terminado |
| E5-06 Consultar porcentaje de asistencia | `/mis-cursos/<sectionId>/asistencia` | `GET attendance/sections/<id>/` | #75 | Terminado |

### Épica 6

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E6-01 Crear evaluación | `/mis-secciones/<id>/evaluaciones` | `POST grades/my-sections/<id>/evaluations/` | #65 | Terminado |
| E6-02 Consultar evaluaciones | `/mis-secciones/<id>/evaluaciones` | `GET grades/my-sections/<id>/evaluations/` | #65 | Terminado |
| E6-03 Editar evaluación | `/mis-secciones/<id>/evaluaciones` | `PATCH grades/my-sections/<id>/evaluations/<id>/` | #65 | Terminado |
| E6-04 Eliminar evaluación | `/mis-secciones/<id>/evaluaciones` | `DELETE grades/my-sections/<id>/evaluations/<id>/` | #65 | Terminado |
| E6-05 Definir ponderaciones | `/mis-secciones/<id>/evaluaciones` | `PUT grades/my-sections/<id>/weights/` | #65 | Terminado |
| E6-06 Ingresar notas como profesor | `/mis-secciones/<id>/evaluaciones/<id>/notas` | `GET`, `PUT grades/my-sections/<id>/evaluations/<id>/grades/` | #66 | Terminado |
| E6-07 Consultar libro de notas | `/mis-secciones/<id>/libro-de-notas` | `GET grades/my-sections/<id>/gradebook/` | #67 | Terminado |
| E6-08 Ingresar notas como ayudante o corrector | `/secciones-de-apoyo/<id>/notas` | `GET grades/my-support-sections/<id>/grades/`, `PUT .../evaluations/<id>/grades/` | #66, #104 | Terminado |
| E6-09 Consultar notas pendientes | `/mis-secciones/<id>/notas-pendientes` | `GET grades/my-sections/<id>/pending-grades/` | #66 | Terminado |
| E6-10 Aprobar notas pendientes | `/mis-secciones/<id>/notas-pendientes` | `POST grades/my-sections/<id>/pending-grades/<id>/approve/` | #66 | Terminado |
| E6-11 Rechazar notas pendientes | `/mis-secciones/<id>/notas-pendientes` | `POST grades/my-sections/<id>/pending-grades/<id>/reject/` | #66 | Terminado |
| E6-12 Consultar mis notas | `/mis-notas` | `GET grades/my-grades/` | #67 | Terminado |

### Épica 7

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E7-01 Modificar nota con justificación | `/mis-secciones/<id>/evaluaciones/<id>/notas` | `reason` en cada nota de `PUT grades/my-sections/<id>/evaluations/<id>/grades/` | #80 | Terminado |
| E7-02 Consultar historial de cambios | `/auditoria`, `/auditoria/<id>` | `GET grades/records/`, `GET grades/records/<id>/changes/` | #80 | Terminado |
| E7-03 Auditar curso antes del cierre | `/auditoria/<id>` | `GET grades/records/<id>/audit/` | #95 | Terminado |
| E7-04 Consultar estado del acta | `/actas` | `GET grades/records/` | #79 | Terminado |
| E7-05 Cerrar acta | Aviso en las pantallas de notas | 409 en los cambios de `grades/` con el acta cerrada | #79 | Terminado |
| E7-06 Solicitar excepción | `/mis-secciones/<id>/excepciones` | `GET exceptions/my-sections/<id>/grades/`, `POST exceptions/my-sections/<id>/requests/` | #81 | Terminado |
| E7-07 Consultar estado de excepción | `/mis-secciones/<id>/excepciones` | `GET exceptions/my-sections/<id>/requests/` | #82 | Terminado |
| E7-08 Consultar excepciones pendientes | `/excepciones` | `GET exceptions/my-faculty/requests/` | #89 | Terminado |
| E7-09 Aprobar excepción | `/excepciones` | `POST exceptions/my-faculty/requests/<id>/approve/` | #93 | Terminado |
| E7-10 Rechazar excepción | `/excepciones` | `POST exceptions/my-faculty/requests/<id>/reject/` | #92 | Terminado |
| E7-11 [CC] Aplicar cierre automático de notas por universidad | `/periodos` (columna «Actas») | `grades_closed` en `GET academics/periods/` | #98 | Terminado |

### Épica 8

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E8-01 Publicar anuncio | `/mis-cursos/<sectionId>/anuncios` | `POST announcements/sections/<id>/`; `GET announcements/sections/<id>/` para el alumno inscrito | #90 | Terminado |
| E8-02 Consultar anuncios publicados | `/mis-cursos/<sectionId>/anuncios` | `GET announcements/sections/<id>/` | #90 | Terminado |
| E8-03 Editar anuncio | Editar en `/mis-cursos/<sectionId>/anuncios` | `PATCH announcements/<id>/` | #91 | Terminado |
| E8-04 Eliminar anuncio | Eliminar en `/mis-cursos/<sectionId>/anuncios` | `DELETE announcements/<id>/` | #91 | Terminado |
| E8-05 Ver anuncios | `/mis-anuncios` | `GET announcements/my-announcements/` | #94 | Terminado |

### Épica 9

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E9-01 Consultar secciones cursadas | `/mi-historial` | `GET academics/my-history/` | #83 | Terminado |
| E9-02 Consultar nota final histórica | `/mi-historial` | `GET academics/my-history/` (`final_average`, `passed`) | #87 | Terminado |
| E9-03 Filtrar historial por período | `/mi-historial` | `GET academics/my-history/` (el filtro es de la pantalla) | #84 | Terminado |
| E9-04 Consultar material anterior | `/mi-historial/<id>/material` | `GET materials/sections/<id>/` | #88 | Terminado |
| E9-05 Descargar material anterior | `/mi-historial/<id>/material` | `GET materials/<id>/file/` | #88 | Terminado |

### Épica 10

| Historia | Pantalla | API | PR | Tablero |
|---|---|---|---|---|
| E10-01 Consultar resumen consolidado | `/directorio/login`, `/directorio` | `POST accounts/directorio/login/`, `GET accounts/session/`, `GET reports/summary/` | #76 | Terminado |
| E10-02 Filtrar métricas por universidad | `/directorio`, `/directorio/profesores` | `GET reports/universities/`, `?university=` en `GET reports/summary/` y `GET reports/professors/` | #76 | Terminado |
| E10-03 Filtrar métricas por período | `/directorio`, `/directorio/profesores` | `GET reports/periods/`, `?period=` en `GET reports/summary/` y `GET reports/professors/` | #76 | Terminado |
| E10-04 Reporte de notas por curso | `/reportes/notas`, `/reportes/notas/cursos/<id>`, `/reportes/notas/cursos/<id>/secciones/<id>` | `GET reports/faculty/courses/`, `GET reports/faculty/periods/`, `GET reports/faculty/courses/<id>/grade-report/`, `GET reports/faculty/sections/<id>/grade-report/` | #77, #86 | Terminado |
| E10-05 Reporte de rendimiento por facultad | `/reportes/rendimiento`, `/reportes/rendimiento/facultades/<id>` | `GET reports/university/periods/`, `GET reports/university/faculties/performance/`, `GET reports/university/faculties/<id>/courses/performance/` | #78, #86 | Terminado |
| E10-06 Reporte de rendimiento por carrera | `/reportes/carreras`, `/reportes/carreras/<id>` | `GET reports/university/periods/`, `GET reports/university/programs/performance/`, `GET reports/university/programs/<id>/courses/performance/` | #85, #86 | Terminado |
| E10-07 Reporte de desempeño docente | `/directorio/profesores` | `GET reports/professors/` | #76 | Terminado |

PR técnicos que no corresponden a una historia: #1 (esqueleto del proyecto), #4 (CI con GitHub Actions, registrado en E1-03), #10 (modelos de períodos, cursos y secciones), #18 (corrección de los datos de prueba), #29 (diseño del área SuperAdmin), #37 (hasher rápido para las pruebas), #57 (despliegue en Render), #58 (informes de las entregas en `docs/`), #59 (rediseño del frontend según el sistema de diseño del Figma), #60 (documentación de la Entrega 5), #62 (proceso de la segunda iteración), #63 (actualización de Vite, Vitest y undici), #69 (ampliación de los datos de prueba y su carga automática), #72 (prueba de «Mi facultad»), #86 (selectores de período y de universidad de los reportes, citado también en E10-04 a E10-06), #96 (cierre de la Épica 8 en la documentación), #97 (prueba de los anuncios del alumno), #101 (datos de prueba de E3 a E10 y corrección de las excepciones resueltas por cuentas sin perfil), #102 (medición de la cobertura de las pruebas, con mínimos en el CI, y más pruebas del frontend), #103 (documentación de la segunda iteración, prueba del traspaso de las notas y cambio de contraseña del Directorio, citado también en E1-29 y E2-22), #104 (vencimiento de la sesión tras 15 minutos sin actividad, que pedía la Entrega 3 en la sección 4.2, manual de acceso y enlace «Notas» del panel del ayudante y el corrector, citado también en E6-08), #105 (cierre de la segunda iteración en el README, promesas de los journeys de la Entrega 2 sin historia y prueba intermitente de la sesión vencida), #107 (prueba de la asistencia de una clase), #108 (pruebas inestables del título de las fichas de facultad y de carrera, y foco del editor del cronograma), #110 (producción vacía con `DJANGO_EMPTY_DATABASE` y manual de acceso para poblarla desde cero, citado también en E1-31) y #112 (documentación de la Entrega 7: la historia E1-31, la marca de los casos de uso nuevos, las correcciones del manual de acceso y el registro en Trello de las funcionalidades sin tarjeta propia).

El #59 cambió todas las pantallas de las tablas anteriores, con el mismo marco y los mismos componentes, sin cambiar la API ni las rutas.

## De pantalla a historia

Todas las rutas del frontend, tomadas de los `routes.jsx` de cada feature. La columna "Quién" es el rol que la usa; el SuperAdmin también entra donde se indica.

| Ruta | Quién | Historias |
|---|---|---|
| `/` | todos | E1-01, E1-10 (lleva a `/superadmin`, `/inicio` o `/login`) |
| `/login` | usuario institucional | E1-10 |
| `/inicio` (panel) | usuario institucional | E1-10, E1-11, E1-29 |
| `/mi-cuenta/contrasena` | usuario institucional y Directorio | E1-29 |
| `/mi-universidad` | Admin de Universidad | E1-05, E1-09, E1-30 |
| `/superadmin/login` | SuperAdmin | E1-01 |
| `/superadmin` (panel) | SuperAdmin | E1-01, E1-02, E1-04 |
| `/superadmin/universidades` | SuperAdmin | E1-04, E1-06 |
| `/superadmin/universidades/nueva` | SuperAdmin | E1-03, E1-30 |
| `/superadmin/universidades/<id>` | SuperAdmin | E1-08 |
| `/superadmin/universidades/<id>/editar` | SuperAdmin | E1-05, E1-30 |
| `/superadmin/universidades/<id>/administradores/nuevo` | SuperAdmin | E1-07 |
| `/superadmin/directorio` | SuperAdmin | E1-31 |
| `/superadmin/directorio/nuevo` | SuperAdmin | E1-31 |
| `/superadmin/directorio/<id>/editar` | SuperAdmin | E1-31 |
| `/facultades` | Admin de Universidad y SuperAdmin | E1-13, E1-15 |
| `/facultades/nueva` | Admin de Universidad y SuperAdmin | E1-12 |
| `/facultades/<id>` | Admin de Universidad y SuperAdmin | E1-13, E1-17, E1-22 |
| `/facultades/<id>/editar` | Admin de Universidad y SuperAdmin | E1-14 |
| `/facultades/<id>/administradores/nuevo` | Admin de Universidad y SuperAdmin | E1-20 |
| `/mi-facultad` | Admin de Facultad | E1-17, E1-19, E1-20, E1-22, E1-24 |
| `/facultades/<id>/carreras/nueva` | Admin de Facultad, Admin de Universidad y SuperAdmin | E1-16 |
| `/facultades/<id>/carreras/<programId>` | Admin de Facultad, Admin de Universidad y SuperAdmin | E1-17, E1-21 |
| `/facultades/<id>/carreras/<programId>/editar` | Admin de Facultad, Admin de Universidad y SuperAdmin | E1-18 |
| `/facultades/<id>/carreras/<programId>/administradores/nuevo` | Admin de Facultad, Admin de Universidad y SuperAdmin | E1-21 |
| `/facultades/<id>/administradores-carrera/<adminId>/editar` | Admin de Facultad, Admin de Universidad y SuperAdmin | E1-23 |
| `/mi-carrera` | Admin de Carrera | E1-21, E2-09, E2-10 |
| `/usuarios` | Admin de Universidad | E1-26, E1-28 |
| `/usuarios/nuevo` | Admin de Universidad | E1-25 |
| `/usuarios/<id>/editar` | Admin de Universidad | E1-27 |
| `/periodos` | Admin de Universidad y SuperAdmin | E2-02, E2-04, E7-11 |
| `/periodos/nuevo` | Admin de Universidad y SuperAdmin | E2-01 |
| `/periodos/<id>/editar` | Admin de Universidad y SuperAdmin | E2-03 |
| `/cursos` | Admin de Carrera y SuperAdmin | E2-06 |
| `/cursos/nuevo` | Admin de Carrera y SuperAdmin | E2-05, E2-11 |
| `/cursos/<id>` | Admin de Carrera y SuperAdmin | E2-06, E2-08, E2-11, E2-13, E2-14, E2-22 |
| `/cursos/<id>/editar` | Admin de Carrera y SuperAdmin | E2-07 |
| `/secciones` | Admin de Carrera y SuperAdmin | E2-12, E2-15, E2-16 |
| `/secciones/<id>/alumnos` | Admin de Carrera | E2-16, E2-17 |
| `/mis-secciones` | Profesor | E2-20 |
| `/mis-secciones/<id>/alumnos` | Profesor | E2-21 |
| `/mis-secciones/<id>/apoyo` | Profesor | E2-18, E2-19, E1-09 |
| `/secciones-de-apoyo` | Ayudante y Corrector | E2-18 |
| `/secciones-de-apoyo/<id>/notas` | Ayudante y Corrector | E6-08 |
| `/secciones-de-apoyo/<sectionId>/material` | Ayudante | E4-01, E4-02, E4-03, E4-04 |
| `/mis-secciones/<id>/evaluaciones` | Profesor | E6-01, E6-02, E6-03, E6-04, E6-05 |
| `/mis-secciones/<id>/evaluaciones/<id>/notas` | Profesor | E6-06 |
| `/mis-secciones/<id>/libro-de-notas` | Profesor | E6-07 |
| `/mis-secciones/<id>/notas-pendientes` | Profesor | E6-09, E6-10, E6-11 |
| `/mis-secciones/<id>/excepciones` | Profesor | E7-06, E7-07 |
| `/mis-notas` | Alumno | E6-12 |
| `/mi-historial` | Alumno | E9-01, E9-02, E9-03 |
| `/mi-historial/<id>/material` | Alumno | E9-04, E9-05 |
| `/actas` | Admin de Facultad | E7-04 |
| `/excepciones` | Admin de Facultad | E7-08, E7-09, E7-10 |
| `/auditoria`, `/auditoria/<id>` | Admin de Facultad | E7-02, E7-03 |
| `/mis-cursos` | Profesor y Alumno | E3-10, E3-13 |
| `/mis-cursos/<sectionId>/syllabus` | Profesor y Alumno | E3-01, E3-02, E3-03, E3-06, E3-10, E3-11, E3-12, E3-13, E3-14 |
| `/mis-cursos/<sectionId>/cronograma` | Profesor y Alumno | E3-04, E3-05, E3-06, E3-10, E3-11, E3-13 |
| `/mis-cursos/<sectionId>/material` | Profesor y Alumno | E4-01, E4-02, E4-03, E4-04, E4-05, E4-06 |
| `/mis-cursos/<sectionId>/asistencia` | Profesor y Alumno | E5-02, E5-04, E5-05, E5-06 |
| `/mis-cursos/<sectionId>/asistencia/nueva` | Profesor | E5-01 |
| `/mis-cursos/<sectionId>/asistencia/resumen` | Profesor | E5-04 |
| `/mis-cursos/<sectionId>/asistencia/<classId>` | Profesor | E5-01, E5-02, E5-03 |
| `/mis-cursos/<sectionId>/anuncios` | Profesor asignado; alumno con inscripción activa (solo lectura) | E8-01 a E8-04 |
| `/mis-anuncios` | Alumno (solo lectura, secciones con inscripción activa y acta abierta) | E8-05 |
| `/coordinacion/por-aprobar` | Admin de Carrera | E3-07, E3-08, E3-09 |
| `/coordinacion/cronogramas/<id>` | Admin de Carrera | E3-07, E3-08, E3-09 |
| `/directorio/login` | Directorio | E10-01 |
| `/directorio` (índice, resumen consolidado) | Directorio | E10-01, E10-02, E10-03 |
| `/directorio/profesores` | Directorio | E10-02, E10-03, E10-07 |
| `/reportes/notas` | Admin de Facultad | E10-04 |
| `/reportes/notas/cursos/<id>` | Admin de Facultad | E10-04 |
| `/reportes/notas/cursos/<id>/secciones/<id>` | Admin de Facultad | E10-04 |
| `/reportes/rendimiento` | Admin de Universidad, SuperAdmin | E10-05 |
| `/reportes/rendimiento/facultades/<id>` | Admin de Universidad, SuperAdmin | E10-05 |
| `/reportes/carreras` | Admin de Universidad, SuperAdmin | E10-06 |
| `/reportes/carreras/<id>` | Admin de Universidad, SuperAdmin | E10-06 |

Rutas técnicas, sin pantalla de usuario: `/api/health/` (lo usa Render para saber si el servicio está arriba), `/api/accounts/session/` (estado de la sesión y cookie CSRF, que usan E1-01, E1-10 y E10-01) y `/admin/` (admin de Django, solo para desarrollo; hoy es la única forma de otorgarle acceso a un Directorio).

## Funcionalidades sin tarjeta propia

Lo que la aplicación hace además de lo que piden las historias. Cada una está documentada en la ficha de su historia en [03-casos-de-uso.md](03-casos-de-uso.md), bajo "Agregado en la implementación". La última columna indica si ya tiene registro en el tablero.

| Funcionalidad | Documentada en | Registro en Trello |
|---|---|---|
| Modelo de usuarios y roles, y comando `crear_superadmin` | E1-01 | Comentario en E1-01 |
| El SuperAdmin ve y opera en todas las universidades: facultades, carreras, períodos, cursos, secciones y usuarios | E1-03, [02-roles-y-permisos.md](02-roles-y-permisos.md) | Comentario en E1-03 |
| El SuperAdmin edita una universidad | E1-05 | Comentario en E1-05 |
| Reactivar una universidad | E1-06 | Comentario en E1-06 |
| Reactivar un Admin de Universidad | E1-08 | Comentario en E1-08 |
| Eliminar un Admin de Universidad desactivado | E1-08 | Comentario en E1-08 |
| Reactivar una facultad | E1-15 | Comentario en E1-15 |
| El Admin de Universidad también administra carreras y sus Admins de Carrera (las historias nombran al Admin de Facultad) | E1-16 a E1-24, [02-roles-y-permisos.md](02-roles-y-permisos.md) | Comentario en E1-16 |
| Reactivar una carrera | E1-19 | Comentario en E1-19 |
| Reactivar un Admin de Carrera | E1-24 | Comentario en E1-24 |
| Reactivar un usuario de universidad | E1-28 | Comentario en E1-28 |
| Al cambiar la contraseña se cierran las demás sesiones de la cuenta | E1-29 | Comentario en E1-29 |
| Reactivar un período académico | E2-04 | Comentario en E2-04 |
| Reactivar un curso | E2-08 | Comentario en E2-08 |
| Reactivar una sección | E2-14 | Comentario en E2-14 |
| "Secciones de apoyo": el ayudante o corrector ve las secciones donde fue asignado | E2-18 | Comentario en E2-18 |
| Ver el PDF del syllabus (es la forma de consultarlo) | E3-02, E3-13 | Comentario en E3-02 |
| Descargar como PDF el syllabus redactado, con la impresión del navegador | E3-14 | Pedido junto con la tarjeta |
| Contadores del panel del SuperAdmin: universidades activas y desactivadas | E1-01 | Comentario en E1-01 |
| Contadores del panel de cada rol institucional | E1-10 | Comentario en E1-10 |
| Búsqueda y filtros en las listas | Las historias de consulta (E1-04, E1-13, E1-17, E1-26, E2-02, E2-06, E2-12) | Comentario en E1-04 |
| "Revisión automática" de una propuesta: PDF adjunto, unidades, actividades y fechas dentro del período | E3-07 | Comentario en E3-07 |
| El ayudante sube, consulta, reemplaza y elimina el material de su sección (subir, reemplazar y eliminar, solo si la universidad usa roles de apoyo) | E4-01 a E4-04 | Comentario en E4-01 |
| Registro de lo que se hace con el material, sin pantalla | E4-01, E4-03, E4-04 | Comentario en E4-01 |
| Abrir o descargar el material como profesor o ayudante (el mismo endpoint del alumno en E4-06) | E4-02 | Comentario en E4-02 |
| La API dice en `viewer` cómo entra cada cuenta a la sección, para que una cuenta con varios roles vea en cada una lo que le corresponde | E4-05 | Comentario en E4-05 |
| Quién registró cada clase y cuándo | E5-01, E5-02 | Comentario en E5-01 |
| Totales de cada clase en la lista: presentes, ausentes, justificados y sin marca | E5-02 | Comentario en E5-02 |
| Registro de las correcciones de asistencia, sin pantalla | E5-03 | Comentario en E5-03 |
| El alumno ve cuándo el profesor corrigió su marca | E5-05 | Comentario en E5-05 |
| El alumno ve sus presentes, ausentes y justificados además de su porcentaje | E5-06 | Comentario en E5-06 |
| Login y logout propios del Directorio: no tiene universidad, así que no puede usar `/login` ni `/superadmin/login` | E10-01, [02-roles-y-permisos.md](02-roles-y-permisos.md) | Comentario en E10-01 |
| El nombre de cada profesor en el reporte de desempeño docente usa su `full_name` (o el correo, si no tiene perfil) | E10-07 | Comentario en E10-07 |
| Resumen de notas del curso y de cada sección (promedio, aprobación a la fecha, avance medio, mínimo y máximo) además de la lista de alumnos | E10-04 | Comentario en E10-04 |
| Selector de período con el período activo más cercano a hoy por defecto, y orden por columna, en los reportes de rendimiento | E10-05, E10-06 | Comentario en E10-05 |
| Selector de período en el reporte de notas, con los períodos que tienen cursos de la facultad y el activo por defecto | E10-04 | Comentario en E10-04 |
| Selector de universidad para que el SuperAdmin entre a los reportes de rendimiento | E10-05, E10-06 | Comentario en E10-05 |
| Aprobado o reprobado en el historial, con la regla de los reportes, y el aviso de nota parcial | E9-02 | Comentario en E9-02 |

Cada una tiene su registro en el tablero: un comentario en la tarjeta que indica la última columna, como pide la política del trabajo sin tarjeta propia.

## Opciones deshabilitadas en la navegación

El marco del #59 sigue el diseño del Figma y muestra, deshabilitadas y marcadas como "próximamente", opciones que todavía no existen. No hacen nada. Esta tabla indica a qué parte del alcance corresponde cada una.

| Dónde | Opción | Corresponde a |
|---|---|---|
| Barra de navegación (SuperAdmin) | Cuenta | Sin pantalla: el SuperAdmin cambia su contraseña con `crear_superadmin`. Para los demás usuarios, también el Directorio, lleva a cambiar la contraseña (E1-29) |
| Barra de navegación (SuperAdmin, Admin de Facultad y Directorio) | Cursos | Sin historia. Para los demás roles lleva a su lista principal: períodos (Admin de Universidad), cursos (Admin de Carrera), mis cursos (Profesor y Alumno) y secciones de apoyo (Ayudante y Corrector) |
| Barra de navegación (todos) | Calendario, Bandeja, Ayuda | Sin historia |
| Panel del Admin de Universidad | Configuración | Sin historia; la configuración de la universidad está en "Mi universidad" (E1-05 y E1-09) |
| Panel del Admin de Facultad | Profesores, Configuración | Sin historia |
| Panel del Admin de Carrera | Reportes | Sin historia: los reportes de la Épica 10 son del Directorio, el Admin de Facultad y el Admin de Universidad |
| Panel del Admin de Carrera | Profesores, Configuración | Sin historia; la planta docente está en "Mi carrera" (E2-09) |
| Panel del Profesor | Activos, Por iniciar, Cerrados, Favoritos | Sin historia |
| Panel del Ayudante o Corrector | Asistencia | Sin historia |
| Panel de un curso (`/mis-cursos/<id>`) | Notas | Sin pantalla en el curso: las notas de la Épica 6 están en «Notas» del panel del alumno (`/mis-notas`, E6-12) y en «Mis secciones» del profesor (`/mis-secciones/<id>/...`, E6-01 a E6-11) |
| Panel de un curso | Tareas | Fuera del alcance: el cliente rechazó las tareas en línea (Entrega 2, tabla 4.2.1) |
| Panel de un curso | Módulos, Personas, Configuración | Sin historia |
