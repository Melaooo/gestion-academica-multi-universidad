# Proceso de desarrollo

Desde la Entrega 4 se evalúan el producto y el proceso. Este documento resume el proceso definido en el Informe 4 (secciones 3, 5 y 6) y lo que cambió al aplicarlo en la primera iteración. Las reglas operativas del repositorio están en [`CONTRIBUTING.md`](../CONTRIBUTING.md).

## Tablero Kanban

El trabajo se gestiona en Trello: <https://trello.com/b/GQfuPWYo/proyecto-berline>. El ayudante del curso es miembro del tablero; el profesor no tiene acceso.

### Tarjetas

Cada tarjeta es una historia de usuario y contiene:

- **Título:** el código y el nombre, por ejemplo "E2-11 · Crear sección".
- **Épica:** la épica a la que pertenece. Toda tarjeta pertenece a una.
- **Contexto:** el problema, los antecedentes y las decisiones que necesita conocer quien la tome.
- **Historia de usuario:** en el formato "Como [rol], quiero [capacidad], para [beneficio]".
- **Criterios de aceptación:** condiciones observables y verificables, registradas como checklist.
- **Dependencias:** las tarjetas que deben terminar antes.
- **Enlace al pull request:** se agrega al abrir el PR y se conserva al terminar.
- **Comentarios:** las decisiones tomadas durante el desarrollo y la evidencia de cada criterio.

### Estados y políticas

```
Por refinar ──▶ Por hacer ──▶ En desarrollo ──▶ En revisión ──▶ Terminado
                                   ▲                  │
                                   └─ observaciones ──┘
```

| Estado | Qué se hace en la columna | Para avanzar |
|---|---|---|
| Por refinar | Se aclaran la necesidad, el alcance, las restricciones, los criterios y las dependencias. | El equipo confirma los ítems 1, 2, 3, 5 y 6 de la Definition of Ready. |
| Por hacer | La tarjeta está lista y espera a que alguien la tome. | Una persona se la asigna y comprueba sus dependencias (ítems 4 y 7 de la DoR). Crea la rama desde `develop`. |
| En desarrollo | El responsable implementa la historia en su rama, actualiza la tarjeta y corre las pruebas. | Se cumplen los criterios, pasan las pruebas y se abre el PR con la plantilla, enlazado en la tarjeta. Si una prueba falla, la tarjeta se queda aquí. |
| En revisión | Otra persona revisa el PR y comprueba los criterios. Si hay observaciones, la tarjeta vuelve a En desarrollo. | El PR está aprobado por alguien distinto del autor, el CI pasa, no quedan conversaciones abiertas, se integra a `develop` y la historia cumple la Definition of Done. |
| Terminado | La historia está integrada; la tarjeta conserva el PR y la evidencia. | Estado final. |

Reglas generales:

1. Una tarjeta es una historia de usuario, con título, épica, historia, contexto y criterios verificables.
2. Cada tarjeta está en un solo estado, que refleja el avance real.
3. Cada tarjeta en desarrollo tiene un responsable, que la actualiza y enlaza el PR.
4. Las dependencias se registran en la tarjeta, y una historia no se inicia mientras una dependencia lo impida.
5. Las dudas, decisiones y bloqueos se dejan por escrito en la tarjeta. Una tarjeta bloqueada por una causa externa lleva la etiqueta "Bloqueada" y un comentario con la causa; se queda en su columna hasta que se resuelve.

### Estado del tablero al 23 de noviembre de 2026

| Columna | Tarjetas |
|---|---|
| Por refinar | 0 |
| Por hacer | 0 |
| En desarrollo | 0 |
| En revisión | 0 |
| Terminado | 119: todas, de E1 a E10 |

## Definition of Ready

Una tarjeta puede comenzar cuando cumple:

| N.º | Condición | Se verifica al pasar a |
|---|---|---|
| 1 | Tiene contexto, historia de usuario y criterios de aceptación verificables. | Por hacer |
| 2 | Indica su épica. | Por hacer |
| 3 | Se puede desarrollar y comprobar por sí sola; si no, se divide con un patrón de slicing. | Por hacer |
| 4 | Sus dependencias están en Terminado o no bloquean el inicio, y están registradas. | En desarrollo |
| 5 | Responde a un requisito validado con el cliente. | Por hacer |
| 6 | El equipo la revisó y no quedan preguntas sobre qué se espera. | Por hacer |
| 7 | Tiene un responsable asignado. | En desarrollo |

## Definition of Done

Una tarjeta está terminada cuando cumple, además de sus criterios de aceptación:

| N.º | Condición |
|---|---|
| 1 | Cada criterio de aceptación fue verificado y marcado en el checklist. |
| 2 | Se trabajó en una rama `feat/`, `fix/` o `docs/` creada desde `develop`, sin commits directos a `develop` ni a `main`. |
| 3 | Los commits siguen Conventional Commits. |
| 4 | Tiene un PR hacia `develop` con la plantilla, con título en Conventional Commits y enlazado desde la tarjeta. |
| 5 | Lo aprobó al menos un integrante distinto del autor, y todos los comentarios quedaron resueltos. |
| 6 | Funciona localmente, las pruebas pertinentes pasan y no hay errores en la consola. El revisor lo comprueba siguiendo los pasos del PR. |
| 7 | Se probó el flujo con los roles involucrados; por ejemplo, que un alumno no pueda ver las notas de otros alumnos. |
| 8 | Se integró a `develop` con squash and merge, sin conflictos pendientes, y la rama se eliminó. |
| 9 | Se actualizó el README o la documentación técnica cuando el cambio lo requiere. |

## Organización del equipo

El reparto de la Entrega 5 se escribió con una división entre backend y frontend (P1 a P8). Se reemplazó por grupos full-stack por épica: cada persona o pareja programa el backend y el frontend de sus historias. Los responsables, según el tablero:

**Primera iteración** (Entrega 5, 20 de octubre de 2026):

| Historias | Responsables |
|---|---|
| E1-01 a E1-11: sesiones, universidades y sus administradores | Rodolfo Bertens y Enzo Palavicino |
| E1-12 a E1-19: facultades y carreras | Antonia Grandón |
| E1-20 a E1-28: Admins de Facultad y de Carrera, y usuarios de universidad | Nader Abuawad (E1-20 junto con Antonia Grandón) |
| E1-29: cambiar mi contraseña | Nader Abuawad |
| E2-01 a E2-04, E2-09, E2-10 y E2-15 a E2-17: períodos, planta docente, asignación e inscripciones | Francisco Castillo |
| E2-05 a E2-08 y E2-11 a E2-14: cursos y secciones | Domingo Huidobro |
| E2-18 a E2-22: vista del profesor, ayudantes y correctores, y traspaso | Nader Abuawad |
| E3-01 a E3-13: syllabus y planificación | Tomás Melin y Maximiliano Huerta |
| Base común del frontend (primer diseño "Berliné Ocean", PR #29) y despliegue en Render (PR #57) | Enzo Palavicino |
| Rediseño del frontend según el sistema de diseño del Figma (PR #59) | Nader Abuawad |

**Segunda iteración** (17 de noviembre de 2026), con las Épicas 4 a 10:

| Historias | Responsables |
|---|---|
| E4-01 a E4-06: material del curso | Rodolfo Bertens |
| E5-01 a E5-06: asistencia | Rodolfo Bertens |
| E6-01 a E6-12: registro de notas | Nader Abuawad |
| E7-01 a E7-05 y E7-11: modificar notas con motivo y su historial, auditar el curso, y el cierre de actas (automático por universidad) y su consulta | Tomás Melin |
| E7-06 a E7-10: solicitar excepción, consultar su estado, consultar las pendientes de la facultad, y aprobarlas o rechazarlas | Maximiliano Huerta |
| E10-01, E10-02, E10-03 y E10-07: rol Directorio, resumen consolidado y reporte de desempeño docente | Antonia Grandón |
| E10-04, E10-05 y E10-06: reporte de notas por curso y reportes de rendimiento por facultad y por carrera | Domingo Huidobro |
| E9-01 a E9-05: historial académico | Francisco Castillo |
| E1-30 y E3-14: paleta de colores institucional y syllabus redactado en la plataforma (cambios solicitados por el cliente) | Rodolfo Bertens |
| E8-01 y E8-02: publicación y consulta de anuncios | Enzo Palavicino |
| E8-03 y E8-04: edición y retiro de anuncios | Enzo Palavicino |
| E8-05: ver anuncios de mis cursos | Enzo Palavicino |

Cada carpeta del código tiene un responsable, y un cambio en una carpeta ajena se acuerda antes con esa persona.

Orden de trabajo de la primera iteración, según el plan de abordaje del Informe 4 (sección 7.4):

1. La base técnica: modelo de usuario, roles, permisos, filtro por universidad, datos de prueba y CI.
2. La cadena de creación de E1: SuperAdmin, universidad, Admin de Universidad, facultad, Admin de Facultad, carrera y Admin de Carrera, más el inicio de sesión institucional y el registro de usuarios.
3. La sección con profesor y alumnos (E2).
4. El flujo de propuesta y aprobación de E3.
5. El resto: consultas, ediciones, desactivaciones, rechazos, correcciones y traspasos.

## Flujo en GitHub

Repositorio privado: <https://github.com/Reth01/berline-grupo04>. Es una versión simplificada de Gitflow, sin ramas de release ni de hotfix.

### Ramas

| Rama | Propósito | Sale de | Se integra a |
|---|---|---|---|
| `main` | Versión en producción; cada entrega queda marcada con un tag `vX.Y`. | — | — |
| `develop` | Integración del trabajo terminado; rama por defecto. | `main` | `main` |
| `feat/<descripcion>` | Nueva funcionalidad, una tarjeta por rama. Refactor, pruebas y configuración también usan `feat/`. | `develop` | `develop` |
| `fix/<descripcion>` | Corrección de un defecto. | `develop` | `develop` |
| `docs/<descripcion>` | Solo documentación. | `develop` | `develop` |

- Nadie hace push directo ni force push a `main` ni a `develop`.
- Para trabajar en paralelo en una misma funcionalidad, se puede sacar una rama desde otra rama de trabajo. Su PR vuelve a esa rama, lo aprueba su responsable y se integra con merge commit. Solo la rama de origen abre el PR hacia `develop`.

### Commits

[Conventional Commits 1.0.0](https://www.conventionalcommits.org/es/v1.0.0/), en español, con verbo en infinitivo, en minúsculas y sin punto final: `feat(academics): crear sección`. El ámbito es el nombre de la carpeta que cambia: una app del backend o una feature del frontend. Los tipos son `feat`, `fix`, `docs`, `refactor`, `test`, `style` y `chore`.

### Pull requests, revisión y merge

1. Crear la rama desde `develop` actualizado.
2. Antes de abrir el PR, incorporar `develop`, resolver los conflictos localmente y correr las pruebas del backend y del frontend y el build.
3. Abrir el PR hacia `develop` con la plantilla. El título sigue Conventional Commits, porque se convierte en el commit de `develop`.
4. Adjuntar el PR a la tarjeta y moverla a En revisión.
5. Al menos una persona distinta de los autores aprueba. Quien comenta marca la conversación como resuelta. No se integra con conversaciones abiertas ni con el CI en rojo.
6. El autor integra con **squash and merge**; la rama se borra y la tarjeta pasa a Terminado.

Plantilla de PR (`.github/pull_request_template.md`):

```markdown
**Tarjeta:** <!-- link a la tarjeta de Trello -->
**Épica:** E1 / E2 / E3 / E4 / E5 / E6 / E7 / E8 / E9 / E10 <!-- deja solo la que corresponde -->
**Tipo:** feat / fix / docs / refactor / test / style / chore <!-- deja solo el que corresponde -->

### Descripción
<!-- Qué cambia y por qué. -->

### Cómo probar
<!-- Pasos para que el revisor verifique el cambio. -->
```

### Integración continua

GitHub Actions corre en cada PR y push hacia `develop` y `main`. Revisa que no falten migraciones, ejecuta las pruebas del backend con PostgreSQL 18 y las del frontend midiendo la cobertura, y compila el frontend. Falla si la cobertura baja de los mínimos: 95 % en el backend y, en el frontend, 95 % de statements, líneas y funciones y 90 % de ramas (#102).

### Cierre de una entrega

Al cierre de cada entrega se abre un PR de `develop` a `main` con las mismas reglas de revisión, se integra con **merge commit** (para que `main` y `develop` no diverjan) y se marca la versión con un tag: `v1.0` para la Entrega 5. Un defecto encontrado en producción se corrige con una rama `fix/` desde `develop` y llega a `main` en el siguiente cierre.

### Acuerdos

El repositorio es privado y está en una cuenta gratuita, así que GitHub no aplica protección de ramas ni revisiones obligatorias. Las reglas son acuerdos del equipo: se verifican en la revisión de cada PR y al pasar la tarjeta a Terminado, que exige la Definition of Done.

## Cambios respecto al Informe 4

| Informe 4 o reparto de la Entrega 5 | Ahora | Detalle |
|---|---|---|
| Reparto por capa: backend (P1 a P4), frontend (P5 a P7) e integración (P8) | Grupos full-stack por épica | Cada grupo programa el backend y el frontend de sus historias ([Organización del equipo](#organización-del-equipo)). |
| Una historia por rama y por PR | Las historias de un mismo flujo pueden ir en una rama: E1-01 y E1-02; E1-03, E1-04 y E1-06; E1-07 y E1-08; E1-10 y E1-11; E1-05 y E1-09; E4-01 y E4-02; E4-03 y E4-04; E4-05 y E4-06; E5-01 y E5-02; E5-03 y E5-04; E5-05 y E5-06; E6-01 a E6-05; E6-06 y E6-08 a E6-11; E6-07 y E6-12; E7-01 y E7-02; E7-04 y E7-05; E8-01 y E8-02; E8-03 y E8-04; E9-04 y E9-05; E10-01 a E10-03 y E10-07 | Son partes del mismo flujo. Se justifica en las tarjetas y en el PR. Editar y retirar comparten el control de autor y sección y se comprueban sobre el mismo anuncio publicado. E1-30 y E3-14, los dos cambios del cliente, van juntos en `feat/colores-y-syllabus` aunque no son del mismo flujo; se justifica en el PR. |
| Ramas solo desde `develop` | También desde otra rama de trabajo, con merge commit hacia ella | Para trabajar en paralelo sobre una misma funcionalidad, como E2-18 a E2-21 (PR #46). |
| Sin CI | GitHub Actions en cada PR (PR #4) | No se integra un PR con el CI en rojo. |
| Plantilla de PR con tarjeta, responsables, tipo, descripción y cómo probar | Plantilla con tarjeta, épica, tipo, descripción y cómo probar | Ver [la plantilla](#pull-requests-revisión-y-merge). |
| Trabajo técnico sin tarjeta | Se registra como comentario en la tarjeta que lo necesita: el modelo de usuarios en E1-01 y el CI en E1-03 | Así el tablero muestra todo el trabajo hecho. |
| 114 historias | 119: se agregaron E1-29 (cambiar mi contraseña), E7-11 (cierre automático por universidad), E1-30 (paleta de colores institucional), E3-14 (redactar el syllabus en la plataforma) y E1-31 (administrar las cuentas del Directorio) | Ninguna historia decía cómo cambia su contraseña un usuario registrado con una contraseña inicial (decisión pendiente en el reparto de la Entrega 5). E7-11, E1-30 y E3-14 son cambios solicitados por el cliente. E1-31 la agregó el equipo, porque producción no tiene acceso a `/admin/`, la única forma que había de crear una cuenta del Directorio. |
