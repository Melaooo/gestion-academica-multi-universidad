# Manual de acceso

Cómo entrar a la aplicación en producción y poblarla desde cero, rol por rol, sin ayuda del equipo. Está escrito para el cliente y para quien evalúe la entrega, y describe la aplicación al 17 de noviembre de 2026.

La aplicación parte **vacía**: solo existe la cuenta SuperAdmin. Cada administrador registra las cuentas del nivel siguiente, así que los pasos van en orden: primero el SuperAdmin, después el Admin de Universidad, y así hacia abajo hasta el alumno.

Los nombres, correos, contraseñas, fechas y demás datos los decide quien usa la aplicación. El manual sugiere valores para avanzar rápido, pero se puede usar cualquier otro que cumpla las [reglas de los datos](#reglas-de-los-datos).

## Antes de entrar

| | |
|---|---|
| **Dirección** | <https://berline-grupo04.onrender.com/> |
| **Navegador** | Chrome, Firefox, Edge o Safari en una versión actual, en computador o teléfono. En el teléfono, el menú se abre con el botón de la barra superior. |
| **Primera visita** | El servicio usa el plan gratuito de Render, que se suspende después de 15 minutos sin visitas. Al volver, la primera carga puede tardar cerca de un minuto. Hay que esperar sin recargar; después la aplicación responde con normalidad. |
| **Cierre por inactividad** | La sesión se cierra sola después de 15 minutos sin usar la aplicación. La siguiente acción lleva al inicio de sesión con el aviso "Tu sesión expiró. Inicia sesión nuevamente para continuar". |
| **Datos** | La aplicación parte vacía, salvo el SuperAdmin. Lo que se crea, edita o elimina queda guardado para las siguientes visitas. Si hace falta volver a empezar, el equipo puede vaciar la base, pero eso borra todo lo creado. |

## Dónde entra cada cuenta

Hay tres inicios de sesión, y cada uno acepta solo sus cuentas. Con otra cuenta se recibe un mensaje genérico de datos incorrectos.

| Cuenta | Inicio de sesión | Después de entrar |
|---|---|---|
| Cuentas de una universidad: Admin de Universidad, Admin de Facultad, Admin de Carrera, Profesor, Alumno, Ayudante y Corrector | [`/login`](https://berline-grupo04.onrender.com/login). La dirección principal lleva aquí. | Panel (`/inicio`) |
| Directorio | [`/directorio/login`](https://berline-grupo04.onrender.com/directorio/login) | Resumen consolidado (`/directorio`) |
| SuperAdmin | [`/superadmin/login`](https://berline-grupo04.onrender.com/superadmin/login) | Panel de la plataforma (`/superadmin`) |

Una persona que trabaja en dos universidades tiene una cuenta en cada una.

## Cuenta inicial

Es la única cuenta que ya existe:

| Cuenta | Rol | Contraseña |
|---|---|---|
| `admindemo@demo.cl` | SuperAdmin: ve y administra todas las universidades | `ClaveSecreta7` |

El SuperAdmin no cambia su contraseña desde la aplicación: la cambia el equipo, desde la configuración del servicio. Todas las demás cuentas, incluido el Directorio, la cambian en **Cuenta**, en la barra lateral (E1-29).

## Datos sugeridos

En los pasos, cada sugerencia aparece entre paréntesis. Se puede reemplazar por cualquier otro valor que cumpla las reglas.

| Qué | Sugerencia |
|---|---|
| Universidad | "Universidad Demo", con dominio `udemo.cl` |
| Facultad y carrera | "Facultad de Ingeniería" y "Ingeniería Civil" |
| Curso | ICC1001 "Programación", con una sección de 45 cupos |
| Evaluaciones | "Prueba 1" (40 %) y "Examen" (60 %) |
| Segunda universidad, para comprobar la separación | "Universidad Norte", con dominio `unorte.cl` |
| Contraseña inicial de cada cuenta | `Clave-Demo-2026` |

| Cuenta sugerida | Rol | Quién la registra |
|---|---|---|
| `admin@udemo.cl` | Admin de Universidad | SuperAdmin |
| `decano@udemo.cl` | Admin de Facultad | Admin de Universidad |
| `profesor@udemo.cl` | Profesor | Admin de Universidad |
| `alumno@udemo.cl` | Alumno | Admin de Universidad |
| `ayudante@udemo.cl` | Ayudante | Admin de Universidad |
| `corrector@udemo.cl` | Corrector | Admin de Universidad |
| `jefe@udemo.cl` | Admin de Carrera | Admin de Facultad |
| `admin@unorte.cl` | Admin de Universidad de la segunda universidad | SuperAdmin |
| `directorio@demo.cl` | Directorio, con acceso a las dos universidades | SuperAdmin |

El Profesor, el Alumno, el Ayudante y el Corrector se registran también con sus datos personales:

| Cuenta sugerida | Nombre completo | RUT | Nacionalidad | Dirección |
|---|---|---|---|---|
| `profesor@udemo.cl` | Paula Rojas | 11.111.111-1 | Chilena | Av. Central 100 |
| `alumno@udemo.cl` | Tomás Fuentes | 22.222.222-2 | Chilena | Av. Central 200 |
| `ayudante@udemo.cl` | Camila Soto | 33.333.333-3 | Chilena | Av. Central 300 |
| `corrector@udemo.cl` | Diego Muñoz | 44.444.444-4 | Chilena | Av. Central 400 |

## Reglas de los datos

Lo que la aplicación exige, con cualquier valor que se elija:

| Dato | Regla |
|---|---|
| Dominio de una universidad | No se repite entre universidades. |
| Correo de una cuenta de universidad | Usa el dominio de su universidad, por ejemplo `nombre@udemo.cl`. |
| Correo del Directorio | Puede ser de cualquier dominio, pero la parte antes del arroba no puede ser la del SuperAdmin (`admindemo`). |
| Correo, en general | Cada correo tiene una sola cuenta. |
| Contraseña inicial | Al menos 8 caracteres, no solo números, no una contraseña común y que no se parezca al correo. |
| RUT | Con dígito verificador válido, y sin repetirse en la universidad. |
| Período | El año y el semestre no se repiten en la universidad, y debe cumplirse: inicio < cierre de notas ≤ término. Para recorrer todos los pasos, el período debe incluir el día de hoy, empezar **al menos dos días antes de hoy** y tener el cierre de notas **después de hoy**. Así se pueden ingresar notas en los pasos 5 y 6 y cerrar el acta en el paso 8. |
| Sigla de un curso | No se repite en la carrera. |
| Ponderaciones | Las de una sección suman 100 %. Si no suman 100 %, no hay promedio ni nota final. |
| Fecha de una clase | Dentro del período y no posterior a hoy, y una sola clase por día en cada sección. |
| Syllabus | Un PDF de hasta 10 MB, o un texto redactado de hasta 50.000 caracteres. Es uno de los dos: subir un PDF reemplaza el texto, y al revés; la pantalla lo advierte antes de guardar. |
| Material | Hasta 10 MB por archivo, y se pueden subir varios a la vez. Se aceptan PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV en UTF-8, PNG, JPG, WEBP y ZIP. |

## Cómo se navega

- **Barra lateral (rail):** **Cuenta** (cambiar la contraseña; para el SuperAdmin aparece en gris), **Panel** (el inicio del rol), **Cursos** (los cursos o secciones del rol) y **Salir**, al final. **Calendario**, **Bandeja** y **Ayuda** aparecen en gris: están fuera del alcance de esta entrega.
- **Panel de navegación**, junto al rail: las opciones del rol con que se entró. Dentro de un curso, el profesor y el alumno ven las opciones del curso: **Syllabus**, **Cronograma**, **Material**, **Asistencia** y **Anuncios**.
- Las opciones en gris, marcadas como "Próximamente", no tienen funcionalidad en esta entrega.
- La parte superior muestra dónde se está, con enlaces para volver atrás.
- Los colores dependen de la universidad: cada una elige su paleta al registrarse.

## Poner en marcha la aplicación

Cada paso dice con qué cuenta se entra y qué se crea. Entre paréntesis están las historias de usuario que cubre; sus fichas están en `docs/03-casos-de-uso.md`, en el repositorio. Para cambiar de cuenta se usa **Salir** (E1-02 y E1-11).

### 1. SuperAdmin: la universidad y su administrador

Con la cuenta inicial, en `/superadmin/login` (E1-01).

1. En **Universidades**, usar **Nueva universidad** para registrar una universidad con su nombre, su dominio y una paleta de colores ("Universidad Demo", `udemo.cl`). "Usa ayudantes y correctores" viene activado; si se desactiva, no se pueden registrar ni asignar ayudantes y correctores en los pasos 2 y 5 (E1-03, E1-30).
2. Abrir la universidad y usar **Registrar administrador** con un correo del dominio y una contraseña inicial (`admin@udemo.cl`) (E1-07). En la misma ficha se desactiva o reactiva un administrador (E1-08).
3. En **Universidades** se revisa la lista con el estado de cada una. Desde ahí se edita una universidad, o se desactiva y reactiva. Solo una universidad desactivada y sin nada asociado se puede eliminar (E1-04 a E1-06).

### 2. Admin de Universidad: período, facultad y usuarios

Con el Admin de Universidad del paso 1, en `/login` (E1-10).

1. En **Períodos**, usar **Nuevo período** con el año, el semestre y las tres fechas, según las [reglas del período](#reglas-de-los-datos). Sugerencia: el año en curso, inicio un mes antes de hoy, cierre de notas dos meses después de hoy y término tres meses después de hoy (E2-01, E2-02). Desde la lista, un período se puede desactivar, y uno sin secciones se puede eliminar (E2-04).
2. En **Facultades**, usar **Nueva facultad** ("Facultad de Ingeniería") (E1-12). Abrirla y usar **Registrar administrador** con un correo del dominio (`decano@udemo.cl`) (E1-20). Desde la ficha también se edita y se desactiva (E1-13 a E1-15).
3. En **Usuarios**, usar **Nuevo usuario** para registrar al menos un Profesor, un Alumno, un Ayudante y un Corrector, cada uno con su rol, sus datos personales y una contraseña inicial. Después se pueden editar o desactivar (E1-25 a E1-28).
4. En **Mi universidad** se editan el nombre, el dominio, los roles de apoyo, la asistencia mínima y la paleta (E1-05, E1-09, E1-30).

### 3. Admin de Facultad: carrera y su administrador

Con el Admin de Facultad del paso 2, en `/login`.

1. En **Mi facultad**, usar **Nueva carrera** ("Ingeniería Civil") (E1-16, E1-17).
2. Abrir la carrera y usar **Registrar administrador** con un correo del dominio (`jefe@udemo.cl`) (E1-21). Desde ahí también se editan o desactivan la carrera y sus administradores (E1-18, E1-19, E1-22 a E1-24).

### 4. Admin de Carrera: curso, sección, profesor y alumnos

Con el Admin de Carrera del paso 3, en `/login`.

1. En **Mi carrera**, usar **Agregar profesores** para sumar al profesor del paso 2 a la planta docente. Solo un profesor de la planta se puede asignar a una sección (E2-09, E2-10).
2. En **Cursos**, usar **Nuevo curso** con su nombre, su sigla, el período del paso 2, la cantidad de secciones y los cupos de cada una (ICC1001 "Programación", una sección de 45 cupos) (E2-05, E2-11). Desde el detalle del curso se editan el curso y sus secciones, se desactivan o eliminan, y una sección se pasa a otro profesor con **Traspasar** (E2-06 a E2-08, E2-13, E2-14, E2-22).
3. En **Secciones**, asignar el profesor a la sección, y con **Inscribir alumnos** inscribir al alumno del paso 2 (E2-12, E2-15 a E2-17).

### 5. Profesor: apoyo, syllabus y el curso

Con el profesor del paso 2, en `/login`.

1. En **Mis secciones**, abrir la sección. En **Ayudantes y correctores**, asignar al Ayudante y al Corrector del paso 2 (E2-18 a E2-21).
2. En **Cursos** del rail, entrar al curso:
   - **Syllabus**: con **Crear syllabus**, subir un PDF o redactarlo en la plataforma, y usar **Enviar a aprobación** (E3-01, E3-03, E3-14).
   - **Cronograma**: con **Agregar unidad** y **Agregar actividad**, proponer las unidades y las actividades de la sección, con fechas dentro del período, y usar **Enviar a aprobación**. **Guardar borrador** lo guarda sin enviarlo (E3-04 a E3-06).
   - **Material**: subir archivos con **Subir archivos**, reemplazarlos o eliminarlos (E4-01 a E4-04).
   - **Asistencia**: registrar una clase con **Registrar clase**, con fecha de hoy o anterior, corregir sus marcas y ver el resumen por alumno (E5-01 a E5-04).
   - **Anuncios**: escribir uno con **Publicar anuncio**, editarlo o retirarlo (E8-01 a E8-04).
3. En **Mis secciones**, usar **Evaluaciones** de la sección:
   - Crear al menos dos con **Nueva evaluación**, que pide el nombre y una fecha opcional ("Prueba 1" y "Examen"). Desde la lista se editan o eliminan (E6-01 a E6-04).
   - En el bloque **Ponderaciones**, debajo, escribir el porcentaje de cada una y usar **Guardar ponderaciones** (40 y 60). El botón se habilita solo cuando suman 100 %. Sin este paso la sección no tiene promedio, y el alumno no lo verá en el paso 7 (E6-05).
   - En una de ellas, usar **Ingresar notas**, escribir la nota del alumno y usar **Guardar notas**. En **Libro de notas** se ven todas las notas de la sección. Al cambiar una nota oficial se pide el motivo (E6-06, E6-07, E7-01, E7-02).

Con el Admin de Carrera, en **Syllabus por aprobar**, aparecen las dos propuestas: el syllabus del curso y el cronograma de la sección. Hay que abrir y responder cada una (E3-07 a E3-09):

- Para aprobarla, usar **Aprobar syllabus** o **Aprobar cronograma** y confirmar.
- Para rechazarla, usar **Rechazar con observaciones**, escribir el motivo, que es obligatorio, y usar **Rechazar propuesta**.

Para seguir el recorrido, las dos deben quedar aprobadas: el alumno ve solo lo aprobado (paso 7). Al volver como profesor, el estado de cada propuesta aparece en el curso (E3-10), y el syllabus aprobado queda como vigente (E3-02). Una propuesta rechazada muestra el motivo: el profesor la corrige y la vuelve a enviar con **Enviar a aprobación** (E3-11). Con **Proponer cambio** se propone modificar el syllabus vigente (E3-12).

### 6. Ayudante y Corrector: notas pendientes y material

Con el Ayudante o el Corrector del paso 2, en `/login`.

1. En **Secciones de apoyo**, ver la sección con su profesor (E2-18).
2. En **Notas** de la sección, ingresar la nota del alumno en la otra evaluación. Queda pendiente hasta que el profesor la revisa (E6-08).
3. Solo el Ayudante: en **Material** de la sección, subir y administrar archivos como el profesor (E4-01 a E4-04).

Con el profesor, en **Evaluaciones** de la sección, usar **Notas pendientes** y **Aprobar** la nota que ingresó el ayudante o el corrector (E6-09, E6-10). Desde ese momento es oficial, y el alumno ve las dos notas y el promedio en el paso 7.

**Rechazar** se prueba aparte, con otra nota: una nota rechazada no se publica ni entra al promedio, y quien la ingresó la ve rechazada y puede ingresarla de nuevo (E6-11).

### 7. Alumno: el curso y sus notas

Con el alumno del paso 2, en `/login`.

1. En **Todos los cursos**, entrar al curso y ver el syllabus aprobado (si fue redactado en la plataforma, **Descargar PDF** abre la impresión del navegador: ahí se elige guardar como PDF en el destino, cuyo nombre cambia según el navegador), el cronograma, el material para descargar, la propia asistencia con su porcentaje y los anuncios (E3-13, E4-05, E4-06, E5-05, E5-06).
2. En **Notas**, ver las dos notas oficiales y el promedio de la sección (E6-12).
3. En **Anuncios**, ver juntos los anuncios de todas sus secciones con el acta abierta (E8-05).

### 8. Cierre del acta, excepciones e historial

El acta de una sección se cierra sola al terminar el día de la fecha de cierre de notas de su período (E7-05, E7-11). Para no esperar esa fecha:

1. Con el Admin de Universidad, en **Períodos**, editar el período y poner ayer como fecha límite de cierre de notas (E2-03). La columna «Actas» pasa a «Cerradas». Para reabrirlas, se vuelve a poner una fecha futura.
2. Con el Admin de Facultad: en **Actas**, ver la sección cerrada. En **Auditoría**, revisar los problemas pendientes y el historial de cambios de notas con su motivo (E7-02 a E7-04).
3. Con el profesor: en **Excepciones** de la sección, pedir el cambio de una nota con **Enviar solicitud** y seguir su estado (E7-06, E7-07).
4. Con el Admin de Facultad: en **Excepciones**, revisar la solicitud pendiente y aprobarla o rechazarla con su motivo (E7-08 a E7-10).
5. Con el alumno: en **Historial académico**, ver el curso con su nota final y su resultado, filtrar por período y abrir el material de ese semestre (E9-01 a E9-05).

### 9. Reportes

- Con el Admin de Facultad: en **Reportes**, ver las notas por curso y por sección (E10-04).
- Con el Admin de Universidad: en **Rendimiento por facultad** y **Rendimiento por carrera**, comparar promedios, aprobación y asistencia (E10-05, E10-06). Con más de una facultad o carrera, la comparación tiene más sentido.
- Con el SuperAdmin: los mismos reportes de cualquier universidad, eligiéndola en el selector (E10-05, E10-06).

### 10. Segunda universidad y Directorio

Con la cuenta inicial, en `/superadmin/login`.

1. Registrar una segunda universidad y su administrador, como en el paso 1 ("Universidad Norte", `unorte.cl`, `admin@unorte.cl`). Al entrar con esa cuenta en `/login` no aparece nada de la primera universidad.
2. En **Directorio**, usar **Nuevo Directorio** con un correo, una contraseña inicial y al menos una universidad (`directorio@demo.cl`, con las dos). Desde la lista se le cambian las universidades con **Editar**, o se desactiva y reactiva (E1-31).
3. Con el Directorio, en `/directorio/login`: en **Resumen**, ver los indicadores consolidados de notas, aprobación y asistencia, y filtrarlos por universidad y por período (E10-01 a E10-03). En **Desempeño docente**, comparar a los profesores con los mismos filtros (E10-07). Como las demás cuentas, el Directorio cambia su contraseña en **Cuenta**.

## Si algo no funciona

| Qué pasa | Qué hacer |
|---|---|
| La página tarda en cargar la primera vez | El servicio está despertando. Esperar cerca de un minuto. |
| "Tu sesión expiró" | Pasaron 15 minutos sin actividad. Volver a iniciar sesión. |
| Los datos de acceso no se aceptan | Revisar que sea el inicio de sesión de esa cuenta (tabla [Dónde entra cada cuenta](#dónde-entra-cada-cuenta)) y su contraseña. Después de 5 intentos fallidos hay que esperar 10 minutos. |
| Un dato no se acepta al registrar | Revisar las [reglas de los datos](#reglas-de-los-datos): el mensaje junto al campo dice cuál no se cumple. |
| No se pueden ingresar notas: «El acta de la sección está cerrada.» | Ya pasó la fecha de cierre de notas del período. El Admin de Universidad la cambia a una fecha futura en **Períodos**. |
| No aparece un período, un profesor o un alumno para elegir | Falta un paso anterior: el período lo crea el Admin de Universidad, el profesor debe estar en la planta docente y el alumno debe estar registrado en la universidad. |
| No se puede registrar o asignar un ayudante o un corrector | La universidad no usa roles de apoyo. El Admin de Universidad los activa en **Mi universidad**. |
| "No pudimos comprobar tu sesión" | No hay conexión con el servicio. Usar **Reintentar**; si sigue, avisar al equipo. |
| Una opción aparece en gris | No tiene funcionalidad en esta entrega. |
