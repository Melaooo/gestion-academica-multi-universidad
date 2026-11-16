# Manual de acceso

Cómo entrar a la aplicación en producción y recorrer los flujos principales de cada rol, sin ayuda del equipo. Está escrito para el cliente y para quien evalúe la entrega, y describe la aplicación al 15 de noviembre de 2026.

## Antes de entrar

| | |
|---|---|
| **Dirección** | <https://berline-grupo04.onrender.com/> |
| **Navegador** | Chrome, Firefox, Edge o Safari en una versión actual, en computador o teléfono. En el teléfono, el menú se abre con el botón de la barra superior. |
| **Primera visita** | El servicio usa el plan gratuito de Render, que se suspende después de 15 minutos sin visitas. Al volver, la primera carga puede tardar cerca de un minuto. Hay que esperar sin recargar; después la aplicación responde con normalidad. |
| **Cierre por inactividad** | La sesión se cierra sola después de 15 minutos sin usar la aplicación. La siguiente acción lleva al inicio de sesión con el aviso "Tu sesión expiró. Inicia sesión nuevamente para continuar". |
| **Datos** | Todos los datos son ficticios. Lo que se crea, edita o elimina queda guardado para las siguientes visitas. Si hace falta volver a los datos originales, el equipo puede restaurarlos, pero eso borra todo lo creado después ([deploy-render.md](deploy-render.md#limpiar-la-base-antes-de-una-demo)). |

## Dónde entra cada cuenta

Hay tres inicios de sesión, y cada uno acepta solo sus cuentas. Con otra cuenta se recibe un mensaje genérico de datos incorrectos.

| Cuenta | Inicio de sesión | Después de entrar |
|---|---|---|
| Cuentas de una universidad: Admin de Universidad, Admin de Facultad, Admin de Carrera, Profesor, Alumno, Ayudante y Corrector | [`/login`](https://berline-grupo04.onrender.com/login). La dirección principal lleva aquí. | Panel (`/inicio`) |
| Directorio | [`/directorio/login`](https://berline-grupo04.onrender.com/directorio/login) | Resumen consolidado (`/directorio`) |
| SuperAdmin | [`/superadmin/login`](https://berline-grupo04.onrender.com/superadmin/login) | Panel de la plataforma (`/superadmin`) |

Una cuenta de universidad solo entra con un correo del dominio de su universidad (`prueba.cl` o `ensayo.cl`). Una persona que trabaja en dos universidades tiene una cuenta en cada una.

## Cuentas de demostración

La contraseña de cada cuenta es la parte del correo antes del arroba y la universidad, separadas por un guion: `decano@prueba.cl` entra con `decano-prueba`.

| Cuenta | Rol | Contraseña |
|---|---|---|
| `directorio@example.com` | Directorio, con acceso a la Universidad de Prueba | `directorio-prueba` |
| `admin@prueba.cl` | Admin de Universidad de la Universidad de Prueba | `admin-prueba` |
| `decano@prueba.cl` | Admin de Facultad de la Facultad de Ingeniería | `decano-prueba` |
| `jefe@prueba.cl` | Admin de Carrera de Ingeniería Civil | `jefe-prueba` |
| `profesor@prueba.cl` | Profesor de ICC1001 e ICC3003 sección 1 | `profesor-prueba` |
| `profesor2@prueba.cl` | Profesor de ICC2002 e ICC3003 sección 2 | `profesor2-prueba` |
| `profesor3@prueba.cl` | Profesor de Psicología (PSI1001) | `profesor3-prueba` |
| `alumno@prueba.cl` | Alumno, con un curso aprobado en su historial | `alumno-prueba` |
| `alumno2@prueba.cl`, `alumno3@prueba.cl` | Alumnos | `alumno2-prueba`, `alumno3-prueba` |
| `ayudante@prueba.cl` | Ayudante de ICC1001 | `ayudante-prueba` |
| `corrector@prueba.cl` | Corrector de ICC1001 | `corrector-prueba` |
| `admin@ensayo.cl` | Admin de Universidad de la Universidad de Ensayo | `admin-ensayo` |
| `profesor@ensayo.cl` | Profesor de BIO1001 | `profesor-ensayo` |
| `alumno@ensayo.cl` | Alumno de BIO1001 | `alumno-ensayo` |

**SuperAdmin.** El SuperAdmin de producción no es una cuenta de demostración: el equipo entrega su correo y su contraseña por separado, junto con la entrega, porque esa cuenta ve y modifica todas las universidades. La cuenta `superadmin@example.com` que aparece en el repositorio solo funciona en desarrollo; en producción está desactivada.

**Cambiar la contraseña.** Cualquier cuenta, salvo el SuperAdmin, la cambia en **Cuenta**, en la barra lateral. Si se cambia la de una cuenta de demostración, la contraseña de la tabla deja de servir: conviene avisar al equipo.

Qué datos trae cada sección, curso y período está en [05-arquitectura.md](05-arquitectura.md#datos-de-prueba).

## Cómo se navega

- **Barra lateral (rail):** **Cuenta** (cambiar la contraseña), **Panel** (el inicio del rol), **Cursos** (los cursos o secciones del rol) y **Salir**, al final. **Calendario**, **Bandeja** y **Ayuda** aparecen en gris: están fuera del alcance de esta entrega.
- **Panel de navegación**, junto al rail: las opciones del rol con que se entró. Dentro de un curso, el profesor y el alumno ven las opciones del curso: **Syllabus**, **Cronograma**, **Material**, **Asistencia** y **Anuncios**.
- Las opciones en gris, marcadas como "Próximamente", no tienen funcionalidad en esta entrega. La lista completa, con el motivo de cada una, está en [04-trazabilidad.md](04-trazabilidad.md#opciones-deshabilitadas-en-la-navegación).
- La parte superior muestra dónde se está, con enlaces para volver atrás.
- Los colores dependen de la universidad: la de Prueba usa Terracota y la de Ensayo, Azul.

## Recorridos por rol

Cada recorrido usa las cuentas y los datos de demostración. Entre paréntesis están las historias de usuario que cubre, con su ficha en [03-casos-de-uso.md](03-casos-de-uso.md).

### SuperAdmin

Con la cuenta que entrega el equipo, en `/superadmin/login`.

1. En **Universidades**, revisar la lista con el estado de cada una (E1-04). Con **Nueva universidad**, registrar una con nombre, dominio y paleta de colores (E1-03, E1-30).
2. Editar una universidad, o desactivarla y reactivarla. Solo una universidad desactivada y sin nada asociado se puede eliminar (E1-05, E1-06).
3. Abrir una universidad para ver sus administradores. Registrar un Admin de Universidad con un correo del dominio y una contraseña inicial, y desactivarlo o reactivarlo (E1-07, E1-08).
4. En **Facultades**, **Rendimiento por facultad** y **Rendimiento por carrera**, consultar las facultades y los reportes de cualquier universidad (E1-13, E10-05, E10-06).

### Admin de Universidad

Con `admin@prueba.cl` en `/login`.

1. En **Mi universidad**, editar el nombre o el dominio, activar o desactivar los roles de apoyo (ayudantes y correctores) y elegir la paleta de colores (E1-05, E1-09, E1-30).
2. En **Facultades**, crear una con **Nueva facultad**, editarla, desactivarla y registrar su Admin de Facultad con **Registrar administrador** (E1-12 a E1-15, E1-20).
3. En **Usuarios**, registrar con **Nuevo usuario** a un profesor, alumno, ayudante o corrector con sus datos personales, y editarlo o desactivarlo (E1-25 a E1-28).
4. En **Períodos**, crear uno con **Nuevo período**, editarlo y fijar la fecha de cierre de notas, cuando las actas se cierran solas (E2-01 a E2-04, E7-11).
5. En **Rendimiento por facultad** y **Rendimiento por carrera**, comparar promedios, aprobación y asistencia de Ingeniería y Ciencias Sociales (E10-05, E10-06).
6. Para comprobar la separación entre universidades, entrar con `admin@ensayo.cl`: no aparece nada de la Universidad de Prueba.

### Admin de Facultad

Con `decano@prueba.cl` en `/login`.

1. En **Mi facultad**, consultar sus carreras, crear una con **Nueva carrera**, editarla o desactivarla, y registrar, editar o desactivar a sus Admins de Carrera (E1-16 a E1-19, E1-21 a E1-24).
2. En **Actas**, ver el estado del acta de cada sección: abierta, o cerrada con su fecha (E7-04, E7-05).
3. En **Auditoría**, abrir una sección para revisar los problemas pendientes antes del cierre, como notas sin ingresar o alumnos bajo la asistencia mínima, y el historial de cambios de notas con su motivo (E7-02, E7-03).
4. En **Excepciones**, revisar las solicitudes pendientes para cambiar una nota con el acta cerrada y rechazarlas con su motivo (E7-08, E7-10). Aprobarlas (E7-09) todavía no está disponible.
5. En **Reportes**, ver las notas por curso y por sección (E10-04).

### Admin de Carrera

Con `jefe@prueba.cl` en `/login`.

1. En **Mi carrera**, agregar profesores a la planta docente o quitarlos (E2-09, E2-10).
2. En **Cursos**, crear uno con **Nuevo curso**, junto con sus primeras secciones. Desde el detalle del curso se editan el curso y sus secciones, se desactivan o eliminan, y una sección se pasa a otro profesor con **Traspasar**: el material, la asistencia y las notas siguen con la sección (E2-05 a E2-08, E2-11, E2-13, E2-14, E2-22).
3. En **Secciones**, asignar el profesor de cada sección e inscribir o desinscribir alumnos (E2-12, E2-15 a E2-17).
4. En **Syllabus por aprobar**, revisar la propuesta de syllabus y de cronograma de ICC3003 sección 1 y responder con **Aprobar** o **Rechazar** (E3-07 a E3-09).

### Profesor

Con `profesor@prueba.cl` en `/login`.

1. En **Mis secciones**, ver sus secciones y, en cada una, sus **Alumnos**, sus **Ayudantes y correctores** (asignarlos o quitarlos), sus **Evaluaciones**, el **Libro de notas** y las **Excepciones** (E2-18 a E2-21).
2. En **Evaluaciones**, crear una con **Nueva evaluación**, con ponderaciones que suman 100 %, e ingresar sus notas con **Guardar notas**. Al cambiar una nota oficial se pide el motivo. En **Notas pendientes**, aprobar o rechazar las que ingresaron el ayudante y el corrector (E6-01 a E6-11, E7-01).
3. En **Excepciones** de ICC1001 de 2026-10, cuya acta está cerrada, pedir el cambio de una nota y seguir el estado de la solicitud (E7-06, E7-07).
4. En **Cursos** del rail, entrar a ICC1001 de 2026-20:
   - **Syllabus**: subir un PDF o redactarlo en la plataforma, y enviarlo a aprobación. Con **Proponer cambio** se propone modificar el vigente (E3-01 a E3-03, E3-12, E3-14).
   - **Cronograma**: proponer las unidades y las fechas de la sección (E3-04 a E3-06).
   - **Material**: subir archivos con **Subir archivos**, reemplazarlos o eliminarlos (E4-01 a E4-04).
   - **Asistencia**: registrar una clase con **Registrar clase**, corregir sus marcas y ver el resumen por alumno (E5-01 a E5-04).
   - **Anuncios**: escribir uno con **Publicar anuncio**, editarlo o retirarlo (E8-01 a E8-04).

### Alumno

Con `alumno@prueba.cl` en `/login`.

1. En **Todos los cursos**, entrar a ICC1001 y ver el syllabus vigente (con **Descargar PDF**), el cronograma, el material para descargar, la propia asistencia con su porcentaje y los anuncios de la sección (E3-10, E3-13, E4-05, E4-06, E5-05, E5-06).
2. En **Notas**, ver las notas oficiales y el promedio de cada sección (E6-12).
3. En **Anuncios**, ver juntos los anuncios de todas sus secciones con el acta abierta (E8-05).
4. En **Historial académico**, ver ICC1001 de 2026-10, cerrada y aprobada con su nota final, filtrar por período y descargar el material de ese semestre (E9-01 a E9-05).

### Ayudante y Corrector

Con `ayudante@prueba.cl` o `corrector@prueba.cl` en `/login`.

1. En **Secciones de apoyo**, ver las secciones en que apoyan, con su profesor (E2-18).
2. En **Notas** de ICC1001, ingresar notas. Quedan pendientes hasta que el profesor las aprueba o las rechaza (E6-08).
3. Solo el ayudante: en **Material** de la sección, subir y administrar archivos como el profesor (E4-01 a E4-04).

### Directorio

Con `directorio@example.com` en `/directorio/login`.

1. En **Resumen**, ver los indicadores consolidados de notas, aprobación y asistencia, y filtrarlos por universidad y por período (E10-01 a E10-03).
2. En **Desempeño docente**, comparar a los profesores con los mismos filtros (E10-07).

## Si algo no funciona

| Qué pasa | Qué hacer |
|---|---|
| La página tarda en cargar la primera vez | El servicio está despertando. Esperar cerca de un minuto. |
| "Tu sesión expiró" | Pasaron 15 minutos sin actividad. Volver a iniciar sesión. |
| Los datos de acceso no se aceptan | Revisar que sea el inicio de sesión de esa cuenta (tabla [Dónde entra cada cuenta](#dónde-entra-cada-cuenta)) y la contraseña de la tabla. Después de 5 intentos fallidos hay que esperar 10 minutos. |
| "No pudimos comprobar tu sesión" | No hay conexión con el servicio. Usar **Reintentar**; si sigue, avisar al equipo. |
| Una opción aparece en gris | No tiene funcionalidad en esta entrega ([04-trazabilidad.md](04-trazabilidad.md#opciones-deshabilitadas-en-la-navegación)). |
