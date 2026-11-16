# Documentación del proyecto

**Sistema de Gestión Académica Multi-Universidad**: equipo Berliné (Grupo 4), ICC 4204 Introducción a la Ingeniería de Software, profesor Ignacio Figueroa.

Es la documentación del semestre (Entregas 1 a 4), actualizada al 15 de noviembre de 2026 para la segunda iteración del producto. Cada documento contrasta lo definido en los informes con lo que hace la aplicación en la rama `develop`.

## Estado del producto

| Épica | Historias | Implementadas | En el tablero |
|---|---:|---:|---|
| E1 · Acceso y plataforma multi-universidad | 30 | 30 | Terminado |
| E2 · Creación y mantenimiento de cursos | 22 | 22 | Terminado |
| E3 · Syllabus y planificación del curso | 14 | 14 | Terminado |
| E4 · Material del curso | 6 | 6 | Terminado |
| E5 · Asistencia | 6 | 6 | Terminado |
| E6 · Registro de notas | 12 | 12 | Terminado |
| E7 · Auditoría y cierre de actas | 11 | 10 | Terminado, salvo E7-09, en revisión y sin integrar |
| E8 · Anuncios del curso | 5 | 5 | Terminado |
| E9 · Historial académico | 5 | 5 | Terminado |
| E10 · Reportes y métricas | 7 | 7 | Terminado |
| **Total** | **118** | **117** | |

El Informe 4 tenía 114 historias; durante las iteraciones se agregaron E1-29 (cambiar mi contraseña), y E7-11 (cierre automático por universidad), E1-30 (paleta de colores institucional) y E3-14 (redactar el syllabus en la plataforma), tres cambios solicitados por el cliente.

## Documentos

| Documento | Contenido | Viene de |
|---|---|---|
| [01-problema-y-alcance.md](01-problema-y-alcance.md) | Cliente, problema, restricciones y cómo se respetan, alcance, primera iteración y preguntas abiertas | Entregas 1 y 2 |
| [02-roles-y-permisos.md](02-roles-y-permisos.md) | Roles, cuentas, matriz de permisos implementada y equivalencia con los roles anteriores | Informe 4, sección 4.3; Entrega 3, sección 4.3 |
| [03-casos-de-uso.md](03-casos-de-uso.md) | Una ficha por historia de E1 a E10, salvo E7-09: historia, criterios de aceptación y cómo se cumple en la aplicación. Backlog del resto | Informe 4, Anexo A; tablero |
| [04-trazabilidad.md](04-trazabilidad.md) | Historia → pantalla → API → PR, pantalla → historia, y funcionalidades sin tarjeta propia | Código y repositorio |
| [05-arquitectura.md](05-arquitectura.md) | Vista general, tecnologías, código, modelo de datos, API, seguridad, despliegue, pruebas y datos de prueba | Entrega 3, secciones 4, 6 y 7 |
| [06-proceso.md](06-proceso.md) | Tablero Kanban, Definition of Ready y of Done, organización del equipo y flujo en GitHub | Informe 4, secciones 3, 5 y 6 |
| [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md) | Qué cambió respecto de los informes, decisiones de implementación, pendientes y limitaciones | Tarjetas de Trello y código |
| [08-manual-de-acceso.md](08-manual-de-acceso.md) | Cómo entrar a la aplicación en producción, cuentas de demostración y recorrido de los flujos principales de cada rol | Aplicación en Render |
| [deploy-render.md](deploy-render.md) | Despliegue en Render (Python 3 nativo): servicios, configuración, variables, operación y prueba de otras ramas | — |

Para usar la aplicación, leer 08. Para conocer el producto, leer 01, 02 y 03. Para verificar que la documentación coincide con la aplicación, ver 04. Para el proceso, ver 06.

## Fuentes

- Informes del equipo: Entregas 1 y 2 (7 de septiembre de 2026), Entrega 3 (15 de septiembre) e Informe 4 (29 de septiembre). El Informe 4 es la referencia para los roles y el proceso.
- Tablero: <https://trello.com/b/GQfuPWYo/proyecto-berline>.
- Repositorio: <https://github.com/Reth01/berline-grupo04>. Cómo levantarlo y cómo contribuir: [README.md](../README.md) y [CONTRIBUTING.md](../CONTRIBUTING.md) en la raíz.

## Mantenimiento

El ítem 9 de la Definition of Done pide actualizar la documentación cuando el cambio lo requiere. Cuando una historia cambia lo que hace la aplicación, su ficha en 03 y su fila en 04 dejan de coincidir con el código.
