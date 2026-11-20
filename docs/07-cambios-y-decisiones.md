# Cambios y decisiones

Qué cambió respecto de los informes de las Entregas 2 a 4, qué se decidió al implementar las historias de E1 a E10, incluidos los cambios solicitados por el cliente (E1-30, E3-14 y E7-11), y qué queda pendiente. Las decisiones de cada historia también están en los comentarios de su tarjeta y en su ficha de [03-casos-de-uso.md](03-casos-de-uso.md).

## Resumen

| Tema | Antes | Ahora |
|---|---|---|
| [Roles](#roles) | Entregas 2 y 3: Super Usuario, Director, Coordinador, Administrativo de Facultad | Informe 4: SuperAdmin y Admins de Universidad, Facultad y Carrera |
| [Alcance del SuperAdmin](#alcance-del-superadmin) | Solo administra universidades y sus administradores (Informe 4, tabla 4.3) | Ve y opera en todas las universidades |
| [Eliminar o desactivar](#eliminar-o-desactivar) | Seis historias decían "eliminar o desactivar" sin definir cuál | Siempre se desactiva; solo se elimina lo desactivado y sin nada asociado |
| [Contraseña inicial](#cuentas-y-contraseña-inicial) | Ninguna historia decía cómo obtiene su contraseña un usuario nuevo | La escribe quien lo registra; cambiarla es la nueva historia E1-29 |
| [Sesión](#inicio-de-sesión) | Expiración por inactividad, sin un plazo definido (Entrega 3, sección 4.2) | La sesión vence tras 15 minutos sin actividad, y la aplicación lleva al login con un aviso |
| [Paleta de colores](#universidades) | Los informes no la contemplaban; la pidió el cliente (E1-30) | El Admin de Universidad elige una de seis paletas predefinidas, que cambian el acento y el rail de las pantallas de su universidad |
| [Syllabus](#syllabus-y-estructura) | Documento estandarizado, sin formato definido | Un PDF o un texto redactado en la plataforma (E3-14) por curso, con versiones aprobadas y reemplazadas |
| [Períodos](#períodos-académicos) | Período con nombre (criterio de E2-01) | Período identificado por año y semestre, por ejemplo `2026-20` |
| [Cursos y secciones](#cursos-y-secciones) | Crear curso y crear sección como pasos separados | El curso se crea con sus primeras secciones, numeradas desde 1 |
| [Material](#material-del-curso) | Material agrupado por curso, en un almacenamiento de archivos aparte (Entregas 2 y 3) | Material de cada sección, en la base de datos, con una lista de tipos aceptados y un registro de lo que se hace con él |
| [Asistencia](#asistencia) | Asistencia por clase con un campo `presente` (Entrega 3, figura 4); las tarjetas no definían qué es una clase | Una clase por sección y fecha, con las marcas Presente, Ausente y Justificado. El porcentaje es de presentes sobre las clases en que cada alumno tiene marca, y Justificado cuenta como ausencia |
| [Evaluaciones y notas](#evaluaciones-y-notas) | La Épica 6 no definía qué es una ponderación válida ni cómo se calcula el promedio | Ponderaciones de toda la sección que suman 100 %, escala de 1,0 a 7,0, estados Pendiente, Oficial y Rechazada, y un promedio ponderado sobre lo ya evaluado |
| [Cierre de actas](#cierre-de-actas) | El Admin de Facultad cerraba el acta a mano (E7-05) | El acta se cierra sola al terminar el día de cierre de notas del período, con las fechas de cada universidad (cambios del cliente en E7-05 y E7-11) |
| [Historial de cambios de notas](#historial-de-cambios-de-notas) | E7-01 no decía cuándo se pide el motivo ni qué cuenta como modificación | Un motivo por cada nota oficial que cambia de valor, en un registro inmutable |
| [Auditoría del curso](#auditoría-del-curso-e7-03) | E7-03 no definía qué es un problema pendiente | Una revisión por sección que marca los problemas antes del cierre, con la asistencia mínima de cada universidad (70 % por defecto) |
| [Excepciones de notas](#excepciones-de-notas) | Las tarjetas no decían qué notas admiten una excepción ni cuántas solicitudes puede tener una nota | Solo notas oficiales y con el acta cerrada, una solicitud pendiente por nota, y si el acta se reabre la solicitud se aplica sola |
| [Anuncios](#anuncios-del-curso) | Las tarjetas no decían si eliminar borra el anuncio ni qué secciones reúne la lista del alumno | Retiro lógico, solo el autor que sigue asignado edita o retira, y la lista del alumno reúne sus secciones con inscripción activa y acta abierta |
| [Historial académico](#historial-académico-e9) | Las tarjetas no definían qué entra al historial ni cómo se calcula la nota final | Una sección entra cuando el acta está cerrada; la nota final se calcula al consultar, no se guarda, y se agrega si aprobó, con la regla de los reportes (E9-01 a E9-03) |
| [Despliegue](#despliegue) | Frontend estático aparte y archivos en S3 (Entrega 3) | Un solo servicio en el mismo origen; los archivos en la base de datos |
| [Datos de prueba](#datos-de-prueba) | Nunca se cargaban en Render, porque sus contraseñas están en el repositorio | Se cargan en Render con `preparar_demo`, y `DJANGO_RESET_DEMO` limpia la base antes de una demo |
| [Proceso](06-proceso.md#cambios-respecto-al-informe-4) | Reparto por capa (P1 a P8) | Grupos full-stack por épica |
| [Reportes y el Directorio](#reportes-y-el-directorio-épica-10) | El Directorio del Informe 4 (tabla 4.4) no tenía código | Rol propio, sin universidad, con acceso a varias a la vez; login propio; resumen consolidado y reporte de desempeño docente (E10-01 a E10-03, E10-07) |
| [Reportes de notas y rendimiento](#reportes-de-notas-y-rendimiento-e10-04-a-e10-06) | Las tarjetas no definían cómo se calcula un promedio de grupo, qué es aprobar ni qué cuenta como asistencia | Un acuerdo común de indicadores: promedio de los promedios por inscripción, aprobación con el promedio redondeado a un decimal, asistencia con el mismo cálculo del resto del proyecto (el justificado cuenta como falta), y el período por defecto (E10-04 a E10-06) |

## Roles

Los roles de las Entregas 2 y 3 se reemplazaron por los del Informe 4: el Director de Carrera y el Coordinador de Carrera pasan a ser el Admin de Carrera, el Administrativo de Facultad pasa a ser el Admin de Facultad, y se agrega el Admin de Universidad. La equivalencia completa está en [02-roles-y-permisos.md](02-roles-y-permisos.md#equivalencia-con-los-roles-de-las-entregas-2-y-3).

La Entrega 3 decía que el ayudante no ingresa notas. El Informe 4 lo cambió: ayudante y corrector ingresan notas que quedan pendientes hasta que el profesor las valida (E6-08 a E6-11).

## Alcance del SuperAdmin

El Informe 4 (tabla 4.3) limitaba al SuperAdmin a administrar las universidades y a sus administradores, y la idea inicial del equipo era separarlo de los datos académicos por privacidad. Se cambió para que alguien tenga acceso total: el SuperAdmin ve y hace todo en todas las universidades. El filtro común por universidad le devuelve todo, y `HasRole` siempre lo deja pasar. Está registrado en la tarjeta E1-03.

No hace lo que depende de tener una carrera, una sección o una inscripción propias, como "Mi carrera", la planta docente, las inscripciones o las pantallas del Profesor y del Alumno ([02-roles-y-permisos.md](02-roles-y-permisos.md#permisos-implementados)).

## Eliminar o desactivar

Seis historias decían "eliminar o desactivar": E1-06, E1-15, E1-19, E2-04, E2-08 y E2-14. Se decidió una opción mixta, registrada en la tarjeta E1-06, que vale para todas:

- Siempre se puede desactivar. Lo desactivado no admite operaciones nuevas (la API responde 409), sigue apareciendo en las consultas con su estado y se puede reactivar.
- Solo se elimina lo que ya está desactivado y no tiene nada asociado, por ejemplo algo creado por error. Si tiene datos asociados, la API responde 409 e indica que solo se puede desactivar.
- Desactivar algo afecta lo que depende de ello: una universidad desactivada deja sin acceso a sus usuarios, y una facultad o carrera desactivada deja sin acceso a su administrador.

Casos particulares:

- Un Admin de Universidad desactivado se puede eliminar, y se libera su correo (E1-08).
- Una sección solo se elimina si es la última de su curso y período, para que las secciones sigan numeradas de 1 a n (E2-14).
- Los usuarios de universidad y los Admins de Carrera solo se desactivan y reactivan, que es lo que piden E1-24 y E1-28.

## Cuentas y contraseña inicial

- Todos inician sesión con el correo. El nombre de usuario se calcula con la parte antes del arroba y es único dentro de cada universidad, porque una persona que está en dos universidades tiene una cuenta en cada una (criterio 5 de E1-25).
- Cada cuenta pertenece a una universidad y su correo es del dominio de esa universidad. El SuperAdmin no tiene universidad, y SuperAdmin es un rol, no el superusuario de Django.
- Quien registra una cuenta escribe su contraseña inicial, que debe pasar los validadores de Django. Vale para E1-07, E1-20, E1-21 y E1-25. Para que el usuario la cambie se agregó la historia E1-29: cada usuario, salvo el SuperAdmin, la cambia en `/mi-cuenta/contrasena`, y el panel se lo sugiere en cada inicio de sesión institucional.
- El SuperAdmin de producción se crea con el comando `crear_superadmin` o con las variables `DJANGO_SUPERADMIN_EMAIL` y `DJANGO_SUPERADMIN_PASSWORD` al desplegar.
- Los datos personales son los que permitió el cliente (Entrega 2, tabla 3.4.1): nombre completo, correo, nacionalidad, RUT y dirección. El RUT se valida con su dígito verificador y no se repite dentro de la universidad.

## Inicio de sesión

- El SuperAdmin tiene su propio inicio de sesión (`/superadmin/login`), separado del institucional (`/login`). Están registrados en las tarjetas E1-01 y E1-10.
- Los dos exigen CSRF, comparten el límite de 5 intentos fallidos cada 10 minutos por correo e IP y responden siempre el mismo mensaje genérico.
- `GET /api/accounts/session/` es público y responde siempre 200, para que la consola del navegador no muestre errores 403 (ítem 6 de la Definition of Done).
- La sesión vence tras 15 minutos sin actividad, como pedía la Entrega 3 (sección 4.2), que no fijaba el plazo. Cada solicitud a la API vuelve a contar los 15 minutos. Una vez vencida, la API responde 403, el frontend vuelve a consultar la sesión para distinguirlo de una acción sin permiso y lleva al login de la cuenta con el aviso "Tu sesión expiró" (el del SuperAdmin ya lo hacía desde E1-01).

## Universidades

- El dominio se guarda en minúsculas y nunca se repite, ni con una universidad desactivada, porque los correos de sus usuarios lo siguen usando. Una universidad tiene un solo dominio.
- El nombre solo no se repite entre universidades activas.
- Si cambia el dominio, cambia también el correo de todos sus usuarios, y la pantalla lo advierte antes de guardar (E1-05).
- Una universidad puede tener varios Admins de Universidad (E1-07).
- Los roles de apoyo son un solo ajuste para ayudantes y correctores, activado por defecto, que llega en la sesión de todos los usuarios (E1-09).
- **Paleta de colores (E1-30, cambio del cliente):** el Admin de Universidad elige entre seis paletas predefinidas, no un color libre, para que el contraste quede revisado de antemano. Cambian los colores de acento y el rail: se comparó con una versión que solo cambiaba el acento y dejaba el rail navy, y se eligió esta, que refleja más la identidad de cada universidad. Terracota conserva el rail navy del Figma. La paleta llega en la sesión, como los roles de apoyo, y se aplica en todas las pantallas de los usuarios de la universidad. El login, el SuperAdmin y el Directorio usan los colores por defecto. El SuperAdmin también la elige al registrar una universidad y al editarla.

## Períodos académicos

- El criterio de E2-01 pedía un nombre. El período se identifica por año y semestre, como `2026-20` para el segundo semestre de 2026, y no se repite en la universidad.
- Las fechas deben cumplir: inicio < cierre de notas ≤ término. La fecha de cierre de notas es la que usará el cierre de actas (E7).
- El estado que se muestra se calcula: Vigente, Por comenzar, Terminado o Desactivado (E2-02).

## Cursos y secciones

- El curso se crea con sus primeras secciones, en el período elegido, en una sola operación (E2-05 y E2-11).
- Las secciones se numeran de 1 a n sin huecos: una nueva queda al final, y solo se elimina la última. El máximo es de 20 secciones por curso y período, con 1 a 200 cupos cada una.
- La sigla se guarda en mayúsculas y no se repite dentro de la carrera, ni con un curso desactivado.
- El syllabus es del curso y la estructura, las inscripciones y los ayudantes son de la sección; nada de eso es del profesor. Por eso el traspaso (E2-22) solo cambia el profesor responsable, y el nuevo sigue con todo.
- Desinscribir a un alumno desactiva su inscripción en vez de borrarla, para conservar el historial (E2-17).

## Syllabus y estructura

El reparto de la Entrega 5 dejaba pendientes los estados de las propuestas y cómo se reemplaza la versión vigente. Se definió:

- **Estados:** Borrador, En revisión, Aprobada, Rechazada y Reemplazada. Solo se editan en Borrador o Rechazada, y solo se revisan En revisión.
- **Versiones:** cada versión es una fila. La aprobada es la vigente, y al aprobar otra pasa a Reemplazada y queda como historial. Así el producto conserva las versiones por las que preguntaba la Q4 de la Entrega 2.
- **Una propuesta abierta a la vez** por curso (syllabus) o por sección (estructura).
- **Corregir un rechazo** reutiliza la misma propuesta y conserva el motivo hasta el siguiente rechazo (E3-11).
- **Cambio al syllabus vigente:** la nueva propuesta parte con una copia del PDF o del texto vigente y exige el motivo del cambio (E3-12). La estructura funciona igual, copiando sus unidades y su cronograma.
- **Syllabus en PDF o redactado:** el syllabus es el PDF estandarizado del curso o, desde E3-14 (cambio del cliente), un texto en Markdown redactado en la plataforma. Un curso no tiene dos syllabus: cada versión es un PDF o un texto, y guardar uno borra el otro de la propuesta. El texto tiene hasta 50.000 caracteres y se puede descargar como PDF con la impresión del navegador, para que el PDF se vea igual que la pantalla sin otra librería. La aplicación no revisa lo que dice; lo revisa el Admin de Carrera. Sí le quita lo que no es texto: además de lo que ejecuta código, los formularios, los estilos, las clases y los id de la plataforma, y las imágenes, el video y el audio, que se cargarían desde otro sitio. Se agregó en la revisión del PR #99, y un syllabus con imágenes se sube como PDF.
- **Quién edita el syllabus:** solo quien dicta el curso ahora, con una sección activa en un período activo. Lo consultan todos los profesores con una sección del curso.

## Material del curso

Decisiones de la Épica 4:

- **Por sección:** el material es de la sección, como dicen las tarjetas, y no del curso ni de quien lo sube. Al traspasar la sección (E2-22), sigue con ella.
- **En la base de datos:** igual que el PDF del syllabus, porque el disco de Render se borra en cada despliegue. Cada archivo pesa a lo más 10 MB, porque la base Free tiene 1 GB para todo.
- **Tipos aceptados:** PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV en UTF-8, PNG, JPG, WEBP y ZIP. El backend revisa la extensión y los primeros bytes del archivo, y fija el tipo; el que informa el navegador no cuenta. PDF e imágenes se abren en otra pestaña y el resto se descarga, para que un archivo subido no pueda ejecutar código en la página.
- **Quién:** el profesor de la sección y su ayudante suben, consultan, reemplazan y eliminan, mientras la cuenta conserve el rol Profesor o Ayudante. El ayudante sube, reemplaza y elimina solo si la universidad usa roles de apoyo (E1-09); si no, solo consulta y abre, y lo demás responde 409, igual que al ingresar notas. El corrector y el Admin de Carrera no tienen acceso, y el SuperAdmin no tiene secciones propias, como en el syllabus.
- **Lo desactivado:** solo se publica, reemplaza o elimina en una sección activa de un período activo, con su universidad, facultad, carrera y curso activos. El material de las secciones pasadas queda como estaba y se sigue consultando, también para el historial (E9-04 y E9-05).
- **Nombres repetidos:** se permiten y se numeran, sin distinguir mayúsculas: `guia.pdf`, `guia-1.pdf`, `guia-2.pdf`. Cada material guarda de qué nombre salió su número, así que una copia descargada y vuelta a subir sigue la numeración (`guia-2.pdf`), y un número que ya venía en el nombre se respeta (`clase-3-1.pdf`).
- **Varios archivos a la vez:** la pantalla los sube de a uno, en orden, y muestra cuáles quedaron y por qué no los demás; la API recibe uno por solicitud. No hay botón para reintentar: lo que no se subió se vuelve a elegir.
- **Registro:** cada subida, reemplazo y eliminación queda en `MaterialEvent`, con el archivo, quién y cuándo, sin copiar el contenido. No tiene pantalla. Una sección o una cuenta con registro no se pueden borrar, solo desactivar.
- **Reemplazar (E4-03):** sobrescribe el archivo en la misma fila, sin guardar el anterior. Puede ser de otro tipo aceptado. Se conservan quién lo publicó y cuándo, y se agregan quién lo reemplazó y cuándo, que la lista muestra bajo la fecha de publicación. No pide confirmación, porque elegir el archivo ya es la acción.
- **Eliminar (E4-04):** borra la fila con su archivo, después de confirmar en un diálogo que nombra el archivo. No hay papelera: lo que pasó queda solo en el registro, para no ocupar espacio con archivos que nadie ve.
- **El alumno (E4-05 y E4-06):** ve y descarga el material de las secciones donde tiene una inscripción activa, también las de períodos anteriores y las desactivadas, como el syllabus; al desinscribirse deja de verlo. A diferencia del syllabus, la inscripción cuenta solo mientras la cuenta tenga el rol Alumno, la misma regla que se aplica al profesor y al ayudante con sus roles. Lo ve en la misma pantalla del panel del curso, sin quién subió o reemplazó cada archivo, solo cuándo. La API dice en `viewer` si quien pide es del equipo de la sección o alumno, porque una cuenta puede ser profesora en una sección y alumna en otra.
- **Desde el historial (E9-04 y E9-05):** el material de una sección anterior se abre desde el historial del alumno, con la misma pantalla y la misma API, sin endpoint nuevo: la inscripción activa ya da acceso a las secciones de períodos anteriores. La ruta es `/mi-historial/<id>/material` y su breadcrumb vuelve al historial. No es una regla nueva: lo que se agregó es el camino desde el historial.

## Asistencia

Las tarjetas de la Épica 5 hablan de "una clase o fecha" y de "una marca" sin definirlas, y la Entrega 3 (figura 4) solo guardaba si el alumno estaba presente. Para la Épica 5 se definió:

- **Clase:** una por sección y fecha. Dos clases el mismo día, por ejemplo cátedra y ayudantía, no se registran por separado. La clase es de la sección: al traspasarla (E2-22), sigue con ella.
- **Marcas:** Presente, Ausente y Justificado. En el porcentaje (E5-04, E5-06 y los reportes de la Épica 10), Justificado cuenta como ausencia: solo Presente es asistencia, y la diferencia entre Ausente y Justificado queda en el registro. Con E5-01 se había definido que Justificado contaba como asistencia; se cambió al probar E5-04.
- **Registrar (E5-01):** todo alumno inscrito queda con una marca. La pantalla parte sin marcas, para que ninguna quede puesta por defecto, y no guarda mientras falte alguna. No se registra una clase en una sección sin alumnos inscritos.
- **Fecha:** dentro del período de la sección y nunca posterior a hoy, en la hora de Chile.
- **Una fecha ya registrada no se vuelve a registrar:** responde un error en la fecha. Sus marcas se corrigen desde la consulta por clase (E5-03), como dice el PERT de la Épica 5 en el Informe 4.
- **Quién:** el profesor responsable de la sección registra, corrige y consulta la de todos, mientras la cuenta tenga el rol Profesor, como dicen las tarjetas. El alumno inscrito ve solo la suya (E5-05 y E5-06). El ayudante, el corrector y el Admin de Carrera no ven la asistencia, y el SuperAdmin no tiene secciones propias.
- **Lo desactivado:** como el material, solo se registra en una sección activa de un período activo, con su universidad, facultad, carrera y curso activos. Lo registrado se sigue consultando.
- **Período que todavía no empieza:** no recibe clases (409), porque ninguna fecha cabe entre su inicio y hoy. La pantalla dice cuándo comienza en vez de ofrecer el formulario. Se agregó en la revisión del #73.
- **Alumnos que cambian:** la consulta de una clase (E5-02) muestra a los inscritos hoy, como el libro de notas. Quien se inscribió después de la clase aparece sin registro, y quien se desinscribió no aparece, aunque su marca se conserva.
- **Corregir (E5-03):** desde la consulta de la clase, en la misma pantalla, se cambian las marcas y se guardan juntas. Solo se corrigen marcas: la fecha de una clase no cambia y una clase no se elimina. A quien no tenía marca, porque se inscribió después, se le puede dar una; a nadie se le quita. Lo desactivado no admite correcciones, igual que al registrar.
- **Registro de las correcciones:** cada cambio de una marca queda en `AttendanceEvent`, con la marca anterior, la nueva, quién y cuándo, sin pantalla y sin pedir un motivo. Darle marca a quien no tenía no queda registrado.
- **Resumen por alumno (E5-04):** en una pantalla aparte, cada alumno inscrito con sus presentes, ausentes, justificados, clases sin registro y porcentaje. No muestra un total de la sección.
- **Porcentaje:** presentes sobre las clases en que el alumno tiene marca, como entero; Justificado cuenta como ausencia. Quien se inscribió después no pierde por las clases anteriores, y sin marcas no hay porcentaje. No hay un mínimo de asistencia, porque ninguna tarjeta lo define. El cálculo está en `attendance.services`: lo usan E5-04 y E5-06, y lo pueden usar los reportes de la Épica 10.
- **Lo que ve el alumno (E5-05 y E5-06):** en la misma pantalla del profesor, como el material: la API dice en `viewer` cómo entra cada cuenta a la sección. Ve su porcentaje, sus presentes, ausentes y justificados, y su marca en cada clase; las clases anteriores a su inscripción aparecen sin registro, y una marca corregida dice cuándo, sin decir quién ni cuál era la anterior. Ve las secciones donde tiene inscripción activa, también de períodos anteriores y desactivadas, como el material.
- **Panel del curso:** "Asistencia" está activa para el profesor y el alumno.
- **Panel del Alumno:** se quitó "Asistencia", que venía deshabilitada del Figma junto a "Notas". El alumno ve su asistencia en el panel de cada curso (E5-05 y E5-06), así que ese ítem no tenía a dónde llevar: quedaba deshabilitado para siempre. A diferencia de las notas (E6-12), ninguna historia pide ver la asistencia de todas las secciones en una sola pantalla.

## Evaluaciones y notas

La Épica 6 dejaba abiertos qué es una ponderación válida y cómo se calcula el promedio. Se definió:

- **Evaluación:** pertenece a una sección y tiene nombre y una fecha opcional. El nombre no se repite dentro de la sección, sin distinguir mayúsculas.
- **Ponderaciones:** se definen para toda la sección a la vez y deben sumar exactamente 100 %. Si no suman, no se guarda ninguna y se conserva la anterior. Una evaluación sin ponderación no entra al promedio.
- **Evaluaciones que cambian:** al eliminar una evaluación ponderada, o al dejar de sumar 100 % por otra causa, las ponderaciones quedan inválidas y el promedio no se calcula hasta que el profesor las vuelva a definir.
- **Secciones desactivadas:** se consultan, pero no admiten crear, editar ni eliminar evaluaciones ni cambiar sus ponderaciones.
- **Escala de notas:** de 1,0 a 7,0 con un decimal, igual para todas las universidades. La tarjeta E6-06 habla de la escala «definida por la universidad», pero ninguna historia permite configurarla.
- **Estados de una nota:** Pendiente, Oficial y Rechazada. Hay una sola nota por alumno y evaluación. La del profesor es oficial desde que la ingresa y reemplaza a una pendiente o rechazada; la de un ayudante o corrector queda Pendiente hasta que el profesor la aprueba o la rechaza (E6-08 a E6-11).
- **Nota rechazada:** no se publica ni entra al promedio. Quien la ingresó la ve marcada como rechazada y puede ingresarla de nuevo, con lo que vuelve a Pendiente. Un ayudante o corrector no puede cambiar una nota ya oficial ni una que ingresó otra persona, aunque siga pendiente o rechazada.
- **Eliminar una evaluación:** solo si no tiene notas, porque borrarla se llevaría las notas de los alumnos. Con notas responde 409.
- **Ayudantes y correctores:** ingresan notas solo en las secciones donde fueron asignados, si la universidad usa roles de apoyo (E1-09) y mientras la sección esté activa.
- **Promedio:** es ponderado y se calcula al consultar, sobre lo ya evaluado: se divide por la suma de las ponderaciones de las evaluaciones que tienen nota oficial. Con todas las notas, esa suma es 100 %. Se muestra con dos decimales y junto al porcentaje evaluado. No se calcula si las ponderaciones no suman 100 % ni mientras el alumno no tenga ninguna nota ponderada.
- **Libro de notas (E6-07):** muestra las notas pendientes y rechazadas distinguidas por su estado; solo las oficiales cuentan en el promedio.
- **Mis notas (E6-12):** el alumno ve solo sus notas oficiales. Las pendientes y las rechazadas no aparecen, ni siquiera como notas sin valor.
- **Fecha de cierre de notas:** las historias de la Épica 6 no la exigen. La usa el cierre de actas (ver [Cierre de actas](#cierre-de-actas)).

## Cierre de actas

Por pedido del cliente, E7-05 pasó de un cierre manual del Admin de Facultad a uno automático. Se definió:

- **Cuándo se cierra:** al terminar el día de la fecha de cierre de notas del período, en la hora de Chile. Se usa la fecha, sin hora.
- **Cómo se calcula:** por fecha, al consultar. No hay tarea programada ni estado guardado: el plan gratis de Render duerme el servicio, y una tarea podría no correr a tiempo. Por eso, si la fecha se atrasa, el acta se reabre.
- **Por universidad (E7-11):** el cliente pidió además, como cambio, que el cierre sea común para las secciones de cada universidad y con fechas independientes entre universidades. Ya lo cumple la regla de E7-05, porque cada sección usa la fecha de cierre de notas de su período, y cada período es de una universidad. E7-11 agrega las pruebas de que un cierre no afecta a otros períodos ni a otras universidades, y la columna «Actas» en los períodos del Admin de Universidad, que define la fecha.
- **Qué bloquea:** con el acta cerrada no se puede cambiar nada de las notas, y lo que quedó, queda. No se ingresan notas, no se revisan las pendientes y no se cambian evaluaciones ni ponderaciones, porque todo eso altera el promedio. Una nota pendiente al cierre sigue pendiente y no cuenta. La asistencia y el material no se bloquean.

## Historial de cambios de notas

E7-01 no decía cuándo se pide la justificación ni qué cuenta como modificación. Se definió:

- **Un motivo por nota:** cada nota oficial que cambia de valor lleva el suyo, en su fila de «Ingresar notas». Se decidió en la revisión del PR #80, en vez de uno por guardado: si se corrigen varias a la vez por razones distintas, cada una queda con la suya.
- **Qué es una modificación:** solo cambiar el valor de una nota que ya era oficial. Ingresar una nota nueva, reemplazar una pendiente o rechazada de un ayudante o corrector, o guardar el mismo valor no deja registro.
- **Venga de donde venga:** todo cambio de una nota oficial deja registro. El guardado está en `save_official_grades` (`grades/services.py`), que usan el ingreso de notas y las excepciones: una solicitud aplicada al reabrirse el acta queda con su justificación como motivo y a nombre de quien la pidió, y E7-09 usa la misma función: al aprobar una excepción, el registro lleva la justificación de la solicitud como motivo y a quien la pidió como autor, igual que al aplicarse sola, y quien la autorizó queda en la solicitud. La adaptó el #93, que se integró después del #80. Así `exceptions` sigue usando `grades` sin que `grades` dependa de ella. Se decidió en la revisión del PR #80, para que el historial no tenga saltos.
- **Inmutable:** el registro no se edita ni se borra desde la aplicación ni desde `/admin/`, y una nota con registro no se puede borrar.
- **Alumnos retirados:** el cambio de la nota de un alumno que después se desinscribió sigue en el historial, marcado como «Retirado».
- **Dónde se consulta:** en «Auditoría», por sección, en orden cronológico (E7-02), dentro de la revisión de la sección (E7-03).

## Auditoría del curso (E7-03)

E7-03 no dice qué cuenta como problema pendiente ni cómo se ve la revisión. Se definió:

- **Una pantalla por sección:** `/auditoria/<id>` junta el estado del acta, las notas, la asistencia y los historiales de cambios de notas y de correcciones de asistencia. Se entra desde «Auditoría», junto al historial de E7-02.
- **Problemas pendientes:** una revisión automática, como la de las propuestas de E3, marca lo que conviene resolver antes del cierre: sin evaluaciones, ponderaciones que no suman 100 %, notas pendientes de validación, alumnos sin nota oficial en alguna evaluación, y una sección con alumnos sin clases de asistencia registradas, y alumnos bajo la asistencia mínima.
- **Asistencia mínima:** cada universidad define la suya (`min_attendance`, de 0 a 100, 70 % por defecto), en «Mi universidad» o el SuperAdmin al editarla. La revisión marca a cada alumno inscrito con marcas cuyo porcentaje (E5-04) es menor. Se decidió en la revisión del PR #95; antes ninguna tarjeta definía un mínimo.
- **Asistencia de la sección:** suma las marcas de todos los inscritos y aplica la regla de E5-04 una sola vez, sin promediar los porcentajes de cada alumno, y redondea los ,5 hacia arriba. Sigue el punto 12 del acuerdo de indicadores, como los reportes de E10, para que una sección muestre el mismo porcentaje en todas partes. Se decidió en la revisión del PR #95.
- **Cuándo se cerró:** el acta se cierra al terminar el día de cierre de notas, así que la revisión dice «se cerró al terminar el …», no «cerrada desde el …».
- **Solo consulta:** la revisión no cambia nada ni bloquea el cierre automático (E7-05). El detalle de las notas está en el reporte de la sección (E10-04), al que enlaza.
- **Correcciones de asistencia:** se muestran por primera vez (quedaban en `AttendanceEvent` sin pantalla), en orden cronológico, con la marca anterior y la nueva.
- **Datos de otras apps:** la revisión está en `grades` y lee la asistencia con las funciones de `attendance` (`student_totals`, `attendance_percentage`), sin duplicar sus reglas ni cambiar esa app.

## Excepciones de notas

El Informe 4 respondió la Q2 de la Entrega 2: con el acta cerrada, el profesor pide una excepción para cambiar una nota y el Admin de Facultad la aprueba o la rechaza (E7-06 a E7-10). Las tarjetas no dicen qué notas admiten una excepción, cuántas solicitudes puede tener una nota ni dónde consulta el profesor las suyas. Para E7-06 a E7-10 se definió:

- **Qué nota:** solo una nota oficial. Las pendientes y las rechazadas de un ayudante o corrector no admiten excepción: las resuelve el profesor (E6-09 a E6-11).
- **Nota propuesta:** en la escala de 1,0 a 7,0 con un decimal, y distinta de la nota oficial. La justificación es obligatoria.
- **Una solicitud pendiente por nota:** mientras haya una, no se pide otra para la misma nota (409). Cuando se resuelve se puede pedir otra, y las resueltas se conservan.
- **La nota no cambia:** pedir la excepción no toca la nota oficial. La solicitud guarda la nota que había al pedirla, para que el Admin de Facultad vea el cambio completo (E7-08); la nota cambia solo si la aprueba (E7-09).
- **Quién:** el profesor responsable de la sección, mientras la cuenta tenga el rol Profesor, y solo para notas de alumnos inscritos. El SuperAdmin no tiene secciones propias, así que no pide excepciones.
- **Lo desactivado:** una sección desactivada no recibe solicitudes (409), igual que no recibe notas. Sus notas y sus solicitudes se siguen consultando.
- **Dónde:** en una pantalla de cada sección, a la que se entra desde "Excepciones" en `/mis-secciones`, junto al libro de notas. Muestra las notas oficiales, que son las que admiten una excepción, y debajo las solicitudes de la sección con su estado (E7-07). No hay una lista con las de todas las secciones: el profesor trabaja por sección, como en el resto de "Mis secciones".
- **Las solicitudes son de la sección (E7-07):** se listan todas, de la más reciente a la más antigua, con quién las pidió y, si se resolvieron, quién y cuándo; una aplicada al reabrirse el acta dice cuándo se aplicó. Si la sección se traspasa (E2-22), el profesor nuevo ve las que pidió el anterior y el anterior deja de verlas, como pasa con la asistencia. No cuentan los alumnos que ya no están inscritos.
- **App propia:** las solicitudes están en la app `exceptions`, que usa las notas de `grades` sin que `grades` dependa de ella.
- **Acta cerrada:** la excepción solo se pide con el acta cerrada (E7-05), que además bloquea el ingreso normal de notas. Con el acta abierta responde 409, porque la nota todavía se cambia por el flujo normal.
- **Si el acta se reabre:** ninguna tarjeta define qué pasa con una solicitud pendiente cuando el Admin de Universidad atrasa la fecha de cierre (E2-03) y el acta se reabre. Se decidió en la revisión del PR #81 que se aplica sola: con el acta abierta el profesor ya cambia la nota sin pedir permiso, y si quedara pendiente, el ingreso de notas (E6-06) podría cambiar la nota y aprobarla después (E7-09) pisaría ese cambio. La nota toma el valor propuesto, oficial y a nombre de quien pidió la excepción, como si la hubiera ingresado, y el cambio queda en el historial de la nota con la justificación como motivo (ver [Historial de cambios de notas](#historial-de-cambios-de-notas)). La solicitud pasa a **Aplicada**, un estado propio, porque nadie la aprobó ni la rechazó. Lo hace una señal de `exceptions` sobre el período, en la misma transacción que lo guarda (por eso la edición del período quedó en una transacción): si algo falla, el acta no se reabre. Solo actúa si el acta pasa de cerrada a abierta, y no con `loaddata`. Mientras el acta esté abierta no se piden excepciones nuevas.
- **Pendientes de la facultad (E7-08):** el Admin de Facultad las ve en `/excepciones`, una ruta de primer nivel como `/actas`, con su opción en el panel. Vienen de la más antigua a la más nueva, que es el orden para revisarlas, como las propuestas de syllabus (E3-07). La solicitud de un alumno que ya no está inscrito sigue en la lista, marcada: en la pantalla del profesor esos alumnos no cuentan, pero esta lista es para resolver, y una solicitud oculta quedaría Pendiente sin que nadie la viera (se decidió en la revisión del PR #89). La de una sección desactivada también sigue, marcada, y no se aprueba ni se rechaza mientras la sección lo esté, igual que una sección desactivada no recibe notas: E7-09 y E7-10 responden 409, y al reactivarla se puede resolver. El SuperAdmin no entra, igual que en «Mi facultad» y en las actas, porque no tiene una facultad propia.
- **Aprobación (E7-09):** el Admin de Facultad aprueba una pendiente desde `/excepciones`, tras confirmarlo en un diálogo, porque la nota cambia de inmediato y deshacerlo exige otra excepción. La nota toma el valor propuesto y queda a nombre del profesor que pidió la excepción, igual que cuando la solicitud se aplica sola al reabrirse el acta; quien la autorizó queda en la solicitud. La nota y la solicitud cambian en una misma transacción. El cambio queda en el historial de la nota con `save_official_grades`, como pide el criterio 3 (ver «Venga de donde venga»). La solicitud aprobada guarda además la nota anterior, la nueva, la justificación, quién la pidió, quién la aprobó y cuándo. Como en el rechazo, también se aprueba la de un alumno que ya no está inscrito, y en una sección desactivada no se aprueba (409) ni la pantalla ofrece la acción.
- **Rechazo (E7-10):** el Admin de Facultad rechaza una pendiente desde `/excepciones`, con un motivo obligatorio que el profesor ve en las solicitudes de su sección (E7-07). El motivo va en `reason`, como al rechazar una propuesta de syllabus (E3-09). La nota oficial no se toca y, como deja de tener una solicitud pendiente, el profesor puede pedir otra. Una solicitud ya resuelta responde 409 y la pantalla recarga la lista; el estado se revisa con la solicitud bloqueada, para que dos resoluciones a la vez, o un rechazo y la reapertura del acta, no se pisen. También se rechaza la de un alumno que ya no está inscrito, que sigue en la lista para eso. En una sección desactivada no se rechaza (409), como quedó definido para E7-08, y la pantalla no ofrece la acción.

## Anuncios del curso

Las decisiones de publicación, consulta, edición y retiro de anuncios corresponden a E8-01 a E8-05.

- **Una sola sección:** E8-01 exige publicar a una sección asignada completa. El servidor fija la sección, el autor y la fecha, y el flujo no tiene un destinatario individual.
- **Lectura del alumno:** E8-01 exige que los alumnos inscritos vean el anuncio y su fecha. Por eso los alumnos con inscripción activa leen los anuncios en la misma pantalla de la sección, sin el formulario, aunque su lista propia sea E8-05. Como en Material y Asistencia, el profesor que recibe una sección por traspaso (E2-22) consulta sus anuncios, y el autor y la fecha se conservan.
- **El autor:** cada anuncio muestra quién lo publicó, al profesor y al alumno. Se decidió en la revisión del PR #90: después de un traspaso, el profesor nuevo ve los anuncios del anterior y, sin el nombre, no sabría que no son suyos.
- **Lo desactivado:** como el material, solo se publica, edita y retira en una sección activa de un período activo, con su universidad, facultad, carrera y curso activos (409). Lo publicado se sigue consultando. Desactivar la universidad cierra la sesión de sus cuentas, como en el resto de la aplicación.
- **Acceso:** "Anuncios" en el panel del curso, junto a Material y Asistencia, para el profesor y el alumno.

La revisión del PR #90 acordó las reglas de edición, retiro y la lista del alumno.

- **Eliminar (E8-04):** borrado lógico, acordado en la [revisión de #90](https://github.com/Reth01/berline-grupo04/pull/90#pullrequestreview-5907607385). La migración `0002_announcement_retiro_logico` registra fecha y responsable. El retiro excluye el anuncio de la consulta de profesor y alumno. La prueba de integración utiliza el endpoint `DELETE` y verifica que el anuncio desaparece de ambas consultas y que el resto permanece visible.
- **Edición y traspaso (E8-03 y E8-04):** solo el autor que sigue asignado puede editar el título o el mensaje y retirar el anuncio. Al editar se registra la modificación y se conserva la fecha original, que determina el orden. Después de un traspaso, el profesor nuevo puede leer los anuncios anteriores, pero no modificarlos; el autor anterior pierde acceso si ya no está asignado.
- **Ver anuncios (E8-05):** el equipo acordó en la revisión del PR #90 reunir los anuncios vigentes de las secciones con inscripción activa. El alumno abre la lista desde «Anuncios» en su panel de «Mis cursos». La API ordena todos los resultados juntos y reutiliza el filtro de inscripción activa de la consulta de una sección. [Revisión del PR #90](https://github.com/Reth01/berline-grupo04/pull/90#pullrequestreview-5907607385). En la revisión del PR #94 se decidió que la lista muestre solo las secciones cuya acta sigue abierta, con la misma regla que el historial (E9-01): una sección sale de «Anuncios» el mismo día en que entra al historial. La inscripción no cambia al terminar el semestre, así que sin esa regla la lista se llenaría de anuncios de cursos ya terminados. Los anuncios de las secciones anteriores se siguen viendo en la pantalla de cada sección, desde «Mis cursos». [Revisión del PR #94](https://github.com/Reth01/berline-grupo04/pull/94#pullrequestreview-5911735065).

## Historial académico (E9)

El historial del Alumno (E9-01 a E9-03). Se definió:

- **Qué entra:** las secciones donde el alumno tiene una inscripción activa y cuyo período ya cerró el acta (E7-05), del más reciente al más antiguo. Una reprobada también entra: el historial no mira la nota. Una desinscrita (E2-17) no aparece. Una sección desactivada (E2-14) aparece solo si el alumno tiene notas oficiales en ella: se desactiva para ordenar, no porque no la cursara; una cancelada o creada por error no tiene notas y no aparece.
- **La nota final se calcula al consultar, no se guarda al cerrar el acta.** Es el promedio ponderado de las notas oficiales, con la misma regla del libro de notas (E6-07). Con el acta cerrada, una nota solo cambia por una excepción aprobada (E7-09); como se calcula en cada consulta, el historial queda al día sin pasos extra y no puede quedar distinto de las notas. Si más adelante se pide congelar el resultado al cierre, habría que agregar un campo y una migración.
- **Sin nota final:** si el alumno no tiene notas oficiales, o las ponderaciones de la sección no suman 100 %, la nota queda vacía («Sin nota final»). No se pone un 1,0 porque nadie lo ingresó, y las ponderaciones inválidas se detectan antes del cierre en E7-03.
- **Nota parcial:** si falta una evaluación, se promedian las que tienen nota, como en el libro de notas, y la pantalla avisa «Parcial · 75 % evaluado». Una nota «final» no debería esconder que una evaluación no entró; por eso la API trae `evaluated_weight`, el mismo valor que ya entrega el promedio de E6-07. Que falte una nota con el acta cerrada es un problema de datos del curso: detectarlo antes del cierre es de E7-03.
- **Aprobado o reprobado (agregado):** la tarjeta pide la nota final, pero se agregó el resultado con la regla de los reportes: nota mínima 4,0 con el promedio redondeado a un decimal (3,95 aprueba, 3,91 no). Lo decide el backend con `is_passing` (`grades/services.py`), para que el historial y los reportes nunca discrepen y la pantalla no repita la regla.
- **Filtro por período (E9-03):** es de la pantalla; esconde períodos de la misma respuesta y no pide nada más.

## Reportes y el Directorio (Épica 10)

Decisiones al construir el rol Directorio y sus reportes (E10-01 a E10-03 y E10-07), el primer código de la Épica 10:

- **Sin universidad, con varias:** el Directorio no pertenece a ninguna universidad, como el SuperAdmin, pero a diferencia de él solo ve las que tiene asignadas, no todas. `User.directorio_universities` (M2M a `institutions.University`) guarda cuáles; `accounts.scoping.accessible_universities(user)` es la versión de `filter_by_university` para quien ve varias universidades a la vez en lugar de una sola.
- **Login propio:** ni `/login` (exige una universidad) ni `/superadmin/login` (exige el rol SuperAdmin) le servían, así que tiene el suyo (`/directorio/login`, `POST /api/accounts/directorio/login/`), con las mismas reglas de CSRF y el mismo límite de intentos fallidos que los otros dos.
- **Cómo se le da acceso:** ninguna historia define "registrar Directorio", así que al principio la única forma era asignarle el rol y sus universidades desde `/admin/` (el admin de Django). Producción no tiene un superusuario de Django, porque el plan Free no tiene Shell, así que en una aplicación vacía no se podía crear ninguno. Por eso se agregó la historia E1-31, sin pedido del cliente: el SuperAdmin lo administra en `/superadmin/directorio`:
  - Lo registra con su correo, una contraseña inicial y al menos una universidad. El correo puede ser de cualquier dominio, porque el Directorio no pertenece a una universidad.
  - Le cambia las universidades. El correo y la contraseña no se cambian ahí.
  - Lo desactiva y lo reactiva.
  - Una universidad desactivada no se le puede agregar, pero una que ya tenía y se desactivó después se conserva al editar.
  - No se elimina, igual que los usuarios de una universidad.
  - API en `accounts`, junto al rol y a su inicio de sesión: `GET` y `POST /api/accounts/directorio/`, `GET` y `PATCH /api/accounts/directorio/<id>/`, y `POST .../deactivate/` y `.../activate/`. Solo para el SuperAdmin.
- **Nota promedio y asistencia de los reportes:** se calculan sobre las secciones con profesor asignado de las universidades (y el período, si se filtra) en el alcance del Directorio. La nota **no** es el promedio plano de todas las notas oficiales: es el promedio de los promedios ponderados de cada inscripción, calculados con `grades.services.compute_average` (el mismo que usa el libro de notas y «mis notas»), para que una evaluación que pesa menos aporte menos. Una sección cuyas ponderaciones no suman 100 %, o una inscripción sin ninguna nota oficial, no aporta ningún promedio. La asistencia reutiliza `attendance.services.attendance_percentage` sobre todas las marcas de esas secciones. Si no hay ningún promedio, o no hay marcas de asistencia, el indicador queda en `None` en vez de 0, para no decir que el desempeño fue nulo cuando en realidad no hay datos.

## Reportes de notas y rendimiento (E10-04 a E10-06)

Decisiones al construir los reportes del Admin de Facultad (notas por curso y sección) y del Admin de Universidad (rendimiento por facultad, por carrera y por curso). Las reglas de cálculo son un acuerdo común del equipo para los reportes de notas y asistencia; el código las cita como «punto N» en sus comentarios.

- **Solo notas oficiales, «a la fecha»:** una nota pendiente o rechazada no entra a ningún promedio. Un alumno con notas parciales entra con su promedio parcial, así que los promedios no son finales; el avance medio (qué parte de la ponderación ya está evaluada) dice qué tan firme es cada uno.
- **El promedio de un grupo** (sección, curso, carrera, facultad) es el promedio de los promedios ponderados de cada inscripción, calculados con `grades.services.compute_average`, igual que el libro de notas. No es el promedio plano de todas las notas. Las inscripciones sin promedio quedan fuera y se cuentan aparte con su razón (`no_grades` o `invalid_weights`). Un alumno en dos secciones del grupo cuenta dos veces: la unidad es la inscripción.
- **Aprobar:** el promedio se redondea a un decimal, con la mitad hacia arriba, y recién ahí se compara con 4,0, una sola nota mínima para todas las universidades. Por eso 3,95 aprueba y 3,94 no. Se decidió así porque 4,8 al 40 % y 3,4 al 60 % dan 3,96, que para el alumno es un 4,0. El resumen de un grupo se muestra con un decimal; la lista de alumnos sigue a dos decimales, igual que el libro de notas, y la pantalla lo explica.
- **Asistencia de un grupo** (E10-05 y E10-06): presentes sobre todas las marcas, sumando las marcas de todas las secciones, sin promediar por alumno ni por sección, como entero. Usa el mismo cálculo del resto del proyecto (`attendance.services.attendance_percentage`: E5-04, E5-06 y el Directorio en E10-01 y E10-07), donde **Justificado cuenta como ausencia**: así una misma sección muestra el mismo porcentaje en todos los reportes. El acuerdo común de indicadores proponía lo contrario (contar el justificado como asistencia), pero se descartó para no mostrar dos porcentajes distintos para lo mismo; si el cliente decide que el justificado cuenta como asistencia, hay que cambiarlo en todos los reportes a la vez. Aquí solo cuentan las marcas de inscripciones vigentes.
- **Notas pendientes:** se muestran solo por evaluación y por curso, no por carrera, facultad ni universidad.
- **Qué entra:** solo las inscripciones vigentes. Dentro del alcance entran también las secciones, períodos, carreras y cursos desactivados, porque siguen siendo parte de lo que pasó. Una facultad desactivada, en cambio, no aparece en el reporte por facultad, y una carrera desactivada, o de una facultad desactivada, no aparece en el reporte por carrera.
- **Período:** los reportes se acotan por período. Al abrirlos se muestra por defecto el período activo más cercano a hoy (el que contiene la fecha de hoy o, si ninguno, el que empieza o termina más cerca); se puede elegir otro o «Todos los períodos». El reporte de notas (E10-04) es la excepción: no ofrece «Todos los períodos» y su selector solo lista los períodos con alguna sección de un curso de la facultad, más el por defecto; al comienzo no tenía selector y juntaba todos los períodos. El período viaja en la URL para conservarlo al navegar. La API sin `?period=` abarca todos los períodos; el período por defecto lo propone `GET /api/reports/university/periods/` y lo aplica la pantalla.
- **Estado actual, sin historial:** solo se consulta el estado de hoy, porque las notas no guardan historial.
- **Cada indicador llega como `{"value", "reason"}`:** con valor, `reason` es `null`; sin valor, `value` es `null` y `reason` explica por qué (`no_grades`, `invalid_weights` o `no_attendance`). Los números viajan como texto. Así la pantalla muestra siempre un guion con su razón en vez de un 0 que sugeriría un desempeño nulo.
- **Comparar facultades o cursos (E10-05):** la tarjeta dice «facultades o sus cursos». Se resolvió con dos niveles que usan las mismas columnas: la tabla de facultades y, al abrir una, la de sus cursos. Se ordenan por cualquier columna, con los que no tienen valor siempre al final, y sin umbrales ni marcas de «bajo rendimiento»: el único valor definido es el 4,0 para aprobar. En la tabla de cursos solo salen los que tienen alguna sección en el período elegido.
- **Comparar carreras (E10-06):** la tarjeta solo pide indicadores «agrupados por carrera». Se hizo con el mismo diseño de E10-05: una tabla de carreras, cada una con su facultad, y al abrir una, la de sus cursos, con las mismas columnas. Es una pantalla propia (`/reportes/carreras`) y no un selector dentro del reporte por facultad, para no cambiar lo ya aprobado de E10-05; por eso el ítem «Reportes» del panel del Admin de Universidad se dividió en «Rendimiento por facultad» y «Rendimiento por carrera».
- **SuperAdmin:** la API de los reportes por facultad y por carrera lo acepta si indica la universidad con `?university=<id>`, para no mezclar universidades. Al principio las pantallas no tenían ese selector y no le daban acceso; después se agregó, a la derecha del de período, y entra desde su panel: hasta que elige una universidad no se muestra nada, y luego solo los datos de esa. Llega hasta la tabla por curso, nunca al detalle por alumno de E10-04, que exige administrar la facultad.

## Despliegue

- Un solo servicio en Render sirve la API y el frontend desde el mismo origen, en vez de un frontend estático aparte, porque la sesión y el CSRF no funcionan bien entre subdominios de `onrender.com` ([deploy-render.md](deploy-render.md)).
- El PDF del syllabus y el material del curso se guardan en PostgreSQL, porque el disco de Render se borra en cada despliegue.
- Las diferencias con la arquitectura de la Entrega 3 están en [05-arquitectura.md](05-arquitectura.md#diferencias-con-la-entrega-3).

## Datos de prueba

- Antes solo se cargaban en desarrollo, porque sus contraseñas están en el repositorio. Ahora también se cargan en Render, porque el repositorio es privado y los datos son ficticios: así la demo parte con universidades, cuentas de cada rol, cursos y secciones listos.
- Se descartó vaciar la base en cada arranque, porque el plan Free reinicia el servicio cada vez que despierta y se perdería lo hecho durante la demo. La base se limpia una sola vez por cada valor nuevo de `DJANGO_RESET_DEMO` ([deploy-render.md](deploy-render.md#limpiar-la-base-antes-de-una-demo)).
- Las contraseñas pasan a ser la cuenta y la universidad separadas por un guion, en vez de una sola para todas. Las cuentas están en [05-arquitectura.md](05-arquitectura.md#datos-de-prueba).
- En Render, el SuperAdmin de prueba queda inactivo y sin contraseña utilizable, porque su contraseña está en el repositorio y el servicio es público. Se entra con el SuperAdmin de `DJANGO_SUPERADMIN_EMAIL`. Las demás cuentas de prueba siguen habilitadas para la demo y solo se usan sobre datos descartables.
- Los datos se preparan al arrancar, desde `start.sh`, que pasa a ser el Start Command del servicio Python nativo (`cd backend && sh start.sh`). No se preparan en `build.sh`, porque un reinicio o el despertar del plan Free no pasan por el build.
- Para la segunda iteración, la producción parte vacía, solo con el SuperAdmin del servicio, para que quien la evalúe cree todo desde cero ([08-manual-de-acceso.md](08-manual-de-acceso.md)). `preparar_demo` cargaba los datos de prueba cada vez que la base no tenía universidades, así que la base vacía se habría llenado sola al despertar el servicio. Con `DJANGO_EMPTY_DATABASE=1` no los carga nunca, y un valor nuevo de `DJANGO_RESET_DEMO` solo vacía la base. Se prefirió una variable en vez de cambiar el Start Command, porque así se puede volver a vaciar la base sin tocar la configuración del servicio. Los datos de prueba se siguen cargando en desarrollo.

## Pendientes y limitaciones

| Tema | Estado |
|---|---|
| Consultar, editar y desactivar Admins de Facultad | Ninguna historia lo pide. Hoy solo se registran (E1-20) |
| Admins de Facultad y de Carrera en la lista de usuarios | No aparecen en `/usuarios`, porque esa lista muestra las cuentas registradas con datos personales (E1-25); los Admins de Carrera se consultan en E1-22 |
| Cupos de la sección | Se guardan y se editan, pero no limitan las inscripciones (E2-16) |
| Secciones de un curso en otro período | Las secciones nuevas quedan en el período de la sección 1, y la sigla no se repite en la carrera, así que un curso no puede tener secciones en otro período |
| Material de una versión anterior del curso | El journey 8.1 y la tabla 3.3.1 de la Entrega 2 decían que el profesor que asume un curso hereda el material existente. Al escribir las historias del Informe 4 se optó por no incluirlo, y por eso ninguna lo pide: al traspasar una sección (E2-22) el material sigue con ella, pero una sección nueva empieza sin material y no se puede copiar el de una anterior |
| Opciones deshabilitadas en la navegación | El marco muestra como "próximamente" opciones sin historia, como "Tareas", que está fuera del alcance ([04-trazabilidad.md](04-trazabilidad.md#opciones-deshabilitadas-en-la-navegación)) |
| Notificaciones | El journey 8.2 de la Entrega 2 decía que el profesor recibe una notificación cuando lo asignan a un curso. Al escribir las historias del Informe 4 se optó por no incluirlo, y por eso ninguna lo pide: la aplicación no envía notificaciones, y "Bandeja" está deshabilitada en la navegación |
| Dos clases el mismo día | Una sección tiene una sola clase por fecha (E5-01) |
| Eliminar una clase o cambiar su fecha | Ninguna historia lo pide; solo se corrigen las marcas (E5-03) |
| Mínimo de asistencia | Cada universidad lo define (`min_attendance`, 70 % por defecto) y la auditoría del curso marca a quien está bajo él (E7-03); el resumen de asistencia (E5-04) sigue mostrando el porcentaje sin destacar a nadie |
| Bitácora de cambios del material | Queda en `MaterialEvent`, sin pantalla; las correcciones de asistencia ya se ven en la auditoría del curso (E7-03) |
| Copias de seguridad de la base | El plan Free de Render no las tiene |
| Espacio para el material | La base Free de Render tiene 1 GB para todo; con archivos de hasta 10 MB, caben unos 100 grandes |
| Límite de intentos de inicio de sesión | El contador es de cada proceso de Gunicorn ([05-arquitectura.md](05-arquitectura.md#limitaciones-conocidas)) |
| Preguntas abiertas al cliente | Ver [01-problema-y-alcance.md](01-problema-y-alcance.md#preguntas-abiertas) |
