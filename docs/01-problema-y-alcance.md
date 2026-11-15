# Problema y alcance

Resume la definición del problema y del alcance de las Entregas 1 y 2 (7 de septiembre de 2026), obtenida de la entrevista con el cliente, y la actualiza con el estado del producto al 15 de noviembre de 2026.

## Cliente

Un directorio que administra dos universidades sobre una misma plataforma:

- **Universidad A:** grande, con una estructura académica consolidada, muchas matrículas y equipos docentes con ayudantes y correctores.
- **Universidad B:** de incorporación reciente, especializada en salud, con una administración reducida y sin ayudantes ni correctores.

Las dos pertenecen al mismo directorio pero funcionan aisladas, cada una con sus propios criterios académicos. El directorio busca estandarizar la gestión de los cursos sin desconocer esas diferencias.

## Problema

| Frente | Qué implica |
|---|---|
| Sin estándares | Cada profesor estructura su curso de nuevo cada semestre, y las facultades traspasan a mano carpetas y evaluaciones cuando cambia el profesor. |
| Herramientas volátiles | Notas y asistencia en planillas de Excel o Google Sheets, sin control de versiones ni de acceso. Anuncios y contenidos repartidos en correos y Google Groups. Los alumnos pierden la información al terminar el período. |
| Sin trazabilidad | No hay auditoría de las notas, la memoria académica se pierde al cerrar el semestre y la dirección no tiene métricas de cursos ni de docentes. |

Ejemplo real: en la sede de salud, un cálculo erróneo en una planilla alteró las notas de un estudiante. Sin auditoría, hubo que buscar las pruebas en papel para reconstruir el cambio.

### Proceso actual

| # | Paso | Responsable | Detalle |
|---|---|---|---|
| 1 | Selección del profesor | Director de Carrera | Elige al profesor del curso. |
| 2 | Asignación del ramo | Coordinador de Carrera | Le asigna el ramo al profesor. |
| 3 | Traspaso de antecedentes | Facultad, en carpetas físicas | Entrega planillas, materiales y evaluaciones de períodos anteriores. |
| 4 | Estructura del curso | El profesor propone y el Coordinador aprueba | Cronograma, unidades y contenidos; todo cambio al syllabus estandarizado necesita aprobación. |
| 5 | Selección de ayudantes | Solo la universidad grande | En la universidad de salud no hay ayudantes ni correctores. |
| 6 | Ejecución del curso | Papel, planillas y correo | Evaluaciones en papel, notas y asistencia en planillas, comunicación por correo. |

Los roles de esta tabla son los de la entrevista. En el producto, el Director y el Coordinador de Carrera son el Admin de Carrera, y la facultad es el Admin de Facultad ([02-roles-y-permisos.md](02-roles-y-permisos.md#equivalencia-con-los-roles-de-las-entregas-2-y-3)).

## Restricciones del cliente

| Ámbito | Restricción | Estado en la aplicación |
|---|---|---|
| Arquitectura y acceso | Ambas universidades en la misma plataforma, con dominios distintos y datos de usuario separados. | Implementado: cada universidad tiene su dominio, toda consulta se filtra por universidad y las pruebas de cada endpoint incluyen un usuario de otra universidad (E1-03, E1-10). |
| | Una persona que está en las dos universidades tiene dos cuentas independientes. | Implementado (E1-25). |
| | Acceso solo con correos institucionales. | Implementado: el correo de cada cuenta debe ser del dominio de su universidad. El SuperAdmin es la excepción, porque no pertenece a ninguna. |
| | La visibilidad depende del rol y la facultad. | Implementado en todas las épicas ([02-roles-y-permisos.md](02-roles-y-permisos.md)). |
| | Presupuesto limitado: sin plataformas comerciales ni módulos administrativos adicionales. | Plataforma propia, desplegada en el plan gratuito de Render. |
| Funcionales | Fuera del sistema: toma de ramos, encuestas de evaluación docente y certificados. | Sin historias. La inscripción (E2-16) solo registra que el alumno pertenece a la sección; no es toma de ramos. |
| | Evaluaciones y tareas presenciales, sin entrega remota. | Sin historias de entregas en línea. |
| | Comunicación dirigida a un curso o grupo, sin mensajería uno a uno. | Los anuncios son para toda la sección. Se publican, consultan, editan y eliminan por sección (E8-01 a E8-04). El alumno también puede ver juntos los anuncios de sus secciones con el acta abierta (E8-05); los de semestres anteriores siguen en cada sección. |
| Lógica de negocio | El syllabus estandarizado necesita aprobación previa del Coordinador para cambiarse. | Implementado: el Admin de Carrera aprueba o rechaza cada propuesta y cada cambio (E3-06 a E3-12). |
| | Toda modificación de notas deja un registro inmutable con una justificación obligatoria. | Implementado: el profesor escribe el motivo al cambiar una nota oficial y el Admin de Facultad consulta el historial (E7-01 y E7-02). |
| | Pasada la fecha límite, las notas solo se modifican con una aprobación excepcional. | Bloqueo implementado: al pasar la fecha de cierre de notas del período, el acta se cierra sola (E7-05). Con el acta cerrada, el profesor ya pide la excepción y consulta su estado (E7-06 y E7-07), y el Admin de Facultad ve las pendientes y las rechaza (E7-08 y E7-10); aprobarlas (E7-09), pendiente. |
| Implementación y datos | Solo los datos personales definidos: nombre completo, correo, nacionalidad, RUT y dirección. | Implementado (E1-25). |
| | Sin migración masiva de datos anteriores. | No hay migración ni carga masiva. |

## Alcance

El alcance definido en la Entrega 2 es una aplicación web con el flujo completo de creación y mantenimiento de cursos, priorizando la parte administrativa. El Informe 4 lo desglosó en 10 épicas.

| Bloque | Incluye | Épicas | Estado |
|---|---|---|---|
| Creación y mantenimiento de cursos | Flujo completo, con la validación del syllabus desde el inicio | E2, E3 | Implementado |
| Materiales y syllabus | Material agrupado por curso; syllabus estandarizado siempre accesible | E3, E4 | Implementado; el material es de cada sección, no del curso ([07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#material-del-curso)) |
| Notas, asistencia y auditoría | Registro y consulta de notas y asistencia; auditoría de cada cambio de nota con justificación; bloqueo de actas con flujo de excepción | E5, E6, E7 | Notas (E6) y asistencia (E5) implementadas; el registro de cada cambio de nota con su motivo y su historial (E7-01 y E7-02), la auditoría del curso (E7-03), el cierre de actas automático por universidad y su consulta (E7-04, E7-05 y E7-11), y la solicitud de excepción, la consulta de su estado, las pendientes de la facultad y su rechazo (E7-06 a E7-08 y E7-10) implementados; la aprobación de las excepciones (E7-09), pendiente |
| Historial y anuncios | Historial de las secciones cursadas; anuncios por curso o sección | E8, E9 | Historial (E9-01 a E9-05): secciones cursadas, nota final, filtro por período y material anterior implementados; publicación, consulta, edición y eliminación de anuncios por sección (E8-01 a E8-04) y lista de anuncios del alumno de las secciones con el acta abierta (E8-05) implementadas |
| Roles y multi-tenancy | Roles con visibilidad por facultad; cada universidad en su propio entorno; traspaso de una sección a otro profesor | E1, E2 | Implementado |
| Reportes | Notas, rendimiento de cursos y desempeño de profesores, prioridad alta para el cliente | E10 | Implementado: resumen consolidado y desempeño docente del Directorio (E10-01 a E10-03 y E10-07), reporte de notas por curso y sección del Admin de Facultad (E10-04) y rendimiento por facultad y por carrera del Admin de Universidad (E10-05 y E10-06) |

### Fuera del alcance

| Ítem | Por qué |
|---|---|
| Aplicación móvil | Deseo a futuro; esta fase es web. |
| Tareas y evaluaciones en línea | El cliente rechaza la modalidad remota. |
| Toma de ramos y certificados | Ya existe una plataforma aparte. |
| Evaluación docente por alumnos | Excluida por el cliente. |
| Migración de datos históricos | No hay una base consolidada desde la cual migrar. |
| Google Auth, IA y reportes avanzados | Ideas a evaluar; no son prioridad. |

### Límites

- **Presupuesto y tecnología:** la solución se mantiene simple y sin licencias de terceros.
- **Organizacional:** la aprobación del syllabus y del cronograma está en el flujo desde el inicio, no como mejora posterior.
- **Privacidad:** los datos de prueba respetan el mismo control de acceso por rol y facultad que producción.
- **Datos:** sin migración ni carga masiva de información real.

### Criterios de cambio

Una solicitud amplía o modifica el alcance si cumple alguno de estos criterios, y entonces se valida con el cliente antes de incorporarla:

- **A. Canal o plataforma nueva:** por ejemplo, la aplicación móvil, las tareas en línea o un método de autenticación externo.
- **B. Modelo de roles o permisos:** si cambia lo ya definido.
- **C. Reporte o análisis nuevo:** más allá de los de notas y rendimiento.

## Primera iteración: Entrega 5

Objetivo: las Épicas 1, 2 y 3 integradas y en producción para el 20 de octubre de 2026. Según el diagrama PERT del Informe 4, E1 y E2 habilitan a todas las demás, y E3 completa el flujo de creación de cursos con la aprobación del syllabus. Resultado: las 63 historias del Informe 4 para esas épicas están implementadas y en Terminado; la nueva E1-29 quedó fuera de la entrega y se integró después, en el #64 ([03-casos-de-uso.md](03-casos-de-uso.md)).

Flujo de punta a punta que permite la aplicación:

1. **SuperAdmin:** inicia sesión, registra universidades y el Admin de Universidad de cada una.
2. **Admin de Universidad:** crea una facultad y registra a su Admin de Facultad, crea el período académico y registra profesores y alumnos.
3. **Admin de Facultad:** crea una carrera y registra a su Admin de Carrera.
4. **Admin de Carrera:** crea el curso con sus secciones, agrega un profesor a la planta docente, se lo asigna a una sección e inscribe alumnos.
5. **Profesor:** asigna ayudantes y correctores si la universidad los usa, crea el syllabus del curso o la estructura de su sección y la envía a revisión.
6. **Admin de Carrera:** aprueba o rechaza la propuesta; si la rechaza, el profesor la corrige y la reenvía.
7. **Alumno:** consulta el syllabus y el cronograma aprobados de su sección.
8. **Aislamiento:** un usuario de una universidad no accede a la información de otra.

## Preguntas abiertas

Las preguntas al cliente de la Entrega 2 (tabla 6.1) y su estado.

| # | Pregunta | Estado |
|---|---|---|
| Q1 | ¿Ayudantes y correctores tienen el mismo nivel de acceso a las notas? | Definida en el Informe 4: ambos ingresan notas que quedan pendientes hasta que el profesor las valida (E6-08 a E6-11). |
| Q2 | ¿Cómo es el flujo de excepción tras el cierre de actas? | Definida en el Informe 4: el profesor solicita la excepción y el Admin de Facultad la aprueba o rechaza (E7-06 a E7-10). El profesor ya la pide y consulta su estado (E7-06 y E7-07) y el Admin de Facultad ve las pendientes y las rechaza (E7-08 y E7-10); aprobarla, pendiente. |
| Q3 | ¿Qué métricas exactas debe incluir el resumen que consulta el directorio? | Definida por el equipo en el acuerdo de indicadores de la Épica 10, sin validar con el cliente. El resumen (E10-01) trae la cantidad de universidades, facultades, carreras, secciones, profesores y alumnos, la nota promedio y la asistencia ([07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#reportes-y-el-directorio-épica-10)). |
| Q4 | ¿El syllabus aprobado debe quedar versionado? | Implementado: cada versión aprobada se conserva como Reemplazada cuando se aprueba otra (E3-12). |
| Q5 | Con dos cuentas separadas, ¿un profesor necesita compartir material entre ambas universidades? | Abierta. La Épica 4 no la resolvió: el material es de cada sección y los datos de cada universidad siguen separados, así que no se comparte entre cuentas. |
| Q6 | ¿Cuánto tiempo toma hoy organizar un semestre completo? | Abierta. |
