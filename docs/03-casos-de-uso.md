# Casos de uso: historias de usuario de E1 a E10

Cada ficha corresponde a una tarjeta de Trello y contiene:

- **Historia:** el texto de la historia, igual que en el Informe 4 (Anexo A) y en la tarjeta.
- **Criterios de aceptación:** el checklist de la tarjeta.
- **En la aplicación:** cómo se cumple hoy, con la pantalla, el endpoint de la API y las reglas que aplica el backend.
- **Agregado en la implementación:** solo cuando la aplicación hace algo más de lo que pide la historia. Estas funcionalidades se reúnen también en [04-trazabilidad.md](04-trazabilidad.md#funcionalidades-sin-tarjeta-propia).

**Nuevo**, al final del título: el caso de uso no estaba en la documentación de la Entrega 5.

Convenciones de las respuestas de la API, que se repiten en todas las fichas:

- **403:** el rol no tiene permiso para la operación.
- **404:** el recurso no existe o está fuera del alcance de quien consulta, por ejemplo de otra universidad, facultad o carrera. Así no se revela que existe.
- **409:** el recurso o algo de lo que depende está desactivado, o la operación no corresponde a su estado.
- **400:** los datos no son válidos. La respuesta trae un error por campo, en el formato de Django REST Framework.

El SuperAdmin pasa todos los permisos por rol y ve los datos de todas las universidades (ver [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#alcance-del-superadmin)). Las pantallas "Mi facultad" y "Mi carrera" y las del Profesor, el Alumno, el Ayudante y el Corrector son solo para quien tiene ese rol.

Salvo los inicios de sesión, todas las pantallas van dentro de un marco común: una barra con el botón "Salir", un panel con la navegación del rol y una barra superior con la ruta. Las listas tienen búsqueda y filtros, que se aplican en la pantalla sobre lo que ya entregó la API. Las opciones de la navegación que todavía no existen aparecen deshabilitadas ([04-trazabilidad.md](04-trazabilidad.md#opciones-deshabilitadas-en-la-navegación)).

## Índice

- [Épica 1: Acceso y plataforma multi-universidad](#épica-1-acceso-y-plataforma-multi-universidad)
- [Épica 2: Creación y mantenimiento de cursos](#épica-2-creación-y-mantenimiento-de-cursos)
- [Épica 3: Syllabus y planificación del curso](#épica-3-syllabus-y-planificación-del-curso)
- [Épica 4: Material del curso](#épica-4-material-del-curso)
- [Épica 5: Asistencia](#épica-5-asistencia)
- [Épica 6: Registro de notas](#épica-6-registro-de-notas)
- [Épica 7: Auditoría y cierre de actas](#épica-7-auditoría-y-cierre-de-actas)
- [Épica 8: Anuncios del curso](#épica-8-anuncios-del-curso)
- [Épica 9: Historial académico](#épica-9-historial-académico)
- [Épica 10: Reportes y métricas](#épica-10-reportes-y-métricas)
- [Historias pendientes](#historias-pendientes)

---

## Épica 1: Acceso y plataforma multi-universidad

Crea el entorno multi-universidad: universidades separadas por dominio institucional, facultades, carreras, cuentas, roles y autenticación con correo institucional.

### E1-01 · Iniciar sesión como SuperAdmin

Como SuperAdmin, quiero iniciar sesión en el área de administración de la plataforma, para gestionar las universidades registradas.

**Criterios de aceptación**

1. Se puede iniciar sesión en el área administrativa con una cuenta válida de SuperAdmin.
2. Una cuenta que no tenga el rol SuperAdmin no puede ingresar al área de administración de la plataforma.
3. Si las credenciales son incorrectas, el sistema rechaza el acceso y no inicia una sesión.
4. Después de iniciar sesión, el SuperAdmin puede acceder a las funciones de administración global de universidades.

**En la aplicación**

- Pantalla `/superadmin/login`. API: `POST /api/accounts/superadmin/login/` con `email` y `password`.
- Exige el token CSRF, que entrega `GET /api/accounts/session/`.
- Una cuenta sin el rol SuperAdmin, una contraseña incorrecta o una cuenta desactivada reciben el mismo mensaje genérico, "Correo o contraseña incorrectos.", para no revelar qué cuentas existen.
- Límite de intentos: con 5 fallidos en 10 minutos para el mismo correo e IP, responde 429 con el tiempo de espera. Un inicio de sesión correcto reinicia el contador.
- Al entrar llega a `/superadmin`, un panel con la cantidad de universidades (activas y desactivadas) y accesos para registrar universidades, gestionar sus administradores y consultar cursos. `SuperadminArea` protege todas las pantallas del área.

**Agregado en la implementación:** la base técnica que necesita la historia, el modelo de usuario y los roles (`accounts`), y el comando `crear_superadmin <correo>`, que crea el SuperAdmin de producción con una contraseña que pasa los validadores de Django. Quedaron registrados en esta tarjeta.

### E1-02 · Cerrar sesión como SuperAdmin

Como SuperAdmin, quiero cerrar mi sesión, para terminar de forma segura mi acceso administrativo.

**Criterios de aceptación**

1. El SuperAdmin puede cerrar su sesión desde el área administrativa.
2. Al cerrar sesión, la sesión administrativa queda invalidada.
3. Después de cerrar sesión, no se puede acceder a páginas protegidas del área SuperAdmin sin autenticarse nuevamente.

**En la aplicación**

- Botón "Salir" en la barra de navegación. API: `POST /api/accounts/superadmin/logout/`, que responde 204.
- La sesión queda invalidada en el servidor: la cookie anterior ya no sirve.
- Si la solicitud no llega al servidor, por ejemplo sin conexión, la sesión no se da por cerrada: se mantiene y se muestra el error, para que la persona no crea que salió. Si el servidor responde con un error, como un 403 porque la sesión ya venció, se sale igual.
- Las pantallas `/superadmin/...` llevan a `/superadmin/login` mientras no haya sesión.

### E1-03 · Registrar universidad

Como SuperAdmin, quiero registrar una universidad con su nombre y dominio institucional, para incorporarla a la plataforma.

**Criterios de aceptación**

1. Se puede registrar una universidad indicando al menos su nombre y su dominio de correo institucional.
2. No se permite registrar dos universidades con el mismo dominio institucional.
3. La universidad registrada queda disponible como un entorno institucional separado dentro de la misma plataforma.
4. Los datos académicos y usuarios de una universidad no son visibles desde otra universidad.

**En la aplicación**

- Pantalla `/superadmin/universidades/nueva`. API: `POST /api/institutions/universities/` con `name` y `domain`.
- El dominio se guarda en minúsculas, se valida como nombre de dominio y no se repite nunca, ni con una universidad desactivada, porque los correos de sus usuarios lo siguen usando.
- El nombre no se repite entre universidades activas, sin distinguir mayúsculas.
- La universidad parte activa y con los roles de apoyo activados (E1-09).
- Separación entre universidades (criterios 3 y 4): todas las consultas pasan por el filtro común `accounts.scoping.filter_by_university`, y cada endpoint comprueba el alcance del usuario. Lo verifican las pruebas `FilterByUniversityTests` y las pruebas de cada app con un usuario de otra universidad.

### E1-04 · Consultar universidades

Como SuperAdmin, quiero consultar las universidades registradas, para conocer qué instituciones utilizan la plataforma.

**Criterios de aceptación**

1. El SuperAdmin puede consultar las universidades registradas en la plataforma.
2. Cada universidad se muestra identificada por su nombre y dominio institucional.
3. La consulta incluye el estado vigente de cada universidad.
4. La información mostrada corresponde únicamente a la administración global y no mezcla datos académicos internos entre universidades.

**En la aplicación**

- Pantalla `/superadmin/universidades`. API: `GET /api/institutions/universities/`, solo para el SuperAdmin.
- Cada fila muestra el nombre, el dominio y el estado (Activa o Desactivada), con sus acciones: ver, editar, desactivar o reactivar, y eliminar.
- Se busca por nombre o dominio y se filtra por estado (Todas, Activas o Desactivadas).
- La lista no incluye datos internos de las universidades.

### E1-05 · Editar mi universidad

Como Admin de Universidad, quiero editar los datos de mi propia universidad, para mantener su configuración actualizada sin depender del SuperAdmin.

**Criterios de aceptación**

1. El Admin de Universidad puede modificar los datos configurables de su propia universidad.
2. El Admin de Universidad no puede editar la configuración de otra universidad.
3. Si se modifica el dominio institucional, el nuevo dominio no puede coincidir con el de otra universidad.
4. Al volver a consultar la universidad, se muestran los datos actualizados.

**En la aplicación**

- Pantalla `/mi-universidad`, enlazada desde `/inicio`. API: `GET` y `PATCH /api/institutions/universities/<id>/`, con nombre, dominio, uso de roles de apoyo (E1-09) y asistencia mínima (`min_attendance`, un entero de 0 a 100, 70 % por defecto), que usa la auditoría del curso (E7-03). Un valor fuera de rango responde 400 en `min_attendance`.
- Para el Admin de Universidad, otra universidad responde 404, como si no existiera. Los demás roles reciben 403.
- El nuevo dominio no puede ser el de otra universidad, aunque esté desactivada, ni uno que ya usen otras cuentas, como el del SuperAdmin.
- Al cambiar el dominio, cambia también el correo de todos los usuarios de la universidad (la misma parte antes del arroba con el dominio nuevo). La pantalla pide confirmación antes de guardar.
- El estado no se edita aquí, y una universidad desactivada no se puede editar (409).

**Agregado en la implementación:** el SuperAdmin también edita cualquier universidad activa, con el mismo formulario, desde "Editar" en su lista (`/superadmin/universidades/<id>/editar`).

### E1-06 · Eliminar universidad

Como SuperAdmin, quiero eliminar o desactivar una universidad, para retirar de la plataforma una institución que ya no deba operar.

**Criterios de aceptación**

1. El SuperAdmin puede eliminar o desactivar una universidad registrada.
2. Una universidad eliminada o desactivada deja de estar disponible para nuevas operaciones en la plataforma.
3. Los usuarios de la universidad retirada no pueden continuar accediendo a su entorno institucional.
4. La operación no modifica ni elimina la información de otras universidades.

**En la aplicación**

- En `/superadmin/universidades`, con confirmación antes de actuar.
- Desactivar: `POST /api/institutions/universities/<id>/deactivate/`. La universidad queda Desactivada y no admite operaciones nuevas: editarla, registrar o reactivar administradores y crear facultades, carreras, períodos o cursos responden 409.
- Sus usuarios pierden el acceso en la siguiente solicitud, aunque tengan la sesión abierta: `ActiveUniversitySessionAuthentication` deja de reconocer su sesión, y el inicio de sesión institucional los rechaza. Lo verifican las pruebas `DeactivatedUniversityAccessTests`.
- Eliminar: `DELETE /api/institutions/universities/<id>/`. Solo se elimina una universidad ya desactivada y sin nada asociado; si no, responde 409 e indica que solo se puede desactivar. "Eliminar" aparece solo en las desactivadas.
- Ninguna de las dos operaciones toca otras universidades.

**Agregado en la implementación:** reactivar una universidad (`POST .../activate/`), que responde 409 si ya hay otra activa con el mismo nombre. Al reactivarla, sus usuarios recuperan el acceso y cada uno conserva su propio estado.

### E1-07 · Registrar Admin de Universidad

Como SuperAdmin, quiero registrar al administrador de una universidad, para delegarle la gestión interna de su institución.

**Criterios de aceptación**

1. El SuperAdmin puede registrar un Admin de Universidad para una universidad existente.
2. La cuenta queda asociada únicamente a la universidad seleccionada.
3. El correo utilizado debe corresponder al dominio institucional de esa universidad.
4. El Admin de Universidad registrado puede autenticarse y acceder a las funciones administrativas de su propia universidad.

**En la aplicación**

- Pantalla `/superadmin/universidades/<id>/administradores/nuevo`. API: `POST /api/institutions/universities/<id>/admins/` con correo y contraseña inicial.
- La contraseña inicial se escribe en el formulario y debe pasar los validadores de Django.
- El correo debe ser del dominio de la universidad. Si ya tiene una cuenta, responde un error en `email` y no le agrega el rol.
- Una universidad puede tener varios Admins de Universidad. Una universidad desactivada no admite registros (409).
- La cuenta se crea con `accounts.services.create_account`, que reutilizan E1-20, E1-21 y E1-25.
- El administrador entra por `/login` (E1-10) y ve las funciones de su universidad en `/inicio`.

### E1-08 · Desactivar Admin de Universidad

Como SuperAdmin, quiero desactivar a un Admin de Universidad, para revocar su acceso cuando corresponda.

**Criterios de aceptación**

1. El SuperAdmin puede desactivar una cuenta de Admin de Universidad.
2. Una cuenta desactivada no puede iniciar sesión ni ejecutar funciones administrativas.
3. La desactivación del administrador no elimina la universidad ni sus datos.
4. Al consultar la administración de la universidad, se muestra el estado actualizado de la cuenta.

**En la aplicación**

- Pantalla `/superadmin/universidades/<id>`, con los datos de la universidad y sus administradores con su estado. API: `GET .../admins/` y `POST .../admins/<user_id>/deactivate/`.
- La cuenta queda con `is_active = False`: no puede iniciar sesión y pierde la sesión abierta en la siguiente solicitud.
- No toca la universidad ni sus datos.

**Agregado en la implementación:**

- Reactivar un administrador (`POST .../admins/<user_id>/activate/`), salvo que su universidad esté desactivada (409).
- Eliminar un administrador desactivado (`DELETE .../admins/<user_id>/`): se borra su cuenta con sus roles y se libera el correo. Responde 409 si la cuenta está activa, si tiene otros roles además de Admin de Universidad o si otra app la protege.

### E1-09 · Configurar roles de apoyo

Como Admin de Universidad, quiero indicar si mi universidad utiliza ayudantes y correctores, para adaptar la plataforma a su estructura académica sin depender del SuperAdmin.

**Criterios de aceptación**

1. El Admin de Universidad puede activar o desactivar el uso de ayudantes y correctores en su propia universidad.
2. Si los roles están desactivados, no aparece la opción de realizar nuevas asignaciones de ayudantes o correctores.
3. La configuración de roles de apoyo se aplica a toda la universidad.
4. Al volver a consultar la universidad, se muestra la configuración guardada.

**En la aplicación**

- Opción "Usa ayudantes y correctores" en `/mi-universidad`, guardada en `University.uses_support_roles` con el mismo `PATCH` de E1-05. Viene activada por defecto.
- Es un solo ajuste para ayudantes y correctores, y llega en la sesión de todos los usuarios de la universidad (`session.user.university.uses_support_roles`).
- Con el ajuste desactivado:
  - E2-18 oculta la opción de asignar y su endpoint responde 409.
  - E1-25 y E1-27 no aceptan los roles Ayudante o Corrector en cuentas que no los tenían ("Esta universidad no usa ayudantes ni correctores.").
- Las asignaciones y los roles que ya existían se conservan.

### E1-10 · Iniciar sesión institucional

Como usuario institucional, quiero iniciar sesión con mi correo institucional, para acceder a las funciones correspondientes a mi institución y rol.

**Criterios de aceptación**

1. Un usuario institucional puede iniciar sesión con una cuenta registrada en su universidad.
2. No se permite iniciar sesión con una cuenta perteneciente a otro dominio institucional.
3. Al ingresar, el usuario solo puede acceder a la información de su universidad que corresponde a sus roles y alcance.
4. Una cuenta desactivada no puede iniciar sesión.

**En la aplicación**

- Pantalla `/login`, una sola para todos los usuarios institucionales. API: `POST /api/accounts/login/`.
- El correo determina la cuenta y, con ella, la universidad: cada cuenta entra solo a la universidad de su dominio.
- No entran por aquí el SuperAdmin, que usa `/superadmin/login`, una cuenta desactivada ni una cuenta de una universidad desactivada. Todos reciben el mismo mensaje genérico.
- Comparte con E1-01 la exigencia de CSRF y el límite de 5 intentos fallidos cada 10 minutos por correo e IP.
- Al entrar llega a su panel (`/inicio`), con la universidad, el correo, los roles y los accesos de cada rol, y el panel lateral muestra la navegación del rol. `/` lleva a `/superadmin`, `/inicio` o `/login` según la sesión.
- `GET /api/accounts/session/` entrega la universidad del usuario, la facultad del Admin de Facultad y la carrera del Admin de Carrera. Las pantallas los usan para mostrar solo lo de su alcance, y la API vuelve a revisarlo en cada solicitud.

**Agregado en la implementación:** el panel muestra contadores de su rol, calculados con las mismas consultas de las historias: facultades, usuarios y períodos (Admin de Universidad), carreras (Admin de Facultad), cursos y secciones (Admin de Carrera), secciones asignadas (Profesor) y secciones de apoyo (Ayudante o Corrector).

### E1-11 · Cerrar sesión institucional

Como usuario institucional, quiero cerrar sesión, para impedir que otras personas continúen usando mi cuenta.

**Criterios de aceptación**

1. Un usuario institucional puede cerrar su sesión desde la plataforma.
2. Al cerrar sesión, la sesión activa queda invalidada.
3. Después de cerrar sesión, no se puede acceder a páginas protegidas sin autenticarse nuevamente.

**En la aplicación**

- Botón "Cerrar sesión" en el panel (`/inicio`) y "Salir" en la barra de navegación de todas las pantallas. API: `POST /api/accounts/logout/`, que responde 204.
- La cookie anterior deja de servir, aunque alguien la haya copiado (prueba `InstitutionalLogoutTests`).
- Si la solicitud no llega al servidor, la sesión se mantiene y el marco muestra "No se pudo confirmar el cierre de sesión", igual que en E1-02.
- Las pantallas protegidas llevan a `/login` mientras no haya sesión.

### E1-12 · Crear facultad

Como Admin de Universidad, quiero crear una facultad, para representar la estructura de mi universidad.

**Criterios de aceptación**

1. El Admin de Universidad puede crear una facultad dentro de su propia universidad.
2. La facultad queda asociada únicamente a la universidad del administrador.
3. Un Admin de Universidad no puede crear facultades en otra universidad.
4. La nueva facultad aparece al consultar la estructura institucional de la universidad.

**En la aplicación**

- Pantalla `/facultades/nueva`. API: `POST /api/organization/faculties/` con `name`.
- La facultad queda siempre en la universidad del Admin: si envía otra universidad, se ignora. El SuperAdmin indica la universidad.
- El nombre no se repite entre las facultades activas de la universidad, sin distinguir mayúsculas.
- Una universidad desactivada no admite facultades nuevas (409).

### E1-13 · Consultar facultades

Como Admin de Universidad, quiero consultar las facultades registradas, para administrar la estructura de mi universidad.

**Criterios de aceptación**

1. El Admin de Universidad puede consultar las facultades registradas en su universidad.
2. No se muestran facultades pertenecientes a otras universidades.
3. La consulta muestra la información vigente de cada facultad.
4. Las facultades desactivadas se distinguen de las facultades activas.

**En la aplicación**

- Pantalla `/facultades`, con el nombre y el estado (Activa o Desactivada) de cada facultad. API: `GET /api/organization/faculties/`, filtrada por la universidad del usuario.
- Detalle en `/facultades/<id>`, con sus carreras (E1-17) y sus Admins de Carrera (E1-22). Una facultad de otra universidad responde 404.

### E1-14 · Editar facultad

Como Admin de Universidad, quiero editar los datos de una facultad, para mantenerlos actualizados.

**Criterios de aceptación**

1. El Admin de Universidad puede editar los datos de una facultad de su universidad.
2. No se permite modificar una facultad perteneciente a otra universidad.
3. Los cambios quedan asociados a la misma universidad y no alteran sus carreras o usuarios vinculados.
4. Al volver a consultar la facultad, se muestran los datos actualizados.

**En la aplicación**

- Pantalla `/facultades/<id>/editar`. API: `PATCH /api/organization/faculties/<id>/`, que cambia el nombre.
- La universidad no cambia, y sus carreras y usuarios quedan igual.
- Una facultad de otra universidad responde 404. Una facultad o universidad desactivada no se edita (409).

### E1-15 · Eliminar facultad

Como Admin de Universidad, quiero eliminar o desactivar una facultad, para retirar una unidad que ya no corresponda.

**Criterios de aceptación**

1. El Admin de Universidad puede eliminar o desactivar una facultad de su universidad.
2. La facultad retirada deja de estar disponible para nuevas operaciones académicas.
3. La operación no afecta facultades de otras universidades.
4. Al consultar la estructura institucional, se muestra el estado actualizado de la facultad.

**En la aplicación**

- Acciones en `/facultades`. API: `POST .../faculties/<id>/deactivate/` y `DELETE .../faculties/<id>/`.
- Una facultad desactivada no admite carreras nuevas, Admins de Facultad ni ediciones (409). Su Admin de Facultad pierde el acceso a "Mi facultad" y a sus carreras (403, "Tu facultad está desactivada."), y lo mismo pasa con los Admins de Carrera de sus carreras.
- Eliminar solo funciona con una facultad desactivada y sin nada asociado; si no, responde 409.

**Agregado en la implementación:** reactivar una facultad (`POST .../activate/`), salvo que su universidad esté desactivada o ya haya otra activa con el mismo nombre (409).

### E1-16 · Crear carrera

Como Admin de Facultad, quiero crear una carrera dentro de mi facultad, para representar su estructura académica.

**Criterios de aceptación**

1. El Admin de Facultad puede crear una carrera dentro de su propia facultad.
2. La carrera queda asociada a la facultad y universidad correspondientes.
3. Un Admin de Facultad no puede crear carreras en otra facultad.
4. La carrera creada aparece al consultar las carreras de la facultad.

**En la aplicación**

- Desde `/mi-facultad`, pantalla `/facultades/<id>/carreras/nueva`. API: `POST /api/organization/programs/` con `name`.
- El Admin de Facultad crea siempre en su facultad: si envía otra, se ignora. El Admin de Universidad y el SuperAdmin indican la facultad.
- El nombre no se repite entre las carreras activas de la facultad, sin distinguir mayúsculas.
- Una facultad o universidad desactivada no admite carreras nuevas (409).

### E1-17 · Consultar carreras

Como Admin de Facultad, quiero consultar las carreras de mi facultad, para conocer su organización académica.

**Criterios de aceptación**

1. El Admin de Facultad puede consultar las carreras pertenecientes a su facultad.
2. No se muestran carreras de facultades fuera de su alcance.
3. La consulta muestra la información y estado vigente de cada carrera.
4. Una carrera creada queda disponible para su posterior administración académica.

**En la aplicación**

- La lista de carreras con su estado está en `/mi-facultad` (Admin de Facultad) y en `/facultades/<id>` (Admin de Universidad). Detalle en `/facultades/<id>/carreras/<programId>`.
- API: `GET /api/organization/programs/?faculty=<id>`. El Admin de Facultad solo ve las de su facultad, y una carrera de otra facultad responde 404.
- Desde el detalle se registra su Admin de Carrera (E1-21), que administra sus cursos y secciones (E2).

### E1-18 · Editar carrera

Como Admin de Facultad, quiero editar los datos de una carrera de mi facultad, para mantener su información vigente.

**Criterios de aceptación**

1. El Admin de Facultad puede editar los datos de una carrera de su facultad.
2. No se permite editar una carrera perteneciente a otra facultad.
3. La edición no cambia la universidad ni la facultad a la que pertenece la carrera.
4. Al volver a consultar la carrera, se muestran los datos actualizados.

**En la aplicación**

- Pantalla `/facultades/<id>/carreras/<programId>/editar`. API: `PATCH /api/organization/programs/<id>/`, que cambia el nombre.
- La facultad y la universidad no se pueden cambiar. Una carrera de otra facultad responde 404.
- Una carrera, facultad o universidad desactivada no se edita (409).

### E1-19 · Eliminar carrera

Como Admin de Facultad, quiero eliminar o desactivar una carrera de mi facultad, para retirar una carrera que ya no corresponda.

**Criterios de aceptación**

1. El Admin de Facultad puede eliminar o desactivar una carrera de su facultad.
2. La carrera retirada deja de estar disponible para nuevas operaciones académicas.
3. La operación no modifica otras carreras de la facultad.
4. Al consultar las carreras, se muestra el estado actualizado.

**En la aplicación**

- Acciones en la lista de carreras. API: `POST .../programs/<id>/deactivate/` y `DELETE .../programs/<id>/`.
- Una carrera desactivada no admite cursos, Admins de Carrera ni ediciones (409). Su Admin de Carrera pierde el acceso a "Mi carrera" y a sus funciones (403, "Tu carrera está desactivada.").
- Eliminar solo funciona con una carrera desactivada y sin nada asociado; si no, responde 409.

**Agregado en la implementación:** reactivar una carrera (`POST .../activate/`), salvo que su facultad o su universidad estén desactivadas o ya haya otra activa con el mismo nombre (409).

### E1-20 · Registrar Admin de Facultad

Como Admin de Universidad, quiero registrar un administrador para una facultad, para delegarle la gestión académica de esa unidad.

**Criterios de aceptación**

1. El Admin de Universidad puede registrar un Admin de Facultad para una facultad de su universidad.
2. La cuenta queda asociada a la facultad seleccionada y a la universidad correspondiente.
3. El Admin de Facultad no obtiene acceso administrativo a facultades fuera de su alcance.
4. El administrador registrado puede autenticarse y acceder a las funciones asignadas a su facultad.

**En la aplicación**

- Desde el detalle de la facultad, pantalla `/facultades/<id>/administradores/nuevo`. API: `POST /api/organization/faculties/<id>/admins/` con correo y contraseña inicial.
- La cuenta tiene el rol Admin de Facultad con su facultad, y su correo debe ser del dominio de la universidad.
- Una facultad de otra universidad responde 404, y una facultad o universidad desactivada no admite registros (409).
- El administrador entra por `/login` y ve `/mi-facultad`: solo su facultad, sus carreras y sus Admins de Carrera. Las demás facultades responden 404.

### E1-21 · Registrar Admin de Carrera

Como Admin de Facultad, quiero registrar un administrador para una carrera, para delegarle la gestión académica de esa carrera.

**Criterios de aceptación**

1. El Admin de Facultad puede registrar un Admin de Carrera para una carrera de su facultad.
2. La cuenta queda asociada a la carrera seleccionada.
3. El administrador registrado puede acceder a las funciones académicas de su carrera.
4. No se puede asignar un Admin de Carrera a una carrera perteneciente a otra facultad.

**En la aplicación**

- Desde el detalle de la carrera, pantalla `/facultades/<id>/carreras/<programId>/administradores/nuevo`. API: `POST /api/organization/programs/<id>/admins/` con correo y contraseña inicial.
- La cuenta tiene el rol Admin de Carrera con su carrera. Una carrera de otra facultad responde 404, y una carrera, facultad o universidad desactivada no admite registros (409).
- El administrador entra por `/login` y ve `/mi-carrera` (planta docente), `/cursos`, `/secciones` y `/coordinacion/por-aprobar`, solo con datos de su carrera.

### E1-22 · Consultar Admins de Carrera

Como Admin de Facultad, quiero consultar los administradores de las carreras de mi facultad, para revisar quién gestiona cada una.

**Criterios de aceptación**

1. El Admin de Facultad puede consultar los Admins de Carrera de las carreras bajo su facultad.
2. No se muestran administradores de carreras pertenecientes a otras facultades.
3. Se muestra el estado vigente de cada cuenta administrativa.
4. La consulta muestra a qué carrera está asociado cada administrador.

**En la aplicación**

- La sección "Administradores de carrera" de `/mi-facultad` (y de `/facultades/<id>` para el Admin de Universidad) muestra el correo, la carrera y el estado de cada uno.
- API: `GET /api/organization/program-admins/?faculty=<id>`. Solo incluye las carreras que ve quien consulta, también las cuentas desactivadas.

### E1-23 · Editar Admin de Carrera

Como Admin de Facultad, quiero modificar la asignación o los datos administrativos de un Admin de Carrera, para mantener correcta la administración de la carrera.

**Criterios de aceptación**

1. El Admin de Facultad puede modificar los datos administrativos o la asignación de un Admin de Carrera dentro de su facultad.
2. No se permite asignar al administrador a una carrera fuera de la facultad.
3. Los cambios no entregan permisos sobre carreras no asignadas.
4. Al volver a consultar los Admins de Carrera, se muestra la configuración actualizada.

**En la aplicación**

- Pantalla `/facultades/<id>/administradores-carrera/<adminId>/editar`. API: `PATCH /api/organization/program-admins/<id>/`, con el correo y la carrera.
- La carrera nueva debe ser una que quien edita ve y que esté activa: el Admin de Facultad no puede pasar a nadie a otra facultad ("La carrera no existe o no es de tu facultad.").
- El administrador sigue con una sola carrera. La contraseña y la universidad no se editan aquí (400).

### E1-24 · Desactivar Admin de Carrera

Como Admin de Facultad, quiero desactivar a un Admin de Carrera, para revocar su acceso cuando corresponda.

**Criterios de aceptación**

1. El Admin de Facultad puede desactivar a un Admin de Carrera de su facultad.
2. Una cuenta desactivada no puede acceder a las funciones administrativas de la carrera.
3. La desactivación no elimina la carrera ni su información académica.
4. La cuenta aparece con su estado actualizado al consultar los administradores.

**En la aplicación**

- Acción en la lista de Admins de Carrera. API: `POST /api/organization/program-admins/<id>/deactivate/`.
- Se desactiva la cuenta: no puede iniciar sesión y pierde la sesión abierta. Si tiene otros roles, también los pierde.
- La asignación y la carrera se conservan, y la cuenta aparece como desactivada en la lista.

**Agregado en la implementación:** reactivar la cuenta (`POST .../activate/`), salvo que la universidad esté desactivada (409).

### E1-25 · Registrar usuario de universidad

Como Admin de Universidad, quiero registrar profesores, alumnos, ayudantes y correctores en mi universidad, para que puedan ser utilizados posteriormente por sus facultades y carreras.

**Criterios de aceptación**

1. El Admin de Universidad puede registrar profesores, alumnos, ayudantes y correctores en su universidad.
2. El registro utiliza nombre completo, correo, nacionalidad, RUT y dirección, y permite asignar los roles correspondientes.
3. No se permite registrar un correo que no pertenezca al dominio institucional de la universidad.
4. No se permite registrar dos usuarios con el mismo correo o el mismo RUT dentro de una misma universidad.
5. Si una persona pertenece a dos universidades, requiere una cuenta separada en cada una.

**En la aplicación**

- Pantalla `/usuarios/nuevo`. API: `POST /api/users/` con correo, contraseña inicial, nombre completo, nacionalidad, RUT, dirección y roles.
- Roles posibles: Profesor, Alumno, Ayudante y Corrector, al menos uno. Ayudante y Corrector solo se aceptan si la universidad usa roles de apoyo (E1-09).
- Validaciones:
  - El correo debe ser del dominio de la universidad y no tener ya una cuenta.
  - El RUT se valida con su dígito verificador, se guarda sin puntos (`12345678-5`) y no se repite dentro de la universidad.
- Una persona que está en dos universidades tiene una cuenta y un perfil en cada una. El nombre de usuario (la parte del correo antes del arroba) es único dentro de cada universidad.
- El SuperAdmin indica la universidad. Una universidad desactivada no admite registros (409).

### E1-26 · Consultar usuarios de universidad

Como Admin de Universidad, quiero consultar los usuarios registrados en mi universidad, para mantener una visión centralizada de sus cuentas institucionales.

**Criterios de aceptación**

1. El Admin de Universidad puede consultar los usuarios registrados en su universidad.
2. La consulta muestra los roles y el estado vigente de cada cuenta.
3. No se muestran usuarios pertenecientes a otras universidades.
4. Los usuarios registrados quedan disponibles para ser utilizados por las facultades y carreras de la universidad según corresponda.

**En la aplicación**

- Pantalla `/usuarios`, con el nombre, el correo, el RUT, los roles y el estado de cada uno, búsqueda por nombre o correo y filtros por rol y por estado. API: `GET /api/users/?role=<rol>&active=<true|false>`.
- Solo muestra los usuarios de la universidad del Admin; el SuperAdmin ve los de todas.
- Los usuarios activos quedan como candidatos en la planta docente (E2-09), las inscripciones (E2-16) y los ayudantes y correctores (E2-18).

### E1-27 · Editar usuario de universidad

Como Admin de Universidad, quiero editar los datos o roles generales de un usuario de mi universidad, para mantener su información actualizada.

**Criterios de aceptación**

1. El Admin de Universidad puede editar los datos y roles generales de un usuario de su universidad.
2. Los datos editados siguen respetando las validaciones de correo institucional y unicidad de la universidad.
3. No se puede trasladar una cuenta a otra universidad mediante esta operación.
4. Al volver a consultar al usuario, se muestran los datos y roles actualizados.

**En la aplicación**

- Pantalla `/usuarios/<id>/editar`. API: `PATCH /api/users/<id>/`, con correo, datos personales y roles (Profesor, Alumno, Ayudante y Corrector).
- Aplica las mismas validaciones que el registro. Enviar `university` o `password` responde 400: la cuenta no cambia de universidad y la contraseña no se cambia aquí.
- Los roles que no se asignan desde aquí, como Admin de Facultad, se conservan. Un rol de apoyo que la cuenta ya tenía se conserva aunque la universidad haya dejado de usarlos.
- Un usuario de otra universidad responde 404, y una universidad desactivada no admite ediciones (409).

### E1-28 · Desactivar usuario de universidad

Como Admin de Universidad, quiero desactivar un usuario de mi universidad, para revocar su acceso sin perder su información histórica.

**Criterios de aceptación**

1. El Admin de Universidad puede desactivar un usuario de su universidad.
2. Un usuario desactivado no puede iniciar sesión.
3. El usuario desactivado deja de estar disponible para nuevas asignaciones académicas.
4. La desactivación conserva la información académica histórica asociada a la cuenta.

**En la aplicación**

- Acción en `/usuarios`. API: `POST /api/users/<id>/deactivate/`.
- La cuenta no puede iniciar sesión y pierde la sesión abierta en la siguiente solicitud.
- Deja de aparecer como candidata en la planta docente, las inscripciones y los ayudantes y correctores: todas las asignaciones nuevas parten de `user_management.services.assignable_users`, que solo incluye cuentas activas.
- No borra nada: su perfil, sus roles, sus inscripciones y sus asignaciones se conservan.

**Agregado en la implementación:** reactivar la cuenta (`POST /api/users/<id>/activate/`), salvo que la universidad esté desactivada (409).

### E1-29 · Cambiar mi contraseña · Nuevo

Como usuario de la plataforma distinto del SuperAdmin, quiero cambiar mi contraseña, para controlar personalmente el acceso a mi cuenta.

**Criterios de aceptación**

1. Todos los usuarios de la plataforma, excepto el SuperAdmin, pueden cambiar su propia contraseña desde una sesión iniciada.
2. Para realizar el cambio, el usuario debe ingresar su contraseña actual, su nueva contraseña y la confirmación de la nueva contraseña.
3. Si la contraseña actual es incorrecta o la confirmación no coincide con la nueva contraseña, el cambio se rechaza y se conserva la contraseña anterior.
4. Cuando el cambio es válido, la contraseña nueva reemplaza a la anterior: permite iniciar sesión y la anterior deja de ser válida.
5. En cada inicio de sesión institucional se muestra un aviso que invita al usuario a cambiar su contraseña; puede omitirlo y continuar utilizando la plataforma.

**En la aplicación**

- Pantalla `/mi-cuenta/contrasena`, que se abre con "Cuenta" en la barra de navegación. API: `POST /api/accounts/password/`, con `current_password`, `new_password` y `new_password_confirmation`; responde 204.
- La usan todos los usuarios institucionales, con cualquier rol, y el Directorio, que no tiene universidad: para él la pantalla queda en el área de la cuenta (`AccountArea`) y «Inicio» y «Cancelar» lo devuelven a su resumen (`/directorio`). El SuperAdmin no ve la opción y la API le responde 403: su contraseña se cambia con el comando `crear_superadmin`.
- Se rechaza con 400, sin cambiar nada, si la contraseña actual es incorrecta, si la confirmación no coincide, si la nueva no pasa los validadores de Django o si es igual a la actual. La respuesta trae todos los errores juntos, uno por campo.
- La sesión de quien la cambia sigue abierta. Desde ese momento solo se puede iniciar sesión con la nueva (prueba `ChangePasswordTests`).
- Después de cada inicio de sesión institucional, el panel (`/inicio`) muestra el aviso "Te recomendamos cambiar tu contraseña", con "Cambiar contraseña" y "Omitir". Omitirlo no bloquea nada, y el aviso no vuelve hasta el siguiente inicio de sesión.

**Agregado en la implementación:** al cambiar la contraseña se cierran las demás sesiones abiertas de la cuenta, por ejemplo en otro navegador.

### E1-30 · [CC] Configurar paleta de colores institucional · Nuevo

Cambio solicitado por el cliente: personalizar los colores de la interfaz por universidad.

Como Admin de Universidad, quiero seleccionar la paleta de colores de mi universidad, para que su entorno en la plataforma refleje su identidad institucional.

**Criterios de aceptación**

1. El Admin de Universidad puede seleccionar y guardar una paleta de colores para su propia universidad.
2. La paleta guardada se aplica a la interfaz institucional de los usuarios de esa universidad.
3. La configuración de colores de una universidad no modifica la apariencia de los entornos de otras universidades.
4. Al volver a consultar la configuración institucional, se muestra la paleta guardada y el Admin de Universidad puede cambiarla.

**En la aplicación**

- Opción "Paleta de colores" en `/mi-universidad`, guardada en `University.palette` con el mismo `PATCH` de E1-05. El resumen de la pantalla muestra la paleta guardada.
- Seis paletas predefinidas: Terracota (la del sistema de diseño, por defecto), Azul, Petróleo, Verde, Burdeo y Violeta. La API guarda la clave (`terracotta`, `blue`, `teal`, `green`, `burgundy`, `violet`) y responde 400 con un error en `palette` si no es una de ellas. Cada opción del selector se muestra con sus propios colores.
- Cambian los colores de acento (botón primario, ítem activo, logo, foco, interruptores y avisos informativos) y el rail de navegación, con sus textos. El contraste de cada paleta cumple las mismas reglas que la original ([DESIGN.md](../frontend/DESIGN.md#paletas-institucionales)).
- La paleta llega en la sesión de todos los usuarios de la universidad (`session.user.university.palette`), y el frontend la aplica en todas sus pantallas. Al guardarla, se ve en seguida.
- El login, el área del SuperAdmin y la del Directorio usan siempre los colores por defecto: antes de entrar no se sabe la universidad, y el SuperAdmin y el Directorio no tienen una. Al cerrar sesión se vuelve a los colores por defecto.
- El SuperAdmin también la elige al registrar una universidad (E1-03) y la cambia al editarla (E1-05). Una universidad desactivada no se edita (409), tampoco su paleta.
- En los datos de prueba, la Universidad de Ensayo usa la paleta Azul, para mostrar que la de una universidad no cambia la otra.

### E1-31 · Administrar cuentas del Directorio · Nuevo

Agregado por el equipo, sin una tarjeta previa: ninguna historia permitía crear una cuenta del Directorio, y producción no tiene acceso a `/admin/`, que era la única forma de hacerlo (ver [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#reportes-y-el-directorio-épica-10)).

Como SuperAdmin, quiero registrar y administrar las cuentas del Directorio, para darles acceso a los indicadores consolidados de las universidades que les corresponden.

**Criterios de aceptación**

1. El SuperAdmin puede registrar una cuenta del Directorio con su correo, una contraseña inicial y al menos una universidad.
2. El SuperAdmin puede consultar las cuentas del Directorio, con su estado y sus universidades.
3. El SuperAdmin puede cambiar las universidades de una cuenta, sin agregarle una universidad desactivada.
4. El SuperAdmin puede desactivar y reactivar una cuenta; una cuenta desactivada pierde el acceso en su siguiente solicitud.
5. Solo el SuperAdmin administra estas cuentas.

**En la aplicación**

- Pantallas `/superadmin/directorio` (la lista, desde «Directorio» en el panel del SuperAdmin), `/superadmin/directorio/nuevo` y `/superadmin/directorio/<id>/editar`. API: `GET` y `POST /api/accounts/directorio/`, `GET` y `PATCH /api/accounts/directorio/<id>/`, y `POST /api/accounts/directorio/<id>/deactivate/` y `.../activate/`.
- El correo puede ser de cualquier dominio, porque el Directorio no pertenece a una universidad, y se guarda en minúsculas. Su parte antes del arroba no puede repetirse entre las cuentas sin universidad, como el SuperAdmin. Un correo que ya tiene cuenta, una contraseña que no pasa los validadores de Django o una lista de universidades vacía responden 400, sin crear la cuenta.
- La lista muestra el correo, las universidades y el estado (Activa o Desactivada) de cada cuenta, con «Editar» y «Desactivar» o «Reactivar». Desactivar y reactivar piden confirmación.
- Al editar solo cambian las universidades: enviar el correo o la contraseña responde 400. Una universidad desactivada no se puede agregar (400), pero una que ya tenía y se desactivó después se conserva. Una cuenta desactivada también se puede editar.
- Una cuenta que no existe o que no es del Directorio responde 404. Cualquier otro rol, incluido el Directorio, o sin sesión, recibe 403.
- La cuenta no se elimina, igual que los usuarios de una universidad (E1-28).
- La cuenta registrada entra por `/directorio/login` (E10-01) y cambia su contraseña en `/mi-cuenta/contrasena` (E1-29).

---

## Épica 2: Creación y mantenimiento de cursos

Permite armar la oferta académica de un período: períodos, cursos, secciones, planta docente, asignación de profesor, inscripciones, ayudantes y correctores, y traspaso de sección.

### E2-01 · Crear período académico

Como Admin de Universidad, quiero crear un período académico, para configurar un nuevo semestre común a toda la universidad.

**Criterios de aceptación**

1. El Admin de Universidad puede crear un período académico con nombre, fecha de inicio, fecha de término y fecha límite de cierre de notas.
2. El período queda disponible para todas las facultades y carreras de la misma universidad.
3. No se permite guardar un período sin fecha límite de cierre de notas.
4. El período creado aparece como opción al crear nuevas secciones.

**En la aplicación**

- Pantalla `/periodos/nuevo`. API: `POST /api/academics/periods/`.
- Datos: año, semestre (Primer o Segundo), fecha de inicio, fecha de término y fecha de cierre de notas, todos obligatorios.
- El nombre del criterio 1 es el código año-semestre, por ejemplo `2026-20`, que no se repite dentro de la universidad.
- Las fechas deben cumplir: inicio < cierre de notas ≤ término.
- El período es de la universidad, así que lo ven todas sus carreras. El Admin de Carrera lo elige al crear un curso con sus secciones (E2-05 y E2-11).
- El SuperAdmin indica la universidad. Una universidad desactivada no admite períodos nuevos (409).

### E2-02 · Consultar períodos académicos

Como Admin de Universidad, quiero consultar los períodos registrados, para revisar la configuración académica vigente de la universidad.

**Criterios de aceptación**

1. El Admin de Universidad puede consultar los períodos académicos de su universidad.
2. Cada período muestra sus fechas de inicio, término y cierre de notas.
3. No se muestran períodos pertenecientes a otras universidades.
4. La consulta distingue los períodos vigentes de los que ya terminaron o fueron desactivados.

**En la aplicación**

- Pantalla `/periodos`. API: `GET /api/academics/periods/`, filtrada por la universidad del usuario.
- Cada período muestra su código, sus tres fechas y un estado calculado por la API: Vigente, Por comenzar, Terminado o Desactivado.

### E2-03 · Editar período académico

Como Admin de Universidad, quiero editar un período académico, para corregir sus fechas o configuración.

**Criterios de aceptación**

1. El Admin de Universidad puede editar la configuración de un período académico de su universidad.
2. Se pueden modificar sus fechas mientras se mantenga una configuración válida.
3. Los cambios se reflejan al volver a consultar el período.
4. La modificación afecta el período común utilizado por las carreras de la universidad.

**En la aplicación**

- Pantalla `/periodos/<id>/editar`. API: `PATCH /api/academics/periods/<id>/`.
- Aplica las mismas reglas de fechas que al crearlo.
- No se cambian el año ni el semestre de un período que ya tiene secciones (409).
- Un período desactivado no se edita (409).

### E2-04 · Eliminar período académico

Como Admin de Universidad, quiero eliminar o desactivar un período académico que no deba utilizarse, para mantener la configuración vigente.

**Criterios de aceptación**

1. El Admin de Universidad puede eliminar o desactivar un período académico que no deba utilizarse.
2. Un período retirado deja de estar disponible para crear nuevas secciones.
3. La operación solo afecta períodos de la propia universidad.
4. Al consultar los períodos, se muestra el estado actualizado.

**En la aplicación**

- Acciones en `/periodos`. API: `POST .../periods/<id>/deactivate/`, `POST .../periods/<id>/activate/` y `DELETE .../periods/<id>/`.
- Un período desactivado no admite secciones nuevas ("El período académico debe estar activo.").
- Eliminar solo funciona con un período desactivado y sin secciones; si no, responde 409.

**Agregado en la implementación:** reactivar un período, salvo que su universidad esté desactivada (409).

### E2-05 · Crear curso

Como Admin de Carrera, quiero registrar un curso en mi carrera, para utilizarlo al crear sus secciones.

**Criterios de aceptación**

1. El Admin de Carrera puede registrar un curso dentro de su carrera.
2. El curso queda asociado a la carrera y facultad correspondientes.
3. Un Admin de Carrera no puede crear cursos en otra carrera.
4. El curso creado queda disponible para crear secciones en los períodos académicos de la universidad.

**En la aplicación**

- Pantalla `/cursos/nuevo`. API: `POST /api/academics/courses/` con sigla, nombre, período académico, cantidad de secciones (1 a 20) y cupos por sección (1 a 200).
- El curso queda siempre en la carrera del Admin: si envía otra, se ignora. El SuperAdmin indica la carrera.
- La sigla se guarda en mayúsculas y no se repite dentro de la carrera, ni con un curso desactivado.
- El curso y sus primeras secciones se crean juntos en una sola transacción (E2-11): si algo falla, no se guarda nada.
- Una universidad, facultad o carrera desactivada no admite cursos nuevos (409).

### E2-06 · Consultar cursos

Como Admin de Carrera, quiero consultar los cursos de mi carrera, para gestionar su oferta académica.

**Criterios de aceptación**

1. El Admin de Carrera puede consultar los cursos registrados en su carrera.
2. No se muestran cursos pertenecientes a carreras fuera de su alcance.
3. La consulta muestra la información y estado vigente de cada curso.
4. Un curso recién creado aparece en la lista de la carrera.

**En la aplicación**

- Pantalla `/cursos`, con la sigla, el nombre y el estado de cada curso. Detalle en `/cursos/<id>`, con sus secciones. API: `GET /api/academics/courses/` y `GET /api/academics/courses/<id>/`.
- El Admin de Carrera solo ve los de su carrera, y un curso de otra carrera responde 404. El SuperAdmin ve los de todas, con su carrera, facultad y universidad.

### E2-07 · Editar curso

Como Admin de Carrera, quiero editar un curso de mi carrera, para mantener actualizada su información.

**Criterios de aceptación**

1. El Admin de Carrera puede editar los datos de un curso de su carrera.
2. No se permite editar un curso perteneciente a otra carrera.
3. La edición conserva la asociación del curso con su carrera.
4. Al volver a consultar el curso, se muestran los datos actualizados.

**En la aplicación**

- Pantalla `/cursos/<id>/editar`. API: `PATCH /api/academics/courses/<id>/`, que cambia el nombre.
- La sigla y la carrera son de solo lectura. Un curso de otra carrera responde 404.
- Un curso desactivado, o de una carrera, facultad o universidad desactivada, no se edita (409).

### E2-08 · Eliminar curso

Como Admin de Carrera, quiero eliminar o desactivar un curso, para impedir que siga utilizándose cuando ya no corresponda.

**Criterios de aceptación**

1. El Admin de Carrera puede eliminar o desactivar un curso de su carrera.
2. Un curso retirado deja de estar disponible para crear nuevas secciones.
3. La operación no modifica otros cursos de la carrera.
4. Al consultar los cursos, se muestra el estado actualizado.

**En la aplicación**

- Acciones en `/cursos/<id>`. API: `POST .../courses/<id>/deactivate/`, `POST .../courses/<id>/activate/` y `DELETE .../courses/<id>/`.
- Un curso desactivado no admite secciones nuevas, y sus secciones existentes siguen activas.
- Eliminar solo funciona con un curso desactivado, sin secciones y sin syllabus; si no, responde 409.

**Agregado en la implementación:** reactivar un curso, salvo que su carrera, facultad o universidad estén desactivadas (409).

### E2-09 · Agregar profesor a planta docente

Como Admin de Carrera, quiero incorporar un profesor registrado en la universidad a la planta docente de mi carrera, para habilitar su asignación a secciones.

**Criterios de aceptación**

1. El Admin de Carrera puede agregar a la planta docente un usuario registrado como profesor en la universidad.
2. El profesor agregado queda asociado a la planta docente de la carrera.
3. Solo los profesores de la planta docente aparecen como opción para asignar una sección de esa carrera.
4. Al consultar la planta docente, se muestra el profesor incorporado.

**En la aplicación**

- Sección "Planta docente" de `/mi-carrera`. API: `GET` y `POST /api/academics/my-program/staff/`, con los candidatos en `GET .../staff/candidates/`.
- Los candidatos son los usuarios activos de la universidad con el rol Profesor que todavía no están en la planta. Un profesor no se repite en la misma carrera.
- Asignar (E2-15) y traspasar (E2-22) solo aceptan profesores de la planta.

### E2-10 · Quitar profesor de planta docente

Como Admin de Carrera, quiero retirar un profesor de la planta docente de mi carrera, para impedir nuevas asignaciones cuando ya no corresponda.

**Criterios de aceptación**

1. El Admin de Carrera puede retirar a un profesor de la planta docente de su carrera.
2. El profesor retirado deja de aparecer como opción para nuevas asignaciones de secciones.
3. La operación no elimina la cuenta institucional del profesor.
4. Al consultar la planta docente, se muestra la lista actualizada.

**En la aplicación**

- Acción en la planta docente de `/mi-carrera`. API: `DELETE /api/academics/my-program/staff/<id>/`.
- Borra solo su lugar en la planta: la cuenta, sus roles y las secciones que ya tenía asignadas quedan igual.

### E2-11 · Crear sección

Como Admin de Carrera, quiero crear una sección de un curso en un período académico, para habilitar su gestión académica.

**Criterios de aceptación**

1. El Admin de Carrera puede crear una sección seleccionando un curso de su carrera y un período académico de la universidad.
2. La sección queda asociada al curso, carrera, facultad y período correspondientes.
3. No se puede crear una sección de un curso perteneciente a otra carrera.
4. La sección creada aparece al consultar las secciones de la carrera.

**En la aplicación**

- Las primeras secciones se crean con el curso (E2-05): se elige un período activo de la universidad, la cantidad de secciones y sus cupos, y quedan numeradas desde 1, sin profesor.
- Después se agregan secciones con "Agregar sección" en el detalle del curso (`/cursos/<id>`). API: `POST /api/academics/sections/` con el curso y los cupos.
  - El número es el siguiente al mayor, para que las secciones vayan de 1 a n sin huecos.
  - La sección queda en el período de la sección 1 del curso.
  - El máximo es de 20 secciones por curso y período.
- Un curso de otra carrera responde "El curso no existe.".
- Un curso, período, carrera, facultad o universidad desactivados no admiten secciones nuevas (409).
- El curso y el período deben ser de la misma universidad, y el número no se repite para un mismo curso y período.

### E2-12 · Consultar secciones de la carrera

Como Admin de Carrera, quiero consultar las secciones de mi carrera, para supervisar su estado y configuración.

**Criterios de aceptación**

1. El Admin de Carrera puede consultar las secciones de su carrera.
2. La consulta permite identificar el curso, período y profesor asignado de cada sección cuando corresponda.
3. No se muestran secciones de carreras fuera de su alcance.
4. La información refleja el estado vigente de cada sección.

**En la aplicación**

- Pantalla `/secciones`, con el curso, el período, el número, los cupos, el profesor y el estado de cada sección, y un filtro por período. API: `GET /api/academics/sections/?academic_period=<id>`.
- Solo muestra las secciones de los cursos de la carrera del Admin; el SuperAdmin ve las de todas.

### E2-13 · Editar sección

Como Admin de Carrera, quiero editar los datos generales de una sección, para corregir su configuración.

**Criterios de aceptación**

1. El Admin de Carrera puede editar los datos generales de una sección de su carrera.
2. No se permite modificar una sección perteneciente a otra carrera.
3. Los cambios no eliminan el material, la asistencia ni las notas ya registradas en la sección.
4. Al volver a consultar la sección, se muestra la configuración actualizada.

**En la aplicación**

- Edición de cupos (1 a 200) en la tabla "Secciones del curso" de `/cursos/<id>`. API: `PATCH /api/academics/sections/<id>/`.
- El número, el curso y el período no se editan, y el profesor se cambia con E2-15 y E2-22.
- Los cupos no pueden quedar por debajo de los alumnos inscritos vigentes (400, "Los cupos no pueden ser menos que los alumnos inscritos (N).").
- Cambiar los cupos no toca las inscripciones, los ayudantes, la estructura, el material, la asistencia ni las notas: la edición solo escribe `capacity`, y el material (E4), las clases (E5) y las evaluaciones con sus notas (E6) pertenecen a la sección.
- Una sección de otra carrera responde 404. Una sección desactivada, o de una carrera, facultad o universidad desactivada, no se edita (409).

### E2-14 · Eliminar sección

Como Admin de Carrera, quiero eliminar o desactivar una sección creada por error, para mantener válida la oferta académica.

**Criterios de aceptación**

1. El Admin de Carrera puede eliminar o desactivar una sección creada por error o que ya no corresponda.
2. Una sección retirada deja de estar disponible para nuevas operaciones académicas.
3. La operación no modifica otras secciones del mismo curso.
4. Al consultar las secciones, se muestra el estado actualizado.

**En la aplicación**

- Acciones en la tabla "Secciones del curso" de `/cursos/<id>`. API: `POST .../sections/<id>/deactivate/`, `POST .../sections/<id>/activate/` y `DELETE .../sections/<id>/`.
- Una sección desactivada no admite profesor, traspaso, inscripciones, ayudantes, cambios de cupos ni propuestas de estructura (409).
- Eliminar solo funciona con una sección desactivada que sea la última de su curso y período, y sin inscripciones (también de alumnos desinscritos), ayudantes, estructura ni evaluaciones; si no, responde 409. Un profesor asignado no impide eliminarla.
- No toca las otras secciones ni el curso.

**Agregado en la implementación:** reactivar una sección, salvo que su carrera, facultad o universidad estén desactivadas (409).

### E2-15 · Asignar profesor a sección

Como Admin de Carrera, quiero asignar un profesor de la planta docente a una sección, para dejarlo a cargo de ella.

**Criterios de aceptación**

1. El Admin de Carrera puede asignar a una sección un profesor perteneciente a la planta docente de la carrera.
2. No se permite asignar a un profesor que no pertenezca a la planta docente de esa carrera.
3. El profesor queda asociado a la sección como responsable.
4. Al volver a consultar la sección, se muestra el profesor asignado.

**En la aplicación**

- Botón "Asignar" o "Cambiar" en la columna "Profesor" de `/secciones`, con un selector de la planta docente. API: `PUT /api/academics/sections/<id>/professor/`.
- Solo acepta profesores de la planta docente de la carrera. Una sección desactivada responde 409.
- El profesor queda como responsable: ve la sección en `/mis-secciones` (E2-20) y su curso en `/mis-cursos` (E3).

### E2-16 · Inscribir alumno en sección

Como Admin de Carrera, quiero inscribir un alumno registrado en la universidad en una sección, para incorporarlo a su lista de estudiantes.

**Criterios de aceptación**

1. No se permite inscribir dos veces al mismo alumno en la misma sección.
2. El alumno inscrito aparece en la lista de estudiantes de la sección.
3. La inscripción no constituye un sistema de toma de ramos y solo registra la pertenencia del alumno a la sección dentro de esta plataforma.
4. El Admin de Carrera puede inscribir en una sección a un alumno registrado en la universidad.

**En la aplicación**

- Pantalla `/secciones/<id>/alumnos`. API: `GET` y `POST /api/academics/sections/<id>/students/`, con los candidatos en `GET .../students/candidates/`.
- Los candidatos son los alumnos activos de la universidad que no están inscritos en la sección.
- Inscribir dos veces responde 400 ("Este alumno ya está inscrito en esta sección."). Volver a inscribir a un alumno desinscrito reactiva su inscripción.
- Solo registra que el alumno pertenece a la sección; no es toma de ramos.
- Una sección desactivada no admite inscripciones (409).

### E2-17 · Desinscribir alumno de sección

Como Admin de Carrera, quiero quitar un alumno de una sección, para corregir su lista de estudiantes.

**Criterios de aceptación**

1. El Admin de Carrera puede quitar de una sección a un alumno previamente inscrito.
2. Después de desinscribirlo, el alumno deja de aparecer en la lista activa de la sección.
3. No se puede desinscribir de una sección a un alumno que no esté inscrito en ella.
4. La operación solo afecta la inscripción en la sección seleccionada.

**En la aplicación**

- Acción en `/secciones/<id>/alumnos`. API: `DELETE /api/academics/sections/<id>/students/<inscripción>/`.
- Desactiva la inscripción en vez de borrarla, para conservar el historial.
- Una inscripción que no es de esa sección, o que ya estaba desinscrita, responde 404. Una sección desactivada responde 409.

### E2-18 · Asignar ayudante o corrector

Como Profesor, quiero asignar ayudantes o correctores a mi sección, para delegar tareas académicas permitidas.

**Criterios de aceptación**

1. El profesor puede asignar a su sección un usuario registrado como ayudante o corrector.
2. El usuario asignado queda vinculado a la sección con su rol correspondiente.
3. El ayudante o corrector asignado puede acceder a la sección dentro de los permisos de su rol.
4. La opción solo está disponible si la universidad tiene activados los roles de apoyo.

**En la aplicación**

- Pantalla `/mis-secciones/<id>/apoyo`. API: `GET` y `POST /api/academics/my-sections/<id>/support/`, con el usuario y el rol.
- Los candidatos son los usuarios activos de la universidad con ese rol. Un mismo usuario puede ser ayudante y corrector de la sección, pero no repetir el mismo rol.
- Si la universidad no usa roles de apoyo (E1-09), la pantalla no ofrece la opción y el `POST` responde 409. Una sección desactivada también responde 409.
- Una sección de otro profesor responde 404.

**Agregado en la implementación:** la pantalla `/secciones-de-apoyo` (`GET /api/academics/my-support-sections/`), donde el ayudante o corrector ve las secciones a las que fue asignado, con su rol y su profesor. Es lo que cubre el criterio 3 mientras no existan las funciones de la Épica 6, como ingresar notas.

### E2-19 · Quitar ayudante o corrector

Como Profesor, quiero quitar un ayudante o corrector de mi sección, para revocar sus permisos sobre ella.

**Criterios de aceptación**

1. El usuario retirado deja de tener los permisos de apoyo asociados a esa sección.
2. La operación no elimina la cuenta institucional del usuario.
3. Al consultar las asignaciones de apoyo, se muestra la lista actualizada.
4. El profesor puede quitar de su sección a un ayudante o corrector previamente asignado.

**En la aplicación**

- Acción en `/mis-secciones/<id>/apoyo`. API: `DELETE /api/academics/my-sections/<id>/support/<asignación>/`.
- Borra solo la asignación: la cuenta y sus roles quedan igual, y el usuario deja de ver la sección en `/secciones-de-apoyo`.
- Siempre se puede quitar, aunque la universidad ya no use roles de apoyo o la sección esté desactivada.

### E2-20 · Ver mis secciones

Como Profesor, quiero ver las secciones que tengo asignadas, para acceder rápidamente a las clases que debo gestionar.

**Criterios de aceptación**

1. Al ingresar, el profesor puede ver las secciones que tiene asignadas.
2. El profesor no ve como propias secciones que no tiene asignadas.
3. Desde la lista puede acceder a la gestión académica de cada sección.
4. Cada sección mostrada corresponde a la universidad y carrera en que el profesor tiene esa asignación.

**En la aplicación**

- Pantalla `/mis-secciones`, enlazada desde `/inicio`. API: `GET /api/academics/my-sections/`.
- Muestra solo las secciones donde es el profesor responsable, con su curso, período, carrera, universidad, cantidad de alumnos y estado. Las desactivadas aparecen marcadas.
- Desde cada sección se entra a su cronograma (E3-04), a sus alumnos (E2-21) y a sus ayudantes y correctores (E2-18).

### E2-21 · Ver alumnos de la sección

Como Profesor, quiero consultar los alumnos inscritos en mi sección, para gestionar sus actividades académicas.

**Criterios de aceptación**

1. El profesor puede consultar la lista de alumnos inscritos en una sección que tiene asignada.
2. La lista refleja las inscripciones vigentes de la sección.
3. El profesor no puede consultar por esta vista alumnos de una sección que no tiene asignada.
4. Los alumnos desinscritos dejan de aparecer en la lista activa.

**En la aplicación**

- Pantalla `/mis-secciones/<id>/alumnos`. API: `GET /api/academics/my-sections/<id>/students/`.
- Solo muestra las inscripciones activas. Una sección que el profesor no tiene asignada responde 404.

### E2-22 · Traspasar sección a otro profesor

Como Admin de Carrera, quiero cambiar el profesor responsable de una sección conservando su información existente, para asegurar continuidad cuando cambia el docente.

**Criterios de aceptación**

1. El Admin de Carrera puede cambiar el profesor responsable de una sección por otro profesor de la planta docente.
2. El nuevo profesor conserva acceso al syllabus y estructura, material, asistencia y notas existentes de la sección.
3. El traspaso no borra ni modifica la información académica ya registrada.
4. El profesor anterior deja de poder modificar la sección una vez realizado el traspaso.

**En la aplicación**

- Acción "Traspasar" en la tabla "Secciones del curso" de `/cursos/<id>`. API: `POST /api/academics/sections/<id>/transfer/` con el nuevo profesor, que debe ser de la planta docente.
- A diferencia de asignar (E2-15), exige que la sección ya tenga profesor y que el nuevo sea otro.
- Solo cambia el profesor responsable. El syllabus, la estructura, las inscripciones, los ayudantes, el material, la asistencia, las notas, las excepciones y los anuncios son de la sección o del curso, no del profesor, así que el nuevo sigue con ellos y nada se borra ni se modifica (criterios 2 y 3). Lo prueban `attendance/tests.py`, `materials/tests.py`, `grades/test_grades.py` (`test_despues_de_un_traspaso_las_notas_siguen_y_las_maneja_el_profesor_nuevo`), `exceptions/test_request.py` y `announcements/tests.py`.
- El profesor anterior deja de ver la sección en `/mis-secciones` y ya no puede proponer su estructura ni gestionar su material, su asistencia, sus notas, sus excepciones ni sus anuncios: la API le responde 404.

---

## Épica 3: Syllabus y planificación del curso

Gestiona el syllabus del curso y la estructura (unidades y cronograma) de cada sección. Toda propuesta o cambio pasa antes por la aprobación del Admin de Carrera.

Cómo funciona una propuesta, igual para el syllabus y para la estructura:

```
Borrador ──enviar──▶ En revisión ──aprobar──▶ Aprobada (vigente) ──nueva aprobación──▶ Reemplazada
   ▲                      │
   └──corregir── Rechazada ◀──rechazar con motivo
```

- **Syllabus:** es del curso y es un PDF estandarizado; el Admin de Carrera revisa su contenido.
- **Estructura:** es de la sección, con sus unidades y su cronograma.
- Un curso o una sección tiene a lo más una propuesta abierta (borrador, en revisión o rechazada) y una versión vigente. Las versiones reemplazadas quedan como historial.
- El alumno solo ve la versión vigente.

### E3-01 · Crear syllabus de curso

Como Profesor, quiero crear el syllabus de un curso, para proponer los contenidos y lineamientos académicos que regirán sus secciones.

**Criterios de aceptación**

1. Un profesor asignado puede crear una propuesta de syllabus para un curso que imparte.
2. La propuesta queda asociada al curso correspondiente y en estado de borrador hasta ser enviada a revisión.
3. Mientras no esté autorizada, la propuesta no reemplaza el syllabus vigente ni es visible para los alumnos.
4. El profesor puede consultar la propuesta creada antes de enviarla.

**En la aplicación**

- Pantalla `/mis-cursos/<sectionId>/syllabus`, desde "Mis cursos". API: `POST /api/syllabus/courses/<id>/syllabi/` abre un borrador, y `PUT /api/syllabus/syllabi/<id>/` guarda el PDF o, desde E3-14, el texto redactado.
- El PDF puede pesar hasta 10 MB y debe ser realmente un PDF.
- Solo abre o guarda quien dicta el curso ahora: un profesor con una sección activa del curso en un período activo. Los demás reciben 403.
- Un curso tiene a lo más una propuesta abierta (409). Un curso desactivado no admite propuestas (409).
- El borrador no reemplaza la versión vigente, y el alumno nunca lo ve.

### E3-02 · Consultar syllabus vigente

Como Profesor, quiero consultar el syllabus vigente del curso, para planificar mi sección respetando la versión autorizada.

**Criterios de aceptación**

1. El profesor puede consultar el syllabus vigente y autorizado del curso.
2. Solo se muestra como vigente una versión previamente aprobada por el Admin de Carrera.
3. Una propuesta pendiente o rechazada no reemplaza la versión vigente.
4. Cuando se autoriza un cambio, la consulta muestra la versión actualizada.

**En la aplicación**

- En `/mis-cursos/<sectionId>/syllabus`. API: `GET /api/syllabus/courses/<id>/current-syllabus/` y el PDF en `GET /api/syllabus/syllabi/<id>/file/`.
- Solo la propuesta aprobada es la vigente. Al aprobarse otra, la anterior pasa a Reemplazada y la consulta muestra la nueva.
- La consultan todos los profesores con una sección del curso, también de períodos anteriores.

### E3-03 · Editar syllabus propuesto

Como Profesor, quiero editar un syllabus que todavía no ha sido autorizado, para corregirlo antes de enviarlo a revisión.

**Criterios de aceptación**

1. El profesor puede editar una propuesta de syllabus mientras todavía no esté autorizada.
2. Los cambios quedan guardados en la misma propuesta.
3. Una propuesta que se encuentra pendiente de revisión no puede modificarse hasta que sea resuelta.
4. La edición no modifica el syllabus vigente mientras la propuesta no sea aprobada.

**En la aplicación**

- `PUT /api/syllabus/syllabi/<id>/`, en formato multipart, guarda en la misma propuesta un PDF nuevo y el motivo del cambio (E3-12).
- Solo se edita en Borrador o Rechazada. En revisión responde 409 ("Solo se puede editar una propuesta en borrador o rechazada.").
- La versión vigente no cambia.

### E3-04 · Crear propuesta de estructura

Como Profesor, quiero crear una propuesta de unidades y cronograma para mi sección, para planificar su desarrollo durante el período.

**Criterios de aceptación**

1. El profesor puede crear una propuesta de estructura para su sección con unidades y cronograma.
2. La propuesta queda asociada a la sección correspondiente.
3. Mientras no sea enviada y aprobada, los alumnos no ven la estructura propuesta.
4. El profesor puede consultar la propuesta antes de enviarla a revisión.

**En la aplicación**

- Pantalla `/mis-cursos/<sectionId>/cronograma`. API: `POST /api/syllabus/sections/<id>/structures/` abre un borrador, y `PUT /api/syllabus/structures/<id>/` guarda su contenido completo.
- Unidades: número, título y descripción. Cronograma: fecha, actividad y unidad opcional.
- Cada fecha debe estar dentro del período de la sección.
- Solo la abre el profesor de la sección (otra sección responde 404). Una sección tiene a lo más una propuesta abierta, y una sección desactivada no admite propuestas (409).
- El alumno solo ve la versión aprobada (E3-13).

### E3-05 · Editar propuesta de estructura

Como Profesor, quiero editar una propuesta aún no aprobada, para corregirla antes de enviarla.

**Criterios de aceptación**

1. El profesor puede editar una propuesta de estructura que todavía no haya sido aprobada.
2. Se pueden modificar sus unidades y fechas antes del envío o después de un rechazo.
3. Una propuesta pendiente de revisión no puede modificarse hasta que sea resuelta.
4. Los cambios no son visibles para los alumnos mientras la propuesta no sea aprobada.

**En la aplicación**

- `PUT /api/syllabus/structures/<id>/` reemplaza las unidades y el cronograma de la propuesta. Acepta una propuesta incompleta, porque lo completo se exige al enviarla.
- Solo se edita en Borrador o Rechazada; en revisión responde 409.
- El alumno sigue viendo la versión vigente.

### E3-06 · Enviar propuesta a revisión

Como Profesor, quiero enviar mi propuesta de syllabus o estructura al Admin de Carrera, para solicitar su validación y autorización.

**Criterios de aceptación**

1. El profesor puede enviar a revisión una propuesta de syllabus o de estructura.
2. Al enviarla, la propuesta queda en estado pendiente.
3. El Admin de Carrera correspondiente puede verla dentro de sus propuestas pendientes.
4. Mientras está pendiente, la propuesta no se publica para los alumnos.

**En la aplicación**

- Botón "Enviar a revisión" en las pantallas de syllabus y cronograma. API: `POST /api/syllabus/syllabi/<id>/submit/` y `POST /api/syllabus/structures/<id>/submit/`.
- Se envía una propuesta en Borrador o Rechazada, que pasa a En revisión y guarda quién la envió y cuándo.
- Requisitos para enviar:
  - Estructura: al menos una unidad y una fila en el cronograma.
  - Syllabus: el PDF y, si el curso ya tiene una versión vigente, el motivo del cambio (E3-12).
- Aparece en la lista del Admin de Carrera de la carrera del curso (E3-07), y el alumno no la ve.

### E3-07 · Consultar propuestas pendientes

Como Admin de Carrera, quiero ver las propuestas de syllabus y estructura pendientes de mi carrera, para saber cuáles debo revisar.

**Criterios de aceptación**

1. El Admin de Carrera puede consultar las propuestas de syllabus y estructura pendientes de su carrera.
2. Cada propuesta identifica el profesor, curso o sección y el tipo de propuesta.
3. No se muestran propuestas pertenecientes a otra carrera.
4. Las propuestas resueltas dejan de aparecer como pendientes.

**En la aplicación**

- Pantalla `/coordinacion/por-aprobar` ("Syllabus por aprobar"), con las propuestas en revisión de syllabus y de cronograma, de la más antigua a la más nueva según su envío, y contadores por estado.
- API: `GET /api/syllabus/syllabi/?status=in_review` y `GET /api/syllabus/structures/?status=in_review`.
- Cada propuesta muestra quién la envió, el curso o la sección y el tipo. El detalle de un cronograma está en `/coordinacion/cronogramas/<id>`.
- Solo incluye los cursos de la carrera del Admin. Los borradores no se ven, y una propuesta de otra carrera responde 404.
- Al aprobarla o rechazarla, deja de estar En revisión.

**Agregado en la implementación:** la "Revisión automática" del detalle de cada propuesta, con lo que la aplicación puede comprobar sola: si el syllabus tiene el PDF, y si la estructura tiene unidades, tiene actividades y todas sus fechas caen dentro del período. El contenido lo sigue revisando el Admin de Carrera.

### E3-08 · Aprobar propuesta

Como Admin de Carrera, quiero validar y aprobar una propuesta de syllabus o estructura de mi carrera, para autorizar su publicación.

**Criterios de aceptación**

1. El Admin de Carrera puede aprobar una propuesta pendiente de syllabus o estructura de su carrera.
2. Una propuesta aprobada cambia su estado a aprobada.
3. Si corresponde a un syllabus, pasa a ser la versión vigente del curso.
4. Si corresponde a la estructura de una sección, queda publicada y disponible para los alumnos inscritos.

**En la aplicación**

- Botón "Aprobar" en la revisión. API: `POST /api/syllabus/syllabi/<id>/approve/` y `POST /api/syllabus/structures/<id>/approve/`.
- Solo se aprueba una propuesta En revisión; en otro estado responde 409. Guarda quién la aprobó y cuándo.
- Pasa a Aprobada y es la versión vigente del curso (syllabus) o de la sección (estructura). La vigente anterior pasa a Reemplazada.
- La estructura aprobada queda visible para los alumnos inscritos en la sección (E3-13).
- No se revisa una propuesta de un curso, sección, carrera, facultad o universidad desactivados (409).

### E3-09 · Rechazar propuesta

Como Admin de Carrera, quiero rechazar una propuesta de syllabus o estructura de mi carrera indicando un motivo, para que el profesor pueda corregirla.

**Criterios de aceptación**

1. El Admin de Carrera puede rechazar una propuesta pendiente de su carrera.
2. No se permite rechazar una propuesta sin indicar el motivo.
3. La propuesta rechazada no se publica ni reemplaza contenido vigente.
4. El profesor puede ver el rechazo y su motivo.

**En la aplicación**

- Botón "Rechazar" con el campo del motivo. API: `POST /api/syllabus/syllabi/<id>/reject/` y `POST /api/syllabus/structures/<id>/reject/` con `{"reason": "..."}`.
- Sin motivo responde 400 ("El motivo de rechazo es obligatorio."), y la base de datos tampoco admite una propuesta rechazada sin motivo.
- La propuesta pasa a Rechazada, y la versión vigente no cambia.
- El profesor ve el estado y el motivo en sus pantallas de syllabus y cronograma (E3-10).

### E3-10 · Consultar estado de propuesta

Como Profesor, quiero consultar el estado de mis propuestas de syllabus y estructura, para saber si fueron autorizadas o requieren cambios.

**Criterios de aceptación**

1. El profesor puede consultar el estado de cada propuesta enviada: pendiente, aprobada o rechazada.
2. Si la propuesta fue rechazada, se muestra el motivo registrado por el Admin de Carrera.
3. La consulta distingue las propuestas de syllabus de las propuestas de estructura.
4. El estado se actualiza después de que el Admin de Carrera resuelve la propuesta.

**En la aplicación**

- `/mis-cursos` muestra una tarjeta por sección con el estado del syllabus del curso y del cronograma de la sección: el de la propuesta abierta, o Aprobado o Pendiente si no hay. La tarjeta se marca como Nuevo (falta proponer el syllabus), Por completar o Activo (syllabus y cronograma aprobados). Las pantallas `/mis-cursos/<sectionId>/syllabus` y `/mis-cursos/<sectionId>/cronograma` muestran el detalle.
- API: `GET /api/syllabus/my-courses/`, `GET /api/syllabus/my-sections/` y el detalle de cada propuesta.
- Estados: Borrador, En revisión, Aprobada, Rechazada y Reemplazada. Una propuesta rechazada muestra su motivo.
- El estado se lee de la API cada vez, así que refleja la resolución del Admin de Carrera.

### E3-11 · Corregir propuesta rechazada

Como Profesor, quiero corregir y reenviar una propuesta de syllabus o estructura rechazada, para solicitar nuevamente su autorización.

**Criterios de aceptación**

1. El profesor puede corregir una propuesta que haya sido rechazada.
2. La propuesta corregida conserva el contexto del rechazo anterior y puede volver a enviarse a revisión.
3. Al reenviarla, vuelve a quedar en estado pendiente.
4. La corrección no se publica para alumnos hasta recibir una nueva aprobación.

**En la aplicación**

- La propuesta rechazada se edita con el mismo `PUT` de E3-03 o E3-05 y se reenvía con el mismo `submit` de E3-06.
- Es la misma propuesta, no una copia: el motivo del rechazo se conserva y se muestra mientras se corrige, hasta un nuevo rechazo.
- Al reenviarla vuelve a En revisión. El alumno sigue viendo la versión vigente hasta la nueva aprobación.

### E3-12 · Solicitar cambio al syllabus autorizado

Como Profesor, quiero proponer un cambio al syllabus ya autorizado indicando su motivo, para que el Admin de Carrera lo revise antes de reemplazar la versión vigente.

**Criterios de aceptación**

1. El profesor puede proponer un cambio al syllabus vigente indicando qué desea modificar y el motivo.
2. La solicitud de cambio se envía al mismo flujo de revisión del Admin de Carrera.
3. Mientras la solicitud esté pendiente o sea rechazada, el syllabus vigente continúa visible sin cambios.
4. Solo una solicitud aprobada reemplaza el syllabus vigente.

**En la aplicación**

- Con un syllabus vigente, abrir una propuesta (`POST /api/syllabus/courses/<id>/syllabi/`) crea un borrador con una copia del PDF vigente.
- El profesor sube el PDF modificado y escribe el motivo del cambio, que es obligatorio para enviarlo ("Para enviar un cambio al syllabus vigente, falta indicar el motivo del cambio.").
- Sigue el mismo flujo de E3-06 a E3-09. Mientras tanto, la versión vigente sigue visible sin cambios.
- Al aprobarse, la nueva pasa a ser la vigente y la anterior queda como Reemplazada.
- La estructura de la sección funciona igual: abrir una propuesta sobre una versión vigente copia sus unidades y su cronograma.

### E3-13 · Consultar syllabus y cronograma

Como Alumno, quiero consultar el syllabus del curso y el cronograma aprobado de mi sección, para conocer su planificación.

**Criterios de aceptación**

1. El alumno puede consultar el syllabus autorizado del curso y el cronograma aprobado de la sección en la que está inscrito.
2. No se muestran propuestas pendientes ni rechazadas.
3. El alumno no puede consultar syllabus o cronogramas de secciones en las que no está inscrito.
4. Cuando se aprueba una actualización, la consulta muestra el contenido vigente.

**En la aplicación**

- Pantallas `/mis-cursos`, `/mis-cursos/<sectionId>/syllabus` y `/mis-cursos/<sectionId>/cronograma`, las mismas del profesor, que al alumno le muestran solo lo aprobado.
- API: `GET /api/syllabus/my-courses/`, `GET /api/syllabus/courses/<id>/current-syllabus/`, `GET /api/syllabus/syllabi/<id>/file/` (PDF vigente) y `GET /api/syllabus/sections/<id>/current-structure/`.
- Solo incluye las secciones con una inscripción activa del alumno. Otra sección o curso responde 404.
- El alumno ve el contenido vigente y desde cuándo rige, sin datos de la revisión ni propuestas. En `/mis-cursos`, cada parte aparece como Disponible o Pendiente.
- Al aprobarse una versión nueva, la consulta muestra esa.

### E3-14 · [CC] Redactar syllabus manualmente · Nuevo

Cambio solicitado por el cliente: permitir la redacción directa del syllabus en la plataforma.

Como Profesor, quiero escribir el contenido del syllabus manualmente dentro de la plataforma, para elaborar una propuesta sin depender de un archivo externo.

**Criterios de aceptación**

1. El profesor asignado a un curso puede redactar directamente el contenido de una propuesta de syllabus desde la plataforma, sin tener que subir un archivo.
2. El contenido escrito se puede guardar como borrador asociado al curso y se mantiene disponible cuando el profesor vuelve a consultarlo.
3. El profesor puede modificar el contenido redactado mientras la propuesta permita edición según el flujo vigente.
4. Una propuesta redactada manualmente puede enviarse al flujo existente de revisión y aprobación del Admin de Carrera; mientras no esté aprobada, no reemplaza el syllabus vigente ni queda visible para los alumnos.

**En la aplicación**

- En `/mis-cursos/<sectionId>/syllabus`, el profesor elige el formato de la propuesta: "Subir PDF" o "Redactar en la plataforma". El texto se escribe en Markdown, con las pestañas "Escribir" y "Vista previa" y un contador de caracteres, y se guarda con el mismo `PUT /api/syllabus/syllabi/<id>/` de E3-03, en el campo `content`.
- **Un syllabus es un PDF o un texto, no los dos.** Guardar un texto quita el PDF de la propuesta, y subir un PDF borra el texto; la pantalla lo avisa antes de guardar. La base de datos rechaza una propuesta con los dos. Un texto vacío o de solo espacios no quita el PDF. Un `PUT` con PDF y texto a la vez responde 400.
- El texto puede tener hasta 50.000 caracteres (400 si pasa). Cada salto de línea cuenta como un carácter, igual que en el contador: el navegador lo envía como `\r\n` y la API lo guarda como `\n`.
- El flujo es el mismo de E3-01 a E3-13: se edita en borrador o rechazada, se envía si tiene PDF o texto ("Para enviarla, falta adjuntar el PDF o redactar el syllabus.", 409), el Admin de Carrera lo lee en la misma tarjeta de revisión y el alumno lo ve recién cuando se aprueba. Al proponer un cambio, la propuesta parte con una copia del texto vigente, como con el PDF (E3-12).
- La API manda `content` (el Markdown, o `null` si es un PDF) junto a `file` en el detalle, en la versión vigente y en lo que ve el alumno.
- "Descargar PDF" aparece donde se muestra un texto redactado: el alumno con la versión vigente, el profesor con la vigente y con su propuesta (también sin guardar), y el Admin de Carrera al revisar. Usa la impresión del navegador ("Guardar como PDF"), con una hoja que solo tiene el curso y el syllabus, así que el PDF se ve igual que la pantalla.
- El Markdown se convierte con `marked` y se limpia con `DOMPurify`, que quita scripts, atributos `on*` y enlaces `javascript:`, porque lo escribe un profesor y lo leen otras personas. Los enlaces abren en otra pestaña.
- También se quitan, aunque no ejecuten código: los formularios, que podrían mandar datos a otro sitio; `<style>` y el atributo `style`, que podrían ocultar la página o taparla con una imitación; las imágenes, el video y el audio, porque se cargan desde otro sitio, que sabría quién abrió el syllabus y cuándo; y los atributos `class` e `id`, para que el texto no use las clases de la plataforma (por ejemplo, para imitar su navegación) ni repita sus id. Un syllabus con imágenes se sube como PDF.

---

## Épica 4: Material del curso

El profesor publica material en su sección y el alumno lo consulta y lo descarga, en lugar de recibirlo por correo. El profesor y su ayudante lo publican, lo reemplazan y lo eliminan (E4-01 a E4-04), y el alumno inscrito lo ve y lo descarga (E4-05 y E4-06), en la misma pantalla del panel del curso.

- El material es de la sección, no de quien lo sube: si la sección cambia de profesor (E2-22), el nuevo sigue con él.
- Se guarda en la base de datos, igual que el PDF del syllabus. Las decisiones están en [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#material-del-curso).
- Además del profesor, lo sube, lo consulta, lo reemplaza y lo elimina el ayudante de la sección. El corrector no.

### E4-01 · Subir material · Nuevo

Como Profesor, quiero subir material a mi curso, para ponerlo a disposición de mis alumnos.

**Criterios de aceptación**

1. El profesor puede subir uno o más archivos de material a una sección que tiene asignada.
2. Cada archivo queda asociado a la sección y muestra su nombre y fecha de publicación.
3. El material publicado queda disponible para los alumnos inscritos en la sección.
4. Un profesor no puede publicar material en una sección que no tiene asignada.

**En la aplicación**

- Pantalla `/mis-cursos/<sectionId>/material`, desde "Material" en el panel del curso. API: `POST /api/materials/sections/<id>/`, en formato multipart, con un archivo por solicitud.
- La pantalla deja elegir varios archivos y los sube de a uno, en orden. Cada uno muestra si se subió o por qué no, y al terminar la lista se vuelve a pedir a la API. Lo que no se subió se vuelve a elegir.
- Se aceptan PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV, PNG, JPG, WEBP y ZIP, de hasta 10 MB. El backend revisa la extensión y los primeros bytes del archivo, y que el CSV esté en UTF-8 (400). El tipo lo fija el backend, no el navegador.
- Si el nombre ya está en la sección, sin distinguir mayúsculas, el archivo queda con el primer número libre: `guia-1.pdf`, `guia-2.pdf`. Una copia descargada y vuelta a subir sigue esa numeración, y un número que ya venía en el nombre se respeta (`clase-3-1.pdf`). La pantalla avisa con qué nombre quedó.
- Solo se publica en una sección activa de un período activo, con su universidad, facultad, carrera y curso activos (409). En las demás, la pantalla no ofrece subir.
- Otra sección, o una de otra universidad, responde 404.
- Criterio 3: los alumnos inscritos en la sección lo ven y lo descargan (E4-05 y E4-06).

**Agregado en la implementación**

- El ayudante de la sección también publica, desde `/secciones-de-apoyo/<sectionId>/material`. Si la universidad no usa roles de apoyo (E1-09), responde 409, igual que al ingresar notas, y la pantalla le explica que solo puede consultar.
- Cada subida queda en un registro con el archivo, quién y cuándo, sin copiar su contenido. No tiene pantalla.

### E4-02 · Consultar material publicado · Nuevo

Como Profesor, quiero consultar el material publicado en mi curso, para revisar qué recursos están disponibles.

**Criterios de aceptación**

1. El profesor puede consultar el material actualmente publicado en su sección.
2. La consulta muestra los archivos asociados a la sección con su información de publicación.
3. No se muestra material de secciones fuera del alcance del profesor.
4. Los archivos eliminados dejan de aparecer como material vigente.

**En la aplicación**

- En `/mis-cursos/<sectionId>/material`. API: `GET /api/materials/sections/<id>/`, con la sección, si recibe material nuevo y su material, del más nuevo al más antiguo: nombre, tipo, tamaño, quién lo subió y fecha y hora de publicación.
- El profesor ve el material de todas sus secciones, también las de períodos anteriores, donde ya no puede subir.
- Al traspasar la sección (E2-22), el profesor nuevo ve su material y el anterior deja de verlo.
- Otra sección, o una de otra universidad, responde 404.
- Criterio 4: un material eliminado (E4-04) deja de aparecer en la lista y su descarga responde 404.

**Agregado en la implementación**

- Abrir o descargar cada archivo: `GET /api/materials/<id>/file/`. PDF e imágenes se abren en otra pestaña y el resto se descarga. Es el mismo endpoint que usa el alumno en E4-06.
- El ayudante de la sección también consulta, desde `/secciones-de-apoyo/<sectionId>/material`.

### E4-03 · Reemplazar material · Nuevo

Como Profesor, quiero reemplazar un archivo publicado, para corregir o actualizar su contenido.

**Criterios de aceptación**

1. El profesor puede reemplazar un archivo previamente publicado en su sección.
2. Después del reemplazo, el material vigente corresponde al nuevo archivo.
3. Los alumnos inscritos acceden al archivo actualizado.
4. El reemplazo no afecta otros materiales de la sección.

**En la aplicación**

- En `/mis-cursos/<sectionId>/material`, con "Reemplazar" en la fila del archivo. API: `PUT /api/materials/<id>/`, en formato multipart, con el archivo nuevo.
- El archivo nuevo pasa las mismas validaciones que al subir (400) y puede ser de otro tipo aceptado.
- Sigue siendo el mismo material: conserva quién lo publicó y cuándo, y guarda quién lo reemplazó y cuándo, que la lista muestra bajo la fecha de publicación. La descarga entrega el archivo nuevo.
- Si el archivo nuevo se llama como el actual, el nombre no cambia. Si no, se numera como al subir, sin contar el nombre del propio material.
- Solo cambia ese material. Solo se reemplaza en una sección activa de un período activo (409). Otra sección, o una de otra universidad, responde 404, y también un material que otra persona eliminó mientras tanto.
- Criterio 3: los alumnos inscritos ven el archivo nuevo, con su fecha de actualización, y lo descargan (E4-05 y E4-06).

**Agregado en la implementación**

- El ayudante de la sección también reemplaza, desde `/secciones-de-apoyo/<sectionId>/material`, con la misma condición que al publicar.
- El reemplazo queda en el registro, con el archivo nuevo, quién y cuándo.

### E4-04 · Eliminar material · Nuevo

Como Profesor, quiero eliminar material publicado, para retirar contenido que ya no corresponde.

**Criterios de aceptación**

1. El profesor puede eliminar un material publicado en su sección.
2. Después de eliminarlo, el archivo deja de aparecer entre los materiales vigentes para los alumnos.
3. La eliminación afecta únicamente al material seleccionado.
4. Un profesor no puede eliminar material de una sección que no tiene asignada.

**En la aplicación**

- En `/mis-cursos/<sectionId>/material`, con "Eliminar" en la fila del archivo, que pide confirmación nombrando el archivo. API: `DELETE /api/materials/<id>/`, que responde 204.
- Borra el material con su archivo: deja de aparecer en la lista, su descarga responde 404 y su nombre queda libre para otro archivo.
- Solo se elimina ese material. Solo se elimina en una sección activa de un período activo (409). Un profesor sin la sección asignada, o de otra universidad, recibe 404, y también quien intenta eliminar un material que ya no existe; en ese caso la pantalla cierra el diálogo y lo avisa.
- Criterio 2: el material deja de existir para todos: el alumno ya no lo ve ni lo descarga (E4-05 y E4-06).

**Agregado en la implementación**

- El ayudante de la sección también elimina, desde `/secciones-de-apoyo/<sectionId>/material`, con la misma condición que al publicar.
- En el registro queda qué archivo se eliminó, quién y cuándo, sin su contenido.

### E4-05 · Ver material del curso · Nuevo

Como Alumno, quiero ver los materiales disponibles en mis cursos, para identificar los recursos de estudio.

**Criterios de aceptación**

1. El alumno puede ver los materiales vigentes de las secciones en las que está inscrito.
2. Los materiales se muestran agrupados por su sección.
3. No se muestran materiales eliminados ni materiales de secciones en las que el alumno no está inscrito.
4. La vista refleja los reemplazos realizados por el profesor.

**En la aplicación**

- Pantalla `/mis-cursos/<sectionId>/material`, desde "Material" en el panel del curso: la misma del profesor, que al alumno le muestra solo la lista. API: `GET /api/materials/sections/<id>/`, que le responde `viewer: "student"` y `can_upload: false`.
- Muestra el material de la sección, del más nuevo al más antiguo, con nombre, tipo, tamaño, fecha de publicación y, si se reemplazó, la fecha de actualización. No dice quién lo subió ni quién lo reemplazó, como el syllabus vigente (E3-13), y no ofrece subir, reemplazar ni eliminar.
- Cada curso de "Mis cursos" es una sección del alumno, así que el material queda agrupado por sección.
- Solo las secciones con una inscripción activa del alumno, también las de períodos anteriores y las desactivadas, como el syllabus. Otra sección, o una de otra universidad, responde 404, y al desinscribirse deja de verlo.
- Lo eliminado no aparece, y un reemplazo se ve con el nombre del archivo nuevo y su fecha de actualización.

**Agregado en la implementación**

- Una cuenta con varios roles entra a cada sección según lo que es en ella: la API dice en `viewer` si es del equipo de la sección (`staff`) o alumno (`student`), así que una profesora que también es alumna en otra sección ve en cada una lo que le corresponde.

### E4-06 · Descargar material · Nuevo

Como Alumno, quiero descargar un material de mi curso, para utilizarlo fuera de la plataforma.

**Criterios de aceptación**

1. El alumno puede descargar un archivo de material visible en una sección en la que está inscrito.
2. La descarga entrega el archivo vigente publicado por el profesor.
3. No se permite descargar material de una sección a la que el alumno no tenga acceso.
4. La descarga no modifica el material almacenado en la plataforma.

**En la aplicación**

- Desde el nombre de cada archivo en `/mis-cursos/<sectionId>/material`. API: `GET /api/materials/<id>/file/`, el mismo endpoint del profesor y del ayudante (E4-02).
- PDF e imágenes se abren en otra pestaña y el resto se descarga. Entrega el archivo vigente, también después de un reemplazo.
- El material de una sección donde el alumno no tiene una inscripción activa, o uno eliminado, responde 404.
- Descargar no cambia el material ni deja registro. Subir, reemplazar o eliminar como alumno responde 403.

---

## Épica 5: Asistencia

El profesor registra la asistencia de cada clase de su sección, la consulta, corrige sus marcas y ve la situación acumulada de cada alumno, en lugar de llevarla en planillas. El alumno consulta sus marcas y su porcentaje.

- Una clase es una fecha de la sección, y cada alumno inscrito tiene en ella una marca: Presente, Ausente o Justificado.
- El porcentaje de un alumno son sus presentes sobre las clases en que tiene marca, como entero. Justificado cuenta como ausencia: solo Presente es asistencia (E5-04, E5-06 y los reportes de la Épica 10, incluidos los de rendimiento por facultad y por carrera, E10-05 y E10-06).
- La asistencia es de la sección, no del profesor: si la sección cambia de profesor (E2-22), el nuevo sigue con ella.
- La registra, la corrige y la consulta el profesor de la sección; el alumno inscrito ve solo lo suyo. Las decisiones están en [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#asistencia).

### E5-01 · Registrar asistencia · Nuevo

Como Profesor, quiero registrar la asistencia de los alumnos en una clase, para mantener un registro académico del curso.

**Criterios de aceptación**

1. El profesor puede registrar la asistencia de los alumnos inscritos para una clase o fecha de su sección.
2. Se puede guardar una marca de asistencia para cada alumno inscrito.
3. El registro queda asociado a la sección y a la clase o fecha correspondiente.
4. Un profesor no puede registrar asistencia en una sección que no tiene asignada.

**En la aplicación**

- Pantalla `/mis-cursos/<sectionId>/asistencia/nueva`, desde "Registrar clase" en la asistencia de la sección ("Asistencia" en el panel del curso). API: `POST /api/attendance/sections/<id>/`, con la fecha y una marca por alumno inscrito: Presente, Ausente o Justificado.
- Todos los alumnos parten sin marca. La pantalla no envía mientras falte alguno y dice cuántos faltan; la API rechaza lo mismo (400 en `records`), y también un alumno repetido o que no está inscrito. Si algo falla, no se guarda nada.
- La fecha parte en hoy y debe estar dentro del período de la sección, sin pasar de hoy (400 en `date`). Una sección tiene una sola clase por fecha: una fecha ya registrada responde 400, y sus marcas se corrigen desde la clase (E5-03).
- Al guardar, lleva a la clase con las marcas guardadas (E5-02).
- Solo se registra en una sección activa de un período activo que ya comenzó, con su universidad, facultad, carrera y curso activos (409). Tampoco en una sección sin alumnos inscritos (400). En esos casos la pantalla no ofrece registrar y explica por qué; la API lo dice en `record_blocker`, por ejemplo «El período 2027-10 comienza el 01/03/2027.».
- Un profesor sin la sección asignada, o de otra universidad, recibe 404, igual que el SuperAdmin, que no tiene secciones propias. El alumno, el ayudante y el corrector reciben 403.

**Agregado en la implementación**

- La clase guarda quién la registró y cuándo, y la consulta (E5-02) lo muestra.

### E5-02 · Consultar asistencia por clase · Nuevo

Como Profesor, quiero revisar la asistencia registrada para una clase, para verificar las marcas guardadas.

**Criterios de aceptación**

1. El profesor puede consultar la asistencia registrada para una clase o fecha de su sección.
2. La consulta muestra la marca guardada para cada alumno inscrito.
3. No se muestran registros de asistencia de secciones fuera del alcance del profesor.
4. Los cambios guardados se reflejan al volver a consultar la clase.

**En la aplicación**

- Pantalla `/mis-cursos/<sectionId>/asistencia`, desde "Asistencia" en el panel del curso: las clases registradas, de la más reciente a la más antigua. API: `GET /api/attendance/sections/<id>/`. Cada fecha abre la clase en `/mis-cursos/<sectionId>/asistencia/<classId>`. API: `GET /api/attendance/classes/<id>/`.
- La clase muestra la marca de cada alumno inscrito hoy. Quien se inscribió después de la clase aparece "Sin registro", y quien se desinscribió no aparece, aunque su marca se conserva, como en el libro de notas (E6-07).
- El profesor consulta también las secciones de períodos anteriores y las desactivadas, donde ya no registra clases.
- Al traspasar la sección (E2-22), el profesor nuevo ve su asistencia y el anterior deja de verla.
- Una sección o una clase de otro profesor, o de otra universidad, responde 404.
- Criterio 4: al volver a consultar la clase se ve lo que se guardó al registrarla (E5-01) o al corregirla (E5-03).

**Agregado en la implementación**

- La lista de clases muestra, para cada una, cuántos alumnos inscritos quedaron presentes, ausentes y justificados, cuántos no tienen marca y quién la registró.

### E5-03 · Corregir asistencia · Nuevo

Como Profesor, quiero corregir una marca de asistencia, para solucionar errores de registro.

**Criterios de aceptación**

1. El profesor puede corregir una marca de asistencia previamente registrada.
2. La corrección queda asociada al mismo alumno, sección y clase o fecha.
3. Después de guardar, la consulta por clase muestra la nueva marca.
4. La corrección actualiza los cálculos consolidados de asistencia correspondientes.

**En la aplicación**

- Desde la clase (`/mis-cursos/<sectionId>/asistencia/<classId>`), "Corregir marcas" cambia la columna de marcas por los selectores, en la misma pantalla y con las marcas guardadas. "Guardar cambios" envía solo las que cambiaron, y "Cancelar" deja todo como estaba. API: `PUT /api/attendance/classes/<id>/`, con las marcas que cambian; las demás quedan como estaban.
- La corrección cambia la marca que ya existe, así que el alumno, la clase y su fecha son los mismos (criterio 2). La fecha de una clase no se cambia y una clase no se elimina.
- A un alumno "Sin registro", que se inscribió después de la clase, se le puede dar una marca, sin obligación. A nadie se le quita la marca. Un alumno que no está inscrito hoy o que viene repetido responde 400, y no se guarda nada; una corrección sin marcas, también.
- Al guardar, la clase muestra las marcas nuevas con un aviso (criterio 3). Los totales de la lista de clases y el resumen por alumno (E5-04) se calculan al consultar, así que reflejan la corrección (criterio 4).
- Lo desactivado responde 409, como al registrar (E5-01): la pantalla no ofrece corregir y dice por qué. La API lo dice en `can_record` y `record_blocker` del detalle de la clase.
- Un profesor sin la sección asignada, o de otra universidad, recibe 404, igual que el SuperAdmin. El alumno, el ayudante y el corrector reciben 403. Después de un traspaso (E2-22), corrige el profesor nuevo.

**Agregado en la implementación**

- Cada cambio de una marca queda en un registro, sin pantalla: la marca anterior, la nueva, quién la cambió y cuándo (`AttendanceEvent`). Darle marca a un alumno sin registro no queda en él.

### E5-04 · Consultar asistencia consolidada · Nuevo

Como Profesor, quiero ver una vista consolidada de asistencia del curso, para identificar la situación acumulada de cada alumno.

**Criterios de aceptación**

1. El profesor puede consultar una vista consolidada de asistencia de su sección.
2. La vista muestra la situación acumulada de cada alumno a partir de las clases registradas.
3. Los porcentajes o totales se actualizan cuando se registra o corrige asistencia.
4. El profesor no puede consultar por esta vista secciones que no tiene asignadas.

**En la aplicación**

- Pantalla `/mis-cursos/<sectionId>/asistencia/resumen`, desde "Ver resumen" en la asistencia de la sección, que aparece cuando hay clases registradas. API: `GET /api/attendance/sections/<id>/summary/`.
- Una fila por alumno inscrito hoy, con en cuántas clases quedó presente, ausente y justificado, en cuántas no tiene marca y su porcentaje de asistencia. Quien se desinscribió no aparece, como en la consulta por clase.
- El porcentaje es entero: presentes sobre las clases en que el alumno tiene marca, redondeado al más cercano (,5 hacia arriba). Justificado cuenta como ausencia. Quien se inscribió después no pierde por las clases anteriores, y sin marcas aparece "—". No se destaca a nadie bajo un mínimo, porque ninguna tarjeta lo define.
- Se calcula al consultar, así que refleja lo registrado (E5-01) y lo corregido (E5-03) (criterio 3).
- Se consulta también en una sección desactivada o de un período anterior.
- Una sección de otro profesor, o de otra universidad, responde 404, igual que al SuperAdmin (criterio 4). El alumno, el ayudante y el corrector reciben 403.

### E5-05 · Consultar mi asistencia · Nuevo

Como Alumno, quiero consultar mis marcas de asistencia por clase, para verificar mi registro.

**Criterios de aceptación**

1. El alumno puede consultar sus propias marcas de asistencia por clase en cada sección en que está inscrito.
2. El alumno no puede ver las marcas de asistencia de otros alumnos.
3. Las correcciones realizadas por el profesor se reflejan en la consulta.
4. No se muestran registros de secciones a las que el alumno no pertenece.

**En la aplicación**

- Pantalla `/mis-cursos/<sectionId>/asistencia`, desde "Asistencia" en el panel del curso, la misma del profesor. API: `GET /api/attendance/sections/<id>/`, que dice en `viewer` si quien pide es el profesor (`staff`) o un alumno inscrito (`student`), como el material. Una cuenta con los dos roles entra a cada sección según lo que es en ella.
- El alumno ve cada clase registrada, de la más reciente a la más antigua, con su fecha y su marca. Las clases anteriores a su inscripción aparecen "Sin registro".
- Solo ve lo suyo: ni las marcas de los demás alumnos ni quién registró o corrigió (criterio 2). Registrar, el detalle de cada clase y el resumen por alumno siguen siendo del profesor, y el alumno recibe 403.
- Una marca corregida (E5-03) se ve con su valor actual (criterio 3).
- Ve las secciones donde tiene una inscripción activa, también de períodos anteriores y desactivadas, como el material. Al desinscribirse deja de verla, y la inscripción cuenta mientras la cuenta tenga el rol Alumno. Otra sección, o una de otra universidad, responde 404 (criterio 4).

**Agregado en la implementación**

- Una marca corregida dice "Corregida el DD-MM-AAAA", con el día de la última corrección, sin decir quién ni cuál era la anterior.

### E5-06 · Consultar porcentaje de asistencia · Nuevo

Como Alumno, quiero ver mi porcentaje acumulado de asistencia, para conocer mi situación en el curso.

**Criterios de aceptación**

1. El alumno puede consultar su porcentaje acumulado de asistencia en cada sección.
2. El porcentaje se calcula a partir de las clases con asistencia registrada.
3. El valor se actualiza después de registrar o corregir una marca.
4. El alumno solo puede consultar su propio porcentaje.

**En la aplicación**

- En la misma pantalla de E5-05, arriba de sus marcas: su porcentaje y sobre cuántas clases con marca se calcula. La API lo entrega en `percentage`.
- Es el mismo cálculo del resumen del profesor (E5-04): presentes sobre las clases en que tiene marca, entero, y Justificado cuenta como ausencia. Las clases anteriores a su inscripción no cuentan, y sin marcas aparece "—" (criterio 2).
- Se calcula al consultar, así que refleja lo registrado (E5-01) y lo corregido (E5-03) (criterio 3).
- Solo se consulta el propio: la respuesta no trae nada de los demás alumnos, y el resumen por alumno del profesor le responde 403 (criterio 4).

**Agregado en la implementación**

- Además del porcentaje, sus presentes, ausentes y justificados, con una nota que explica cómo se calcula.

---

## Épica 6: Registro de notas

Una nota pertenece a un alumno inscrito y a una evaluación de la sección, y tiene un estado: **Pendiente** de validación, **Oficial** o **Rechazada**. La del profesor es oficial desde que la ingresa; la de un ayudante o corrector queda pendiente hasta que el profesor la aprueba o la rechaza. Solo las oficiales las ve el alumno y entran al promedio. Las decisiones de esta épica están en [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#evaluaciones-y-notas).

### E6-01 · Crear evaluación · Nuevo

Como Profesor, quiero crear una evaluación para mi curso, para registrar posteriormente las calificaciones obtenidas.

**Criterios de aceptación**

1. El profesor puede crear una evaluación dentro de una sección que tiene asignada.
2. La evaluación queda asociada a la sección correspondiente.
3. Una evaluación creada aparece en la estructura de calificaciones del curso.
4. Un profesor no puede crear evaluaciones en una sección que no tiene asignada.

**En la aplicación**

- Pantalla `/mis-secciones/<id>/evaluaciones` (enlace «Evaluaciones» en «Mis secciones»). API: `POST /api/grades/my-sections/<id>/evaluations/`, con el nombre y una fecha opcional.
- El nombre es obligatorio y no se repite dentro de la sección, sin distinguir mayúsculas. La evaluación nace sin ponderación: se define en E6-05.
- Una sección de otro profesor, o sin profesor, responde 404. Una sección desactivada responde 409.

### E6-02 · Consultar evaluaciones · Nuevo

Como Profesor, quiero consultar las evaluaciones definidas, para revisar la estructura de calificaciones del curso.

**Criterios de aceptación**

1. El profesor puede consultar las evaluaciones definidas en su sección.
2. La consulta muestra la información vigente de cada evaluación.
3. No se muestran evaluaciones de secciones fuera del alcance del profesor.
4. Una evaluación creada aparece al volver a consultar la estructura de calificaciones.

**En la aplicación**

- Misma pantalla. API: `GET /api/grades/my-sections/<id>/evaluations/`.
- Responde los datos de la sección, sus evaluaciones en el orden en que se crearon y el resumen de las ponderaciones (lo que suman y si son válidas).
- Una sección desactivada se sigue consultando. Una sección de otro profesor responde 404.

### E6-03 · Editar evaluación · Nuevo

Como Profesor, quiero editar una evaluación, para corregir su información mientras corresponda.

**Criterios de aceptación**

1. El profesor puede editar la información de una evaluación de su sección.
2. Los cambios se reflejan al volver a consultar la evaluación.
3. La edición no permite modificar evaluaciones de otra sección.
4. Si una modificación afecta el cálculo de calificaciones, los valores derivados se actualizan según la configuración vigente.

**En la aplicación**

- El formulario de `/mis-secciones/<id>/evaluaciones` pasa a modo edición. API: `PATCH /api/grades/my-sections/<id>/evaluations/<id>/`, con el nombre, la fecha o ambos.
- La ponderación no se edita aquí sino para toda la sección a la vez (E6-05). Como el promedio se calcula al consultar, los valores derivados se actualizan solos.
- Una evaluación de otra sección responde 404. Una sección desactivada responde 409.

### E6-04 · Eliminar evaluación · Nuevo

Como Profesor, quiero eliminar una evaluación creada por error, para mantener correcta la estructura del curso.

**Criterios de aceptación**

1. El profesor puede eliminar una evaluación creada en su sección cuando corresponda.
2. La evaluación eliminada deja de aparecer en la estructura vigente del curso.
3. La operación afecta únicamente a la evaluación seleccionada.
4. Un profesor no puede eliminar evaluaciones de una sección que no tiene asignada.

**En la aplicación**

- Acción «Eliminar» de la misma pantalla, con confirmación. API: `DELETE /api/grades/my-sections/<id>/evaluations/<id>/`.
- El criterio «cuando corresponda» se aplica así: una evaluación con notas no se elimina y responde 409, porque borrarla se llevaría las notas de los alumnos. Una sin notas se elimina y afecta solo a esa evaluación.
- Si tenía ponderación, las demás dejan de sumar 100 % y el promedio no se calcula hasta que el profesor las defina de nuevo.

### E6-05 · Definir ponderaciones · Nuevo

Como Profesor, quiero definir las ponderaciones de las evaluaciones, para permitir el cálculo automático del promedio.

**Criterios de aceptación**

1. El profesor puede asignar una ponderación a las evaluaciones de su sección.
2. La suma de las ponderaciones utilizadas para el promedio debe ser 100%.
3. El promedio del alumno se calcula automáticamente usando las ponderaciones vigentes.
4. Al cambiar una ponderación, los promedios calculados se actualizan.

**En la aplicación**

- Editor de ponderaciones de la misma pantalla, con el total en vivo. API: `PUT /api/grades/my-sections/<id>/weights/`, con todas las evaluaciones de la sección.
- Cada evaluación trae su porcentaje (entre 0,01 y 100, hasta dos decimales) o `null` si no entra al promedio. Los porcentajes deben sumar exactamente 100 %: si no, no se guarda ninguna y se conserva la anterior (400).
- El promedio de E6-07 y E6-12 usa las ponderaciones vigentes, así que cambiar una actualiza los promedios al consultar.

### E6-06 · Ingresar notas como profesor · Nuevo

Como Profesor, quiero ingresar las notas de una evaluación, para registrar el rendimiento de mis alumnos.

**Criterios de aceptación**

1. El profesor puede ingresar la nota de cada alumno inscrito para una evaluación de su sección.
2. No se permite guardar una nota fuera de la escala de evaluación definida por la universidad.
3. Las notas ingresadas por el profesor quedan registradas como notas oficiales del curso.
4. Al guardar las notas, se actualizan los promedios correspondientes.

**En la aplicación**

- Pantalla `/mis-secciones/<id>/evaluaciones/<id>/notas`. API: `GET` y `PUT /api/grades/my-sections/<id>/evaluations/<id>/grades/`.
- Solo se ingresan notas de alumnos con inscripción vigente en la sección. La escala es de 1,0 a 7,0 con un decimal; una nota fuera de ella rechaza todo el envío (400) y no se guarda nada.
- Las notas del profesor quedan oficiales y reemplazan a las que un ayudante o corrector dejó pendientes o rechazadas. Los promedios se calculan al consultar, por lo que se actualizan al guardar.
- La tarjeta habla de la escala «definida por la universidad»; ninguna historia permite configurarla, así que la escala es la misma para todas ([07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#evaluaciones-y-notas)).

### E6-07 · Consultar libro de notas · Nuevo

Como Profesor, quiero consultar una vista consolidada de las notas del curso, para revisar la situación académica de todos los alumnos.

**Criterios de aceptación**

1. El profesor puede consultar una vista consolidada de las notas de su sección.
2. La vista muestra alumnos, evaluaciones, notas oficiales y promedios calculados.
3. Las notas pendientes de validación se distinguen y no se consideran oficiales hasta ser aprobadas.
4. El profesor no puede consultar por esta vista el libro de notas de una sección que no tiene asignada.

**En la aplicación**

- Pantalla `/mis-secciones/<id>/libro-de-notas` (enlace «Libro de notas»). API: `GET /api/grades/my-sections/<id>/gradebook/`.
- Una fila por alumno con inscripción vigente y una columna por evaluación, con su ponderación. Las notas pendientes y las rechazadas vienen con su estado y se distinguen en la pantalla; no cuentan en el promedio hasta que se aprueban.
- El promedio es ponderado y se calcula sobre lo ya evaluado; no se calcula si las ponderaciones no suman 100 %. Una sección de otro profesor responde 404.

### E6-08 · Ingresar notas como ayudante o corrector · Nuevo

Como Ayudante o Corrector, quiero ingresar las notas que corregí, para enviarlas al profesor para validación.

**Criterios de aceptación**

1. Un ayudante o corrector puede ingresar notas únicamente en una sección a la que fue asignado.
2. Las notas ingresadas por un rol de apoyo quedan en estado pendiente de validación.
3. Las notas pendientes no son visibles para los alumnos ni se consideran en el promedio.
4. La operación solo está disponible en universidades donde el rol de apoyo correspondiente está habilitado.

**En la aplicación**

- Pantalla `/secciones-de-apoyo/<id>/notas` (enlace «Notas» de cada sección en «Secciones de apoyo»). «Notas» del panel lleva a las notas de la sección en que se está, y fuera de una sección, a esa lista. API: `GET /api/grades/my-support-sections/<id>/grades/` y `PUT .../evaluations/<id>/grades/`.
- Solo en las secciones donde el usuario fue asignado, con un rol de apoyo que todavía tiene. Las notas quedan pendientes: el alumno no las ve ni entran al promedio.
- Si la universidad no usa roles de apoyo (E1-09) o la sección está desactivada, el `PUT` responde 409. Tampoco cambia una nota que ya es oficial ni una que ingresó otra persona (409, y no se guarda nada). Una nota rechazada propia se puede volver a ingresar y queda pendiente de nuevo.
- La hoja le muestra las notas que él ingresó con su estado, y las que ingresaron otros, con su estado, bloqueadas y sin valor.

### E6-09 · Consultar notas pendientes · Nuevo

Como Profesor, quiero consultar las notas pendientes de validación, para revisar el trabajo ingresado por ayudantes y correctores.

**Criterios de aceptación**

1. El profesor puede consultar las notas pendientes de validación de su sección.
2. Cada registro pendiente identifica la evaluación, el alumno y quién ingresó la nota.
3. No se muestran notas pendientes pertenecientes a secciones fuera del alcance del profesor.
4. Una nota deja de aparecer como pendiente después de ser aprobada o rechazada.

**En la aplicación**

- Pantalla `/mis-secciones/<id>/notas-pendientes`. API: `GET /api/grades/my-sections/<id>/pending-grades/`.
- Cada registro trae la evaluación, el alumno, la nota, quién la ingresó y cuándo. No cuentan los alumnos que ya no están inscritos.
- Una sección de otro profesor responde 404. Una nota deja de aparecer cuando se aprueba o se rechaza.

### E6-10 · Aprobar notas pendientes · Nuevo

Como Profesor, quiero aprobar notas pendientes, para incorporarlas al registro oficial del curso.

**Criterios de aceptación**

1. El profesor puede aprobar una nota pendiente ingresada por un ayudante o corrector de su sección.
2. Al aprobarla, la nota pasa a ser oficial y queda visible para el alumno.
3. La nota aprobada se incorpora al cálculo del promedio correspondiente.
4. El estado de la nota deja de ser pendiente.

**En la aplicación**

- Acción «Aprobar» de la misma pantalla. API: `POST /api/grades/my-sections/<id>/pending-grades/<nota>/approve/`.
- La nota pasa a oficial, queda visible para el alumno y entra al promedio. Se deja registrado quién la revisó, y se conserva quién la ingresó.
- Solo se aprueban notas pendientes: una ya revisada responde 409. Una nota de otra sección responde 404.

### E6-11 · Rechazar notas pendientes · Nuevo

Como Profesor, quiero rechazar notas pendientes incorrectas, para evitar que sean publicadas.

**Criterios de aceptación**

1. El profesor puede rechazar una nota pendiente de su sección.
2. Una nota rechazada no se publica al alumno ni se incorpora al promedio.
3. El registro deja de aparecer entre las notas pendientes.
4. El usuario que ingresó la nota puede identificar que fue rechazada.

**En la aplicación**

- Acción «Rechazar» de la misma pantalla, con confirmación. API: `POST /api/grades/my-sections/<id>/pending-grades/<nota>/reject/`.
- La nota rechazada no se publica ni entra al promedio, y deja de aparecer entre las pendientes. Quien la ingresó la ve marcada como «Rechazada por el profesor» en `/secciones-de-apoyo/<id>/notas` y puede ingresarla de nuevo.
- Solo se rechazan notas pendientes: una ya revisada responde 409.

### E6-12 · Consultar mis notas · Nuevo

Como Alumno, quiero consultar mis notas validadas y mi promedio, para conocer mi rendimiento en el curso.

**Criterios de aceptación**

1. El alumno puede consultar sus notas oficiales por evaluación en cada sección en la que está inscrito.
2. La consulta muestra su promedio calculado usando las ponderaciones vigentes.
3. No se muestran notas pendientes de validación.
4. El alumno no puede consultar las notas de otros alumnos.

**En la aplicación**

- Pantalla `/mis-notas` (ítem «Notas» del panel del alumno). API: `GET /api/grades/my-grades/`.
- Una tarjeta por sección con inscripción vigente: las evaluaciones con su ponderación, la nota oficial o «Sin nota aún», y el promedio calculado con las ponderaciones vigentes.
- Nunca trae notas pendientes ni rechazadas, ni siquiera que existan, y solo las del propio alumno: no hay forma de pedir las de otro. Otro rol recibe 403.

---

## Épica 7: Auditoría y cierre de actas

El acta de una sección se cierra sola al pasar la fecha de cierre de notas del período. Después del cierre, una nota solo cambia con una excepción: el profesor la pide y el Admin de Facultad la aprueba o la rechaza. Por ahora están el historial de cambios y la auditoría (E7-01 a E7-03), el estado y el cierre del acta (E7-04 y E7-05), que es por universidad y período (E7-11), la solicitud de excepción y la consulta de su estado (E7-06 y E7-07), y la lista de solicitudes pendientes del Admin de Facultad, que las aprueba o las rechaza (E7-08 a E7-10).

- Una solicitud de excepción es para una nota oficial. Guarda la nota que había al pedirla, la nota propuesta, la justificación, quién la pidió y cuándo. Su estado es **Pendiente**, **Aprobada**, **Rechazada** o **Aplicada**: una rechazada lleva su motivo, y una aplicada es la que se aplicó sola porque el acta se reabrió mientras estaba pendiente.
- Una nota tiene a lo más una solicitud pendiente; las resueltas se conservan.
- La pide el profesor de la sección y la resuelve el Admin de Facultad. Las decisiones están en [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#excepciones-de-notas).

### E7-01 · Modificar nota con justificación · Nuevo

Como Profesor, quiero modificar una nota indicando el motivo, para corregirla manteniendo trazabilidad.

**Criterios de aceptación**

1. El profesor puede modificar una nota oficial mientras el acta de la sección está abierta.
2. No se permite guardar una modificación sin escribir una justificación.
3. Cada modificación registra el valor anterior, el valor nuevo, quién realizó el cambio, la fecha y la justificación.
4. El registro de auditoría de la modificación no puede ser editado ni eliminado por los usuarios.

**En la aplicación**

- En `/mis-secciones/<id>/evaluaciones/<id>/notas`, cada alumno con nota oficial tiene un campo «Motivo del cambio» en su fila. API: `PUT /api/grades/my-sections/<id>/evaluations/<id>/grades/`, con `reason` en cada nota (`{enrollment, value, reason}`).
- El motivo es **uno por nota**: si se corrigen varias a la vez por razones distintas, cada una queda con la suya. Es obligatorio en cada nota oficial que cambia de valor, con hasta 500 caracteres; en las demás no se pide ni se guarda. Si falta, responde 400 con el error en la posición de esa nota dentro de `grades`, como los demás errores de la hoja, y no guarda ninguna.
- Cuenta como modificación solo cambiar el valor de una nota oficial. Ingresar una nota por primera vez, reemplazar una pendiente o rechazada de un ayudante o corrector, o guardar el mismo valor no deja registro.
- El registro es `GradeChange`: nota anterior, nota nueva, quién, cuándo y motivo. No hay endpoint para editarlo ni borrarlo, el modelo rechaza ambas cosas, `/admin/` lo muestra de solo lectura y una nota con registro no se puede borrar.
- Todo cambio de una nota oficial deja registro, venga de donde venga: el guardado está en `save_official_grades` (`grades/services.py`), que usan el ingreso de notas y las excepciones. Una solicitud que se aplica al reabrirse el acta (E7-06) queda con su justificación como motivo y a nombre de quien la pidió, y una aprobada (E7-09) también.
- Con el acta cerrada (E7-05) responde 409: solo el flujo de excepción podrá cambiarla.

### E7-02 · Consultar historial de cambios · Nuevo

Como Admin de Facultad, quiero consultar el historial de modificaciones de una nota, para auditar sus cambios.

**Criterios de aceptación**

1. El Admin de Facultad puede consultar el historial de modificaciones de las notas de las secciones de su facultad.
2. Cada cambio muestra el valor anterior, el valor nuevo, quién lo realizó, cuándo y la justificación.
3. Los cambios se muestran en orden cronológico.
4. El Admin de Facultad no puede consultar mediante esta función el historial de otra facultad.

**En la aplicación**

- `/auditoria` lista las secciones de su facultad con cuántas notas se modificaron (`GET /api/grades/records/`, campo `changes_count`). «Revisar» lleva a `/auditoria/<id>`, la revisión de la sección (E7-03), donde está el historial.
- `/auditoria/<id>` muestra los cambios de la sección del más antiguo al más nuevo, con la evaluación y el alumno de cada uno, y un buscador por alumno o evaluación. API: `GET /api/grades/records/<id>/changes/`.
- Un alumno que se desinscribió después del cambio sigue en el historial y en `changes_count`, marcado como «Retirado» (`enrolled: false` en cada cambio).
- Una sección de otra facultad o de otra universidad responde 404, igual que una que no existe. Cualquier otro rol recibe 403.

### E7-03 · Auditar curso antes del cierre · Nuevo

Como Admin de Facultad, quiero revisar la información académica de un curso antes de cerrar su acta, para detectar problemas pendientes.

**Criterios de aceptación**

1. El Admin de Facultad puede revisar la información académica de una sección antes de cerrar su acta.
2. La revisión permite identificar el estado de las notas, asistencia e historial de cambios disponibles para la sección.
3. La auditoría se limita a secciones de la propia facultad.
4. Desde la revisión se puede identificar si el acta todavía permanece abierta.

**En la aplicación**

- `/auditoria` lista las secciones de la facultad; «Revisar» lleva a `/auditoria/<id>`, la revisión de la sección. API: `GET /api/grades/records/<id>/audit/`, y `GET /api/grades/records/<id>/changes/` para los cambios de notas (E7-02).
- Arriba dice si el acta está abierta («se cierra al terminar el …») o cerrada («se cerró al terminar el …»), porque el acta se cierra al terminar el día de cierre de notas (E7-05).
- **Revisión automática:** marca los problemas pendientes antes del cierre: la sección no tiene evaluaciones, las ponderaciones no suman 100 %, hay notas pendientes de validación, algún alumno no tiene nota oficial en alguna evaluación, no hay clases de asistencia registradas (si tiene alumnos), o algún alumno está bajo la asistencia mínima de la universidad.
- **Notas:** cuántas evaluaciones hay, cuánto suman las ponderaciones, cuántas notas oficiales, pendientes y rechazadas, y qué alumnos no tienen nota oficial en qué evaluaciones. «Ver reporte de notas» lleva al reporte de la sección (E10-04).
- **Asistencia:** cuántas clases hay registradas y el porcentaje de la sección: las marcas de todos los inscritos sumadas, con la regla de E5-04, como los reportes de E10 (punto 12 del acuerdo de indicadores). Además, los alumnos con marcas cuyo porcentaje (E5-04) es menor que la asistencia mínima de la universidad (`min_attendance`, 70 % por defecto), con su porcentaje.
- **Historial:** los cambios de notas (E7-02) y las correcciones de asistencia (E5-03, `AttendanceEvent`), en orden cronológico, con los alumnos retirados marcados.
- Cuentan los alumnos inscritos hoy, como en el libro de notas y la asistencia consolidada.
- Una sección de otra facultad o de otra universidad responde 404, igual que una que no existe. Cualquier otro rol recibe 403.

### E7-04 · Consultar estado del acta · Nuevo

Como Admin de Facultad, quiero consultar si un acta está abierta o cerrada, para saber qué operaciones están permitidas.

**Criterios de aceptación**

1. El Admin de Facultad puede consultar si el acta de una sección está abierta o cerrada.
2. El estado mostrado corresponde al último cierre realizado sobre la sección.
3. Una sección con acta cerrada se identifica claramente como bloqueada para modificaciones normales de notas.
4. La consulta solo incluye secciones dentro del alcance de la facultad.

**En la aplicación**

- Pantalla `/actas`, con buscador y filtro por estado. API: `GET /api/grades/records/`. Solo para el Admin de Facultad; a cualquier otro rol le responde 403.
- Una sección cerrada dice «Cerrada» y «Notas bloqueadas». El estado se calcula por fecha al consultar, así que siempre corresponde al último cierre.
- Solo trae las secciones de su facultad; no hay forma de pedir las de otra.

### E7-05 · Cerrar acta · Nuevo

Como Admin de Universidad, quiero que el acta de cada sección se cierre automáticamente al vencer la fecha límite del período de mi universidad, para impedir modificaciones ordinarias posteriores sin intervención manual.

**Criterios de aceptación**

1. Al vencer la fecha límite de cierre de notas del período configurada por el Admin de Universidad, el sistema cierra automáticamente el acta de la sección, sin intervención manual del Admin de Facultad.
2. Al cerrar el acta, la sección queda marcada como cerrada.
3. Con el acta cerrada, no se pueden modificar notas mediante el flujo normal.
4. Las modificaciones posteriores solo pueden realizarse mediante el flujo de excepción.

**En la aplicación**

- El acta se cierra al terminar el día de la fecha de cierre de notas, en la hora de Chile: se usa la fecha, sin hora. El estado se calcula al consultar (`AcademicPeriod.grades_closed`), sin tareas programadas ni un campo guardado.
- Con el acta cerrada no se puede cambiar nada, y lo que quedó, queda: no se ingresan notas (profesor, ayudante ni corrector), no se aprueban ni rechazan las pendientes, y no se crean, editan ni eliminan evaluaciones ni se cambian ponderaciones. La API responde 409. Una nota pendiente al cierre sigue pendiente y no cuenta en el promedio.
- Las pantallas de notas siguen disponibles para consultar, con el aviso «El acta de la sección está cerrada.».
- Si el Admin de Universidad atrasa la fecha de cierre (E2-03), el acta se reabre.
- La asistencia y el material no se bloquean: la tarjeta solo se refiere a las notas.
- El flujo de excepción es de E7-06 a E7-10: el profesor pide la excepción y consulta su estado (E7-06 y E7-07), y el Admin de Facultad ve las pendientes y las aprueba o las rechaza (E7-08 a E7-10).

### E7-06 · Solicitar excepción · Nuevo

Como Profesor, quiero solicitar una excepción para modificar una nota de un acta cerrada, para corregir un error fuera de plazo.

**Criterios de aceptación**

1. Con el acta cerrada, el profesor puede solicitar una excepción para modificar una nota específica de su sección.
2. La solicitud identifica la nota propuesta y exige una justificación.
3. La nota oficial no cambia mientras la solicitud esté pendiente.
4. La solicitud queda disponible para revisión del Admin de Facultad.

**En la aplicación**

- Pantalla `/mis-secciones/<id>/excepciones`, desde "Excepciones" en cada sección de `/mis-secciones`: las notas oficiales de los alumnos inscritos, con su evaluación y su alumno. API: `GET /api/exceptions/my-sections/<id>/grades/`.
- "Pedir excepción" en una nota abre un formulario con la nota propuesta y la justificación. API: `POST /api/exceptions/my-sections/<id>/requests/`, con la nota, la nota propuesta y la justificación.
- Solo se pide con el acta cerrada (criterio 1, E7-05). Con el acta abierta, la API responde 409 y la pantalla avisa que las notas todavía se cambian en «Evaluaciones», sin ofrecer pedir.
- La nota propuesta va de 1,0 a 7,0 con un decimal y debe ser distinta de la oficial, y la justificación es obligatoria (400 en `proposed_value` o `justification`). La pantalla revisa lo mismo antes de enviar (criterio 2).
- La solicitud queda Pendiente, con la nota que había al pedirla, y la nota oficial no cambia (criterio 3): como el acta está cerrada, tampoco se cambia por el ingreso de notas. La fila muestra la solicitud pendiente y la nota que propone, y ya no ofrece pedir otra. Una nota que no es oficial, o que ya tiene una solicitud pendiente, responde 409; la pantalla muestra el aviso y recarga la lista.
- Si el acta se reabre con la solicitud pendiente, porque el Admin de Universidad atrasó la fecha de cierre (E2-03), la solicitud se aplica sola: la nota toma el valor propuesto, oficial y a nombre de quien la pidió, y la solicitud queda Aplicada, sin nadie que la haya resuelto. Con el acta abierta el profesor ya cambia la nota sin pedir permiso; así el ingreso de notas no deja atrás la solicitud, ni aprobarla después (E7-09) pisa una nota nueva. Atrasar la fecha sin que el acta se reabra no cambia nada.
- Solo se pide para la nota de un alumno inscrito en la sección; otra nota responde 400 en `grade`. Una sección desactivada se consulta, pero no recibe solicitudes (409): la pantalla lo avisa y no ofrece pedir.
- Un profesor sin la sección asignada, o de otra universidad, recibe 404, igual que el SuperAdmin, que no tiene secciones propias. El alumno, el ayudante y el corrector reciben 403.
- Criterio 4: la solicitud queda guardada como Pendiente para el Admin de Facultad, que la ve en `/excepciones` (E7-08).

### E7-07 · Consultar estado de excepción · Nuevo

Como Profesor, quiero consultar el estado de mis solicitudes de excepción, para saber si fueron resueltas.

**Criterios de aceptación**

1. El profesor puede consultar el estado de las solicitudes de excepción que ha enviado.
2. Cada solicitud se muestra como pendiente, aprobada o rechazada.
3. Si la solicitud fue rechazada, se muestra el motivo registrado al resolverla.
4. El profesor solo consulta solicitudes correspondientes a sus secciones.

**En la aplicación**

- La pantalla de E7-06, `/mis-secciones/<id>/excepciones`, muestra debajo de las notas la tarjeta "Solicitudes de excepción": las solicitudes de la sección, de la más reciente a la más antigua, y cuántas siguen pendientes (criterio 1). API: `GET /api/exceptions/my-sections/<id>/requests/`.
- Cada solicitud muestra la evaluación, el alumno, el cambio de nota pedido, la justificación, cuándo y quién la pidió, y su estado: Pendiente, Aprobada, Rechazada o Aplicada (criterio 2). Una resuelta dice cuándo y quién la resolvió; una aplicada, cuándo se aplicó sola al reabrirse el acta (E7-06).
- Una solicitud rechazada muestra el motivo que registró el Admin de Facultad (criterio 3).
- El estado se lee de la API cada vez que se abre la pantalla. Una solicitud recién enviada aparece primera, como Pendiente.
- Solo se consultan las solicitudes de una sección del profesor (criterio 4). Otra sección, una de otra universidad o el SuperAdmin reciben 404. El alumno, el ayudante, el corrector y el Admin de Facultad reciben 403; el Admin de Facultad tiene su propia lista (E7-08).
- Las solicitudes son de la sección: si se traspasa (E2-22), el profesor nuevo ve las que pidió el anterior, con su nombre, y el anterior deja de verlas. Una sección desactivada se sigue consultando, y no cuentan los alumnos que ya no están inscritos.
- El Admin de Facultad las aprueba o las rechaza en `/excepciones` (E7-09 y E7-10). Mientras no lo haga quedan Pendiente, salvo que el acta se reabra y se apliquen solas.

### E7-08 · Consultar excepciones pendientes · Nuevo

Como Admin de Facultad, quiero ver las solicitudes de excepción pendientes, para revisarlas.

**Criterios de aceptación**

1. El Admin de Facultad puede consultar las solicitudes de excepción pendientes de las secciones de su facultad.
2. Cada solicitud identifica la sección, alumno, nota propuesta, profesor solicitante y justificación.
3. No se muestran solicitudes pertenecientes a otras facultades.
4. Las solicitudes resueltas dejan de aparecer como pendientes.

**En la aplicación**

- Pantalla `/excepciones`, desde "Excepciones" en el panel del Admin de Facultad, junto a "Actas" (criterio 1). API: `GET /api/exceptions/my-faculty/requests/`. Vienen de la más antigua a la más nueva, que es el orden para revisarlas, y la pantalla tiene un buscador por curso, alumno, evaluación o profesor.
- Cada solicitud muestra la sección con su curso y su período, el alumno, la evaluación, la nota oficial y la propuesta, el profesor que la pidió y cuándo, y la justificación (criterio 2).
- Solo trae las de las secciones de su facultad: no hay forma de pedir las de otra, ni las de una facultad de otra universidad (criterio 3).
- Solo trae las pendientes: una aprobada, rechazada o aplicada al reabrirse el acta deja de aparecer (criterio 4).
- La solicitud de un alumno que ya no está inscrito sigue en la lista, marcada ("Ya no está inscrito"), para que se pueda resolver: oculta, quedaría Pendiente sin que nadie la viera. La pantalla del profesor, en cambio, solo muestra a los alumnos inscritos.
- La solicitud de una sección desactivada también sigue en la lista, marcada ("Sección desactivada: no se puede resolver mientras lo esté"). No se aprueba ni se rechaza mientras la sección esté desactivada, igual que una sección desactivada no recibe notas: aprobarla y rechazarla responden 409 (E7-09 y E7-10). Al reactivarla se puede resolver.
- Solo entra el Admin de Facultad: los demás roles reciben 403, y el SuperAdmin también, porque no tiene una facultad propia. Con la facultad desactivada responde 403 ("Tu facultad está desactivada.").
- Desde esta pantalla se aprueban (E7-09) y se rechazan (E7-10).

### E7-09 · Aprobar excepción · Nuevo

Como Admin de Facultad, quiero aprobar una excepción justificada, para autorizar una modificación posterior al cierre.

**Criterios de aceptación**

1. El Admin de Facultad puede aprobar una solicitud de excepción pendiente.
2. Al aprobarla, la nota oficial se actualiza con el valor autorizado.
3. La modificación queda registrada en el historial de cambios con su justificación y trazabilidad.
4. La solicitud cambia su estado a aprobada.

**En la aplicación**

- En `/excepciones` (E7-08), cada solicitud pendiente tiene la acción "Aprobar", que pide confirmar el cambio de nota antes de aplicarlo (criterio 1). API: `POST /api/exceptions/my-faculty/requests/<id>/approve/`, sin body.
- Al aprobar, la nota oficial toma el valor propuesto, de inmediato y con el acta cerrada (criterio 2). Queda a nombre del profesor que pidió la excepción, como si la hubiera ingresado; quien la autorizó queda en la solicitud. El promedio y la nota final se calculan al consultar, así que ya cuentan la nota nueva.
- El cambio queda en el historial de cambios de la nota (E7-01 y E7-02), con la justificación de la solicitud como motivo y a nombre de quien la pidió, igual que cuando se aplica sola al reabrirse el acta; el Admin de Facultad lo ve en el historial de la sección (criterio 3). La solicitud aprobada guarda además la nota anterior y la nueva, quién la pidió, quién la aprobó y cuándo, y el profesor la ve en "Solicitudes de excepción" de su sección (E7-07).
- La solicitud pasa a Aprobada y sale de la lista de pendientes (criterio 4). Para volver a cambiar esa nota, el profesor pide otra excepción, que parte de la nota nueva.
- La nota y la solicitud cambian juntas: si algo falla, no cambia ninguna.
- Solo se aprueba una pendiente: una ya aprobada, rechazada o aplicada al reabrirse el acta responde 409 ("Esta solicitud ya fue resuelta."), y la pantalla muestra el aviso y recarga la lista. El estado se revisa con la solicitud bloqueada, así dos resoluciones a la vez, o una aprobación y la reapertura del acta, se atienden una después de la otra y la nota no cambia dos veces.
- En una sección desactivada no se aprueba: la API responde 409 y la pantalla no ofrece la acción. La solicitud sigue en la lista, marcada, y se resuelve si la sección se reactiva.
- La solicitud de un alumno que ya no está inscrito se aprueba igual: sigue en la lista, marcada, para que se pueda resolver (E7-08).
- Solo aprueba el Admin de Facultad, y solo las de su facultad: una de otra facultad responde 404. Los demás roles y el SuperAdmin reciben 403, y con la facultad desactivada también.

### E7-10 · Rechazar excepción · Nuevo

Como Admin de Facultad, quiero rechazar una excepción indicando el motivo, para mantener bloqueada una modificación no autorizada.

**Criterios de aceptación**

1. El Admin de Facultad puede rechazar una solicitud de excepción pendiente.
2. Al rechazarla, la nota oficial no cambia.
3. El rechazo registra un motivo visible para el profesor solicitante.
4. La solicitud cambia su estado a rechazada.

**En la aplicación**

- En `/excepciones` (E7-08), cada solicitud pendiente tiene la acción "Rechazar", que abre un formulario con el motivo (criterio 1). API: `POST /api/exceptions/my-faculty/requests/<id>/reject/`, con `{"reason": "..."}`.
- Rechazar no toca la nota: sigue oficial y con el valor que tenía (criterio 2).
- El motivo es obligatorio: sin él, la pantalla lo avisa antes de enviar y la API responde 400 en `reason`. Queda guardado en la solicitud, y el profesor lo ve en la tarjeta "Solicitudes de excepción" de su sección (E7-07), con quién la resolvió y cuándo (criterio 3).
- La solicitud pasa a Rechazada y sale de la lista de pendientes (criterio 4). Como la nota ya no tiene una solicitud pendiente, el profesor puede pedir otra.
- Solo se rechaza una pendiente: una ya aprobada, rechazada o aplicada al reabrirse el acta responde 409 ("Esta solicitud ya fue resuelta."), y la pantalla muestra el aviso y recarga la lista. El estado se revisa con la solicitud bloqueada, así dos resoluciones a la vez, o un rechazo y la reapertura del acta, se atienden una después de la otra.
- En una sección desactivada no se rechaza: la API responde 409 y la pantalla no ofrece la acción, igual que el profesor no pide excepciones en ella. La solicitud sigue en la lista, marcada, y se resuelve si la sección se reactiva.
- La solicitud de un alumno que ya no está inscrito se rechaza igual: sigue en la lista, marcada, para que se pueda resolver (E7-08).
- Solo rechaza el Admin de Facultad, y solo las de su facultad: una de otra facultad responde 404. Los demás roles y el SuperAdmin reciben 403, y con la facultad desactivada también.

### E7-11 · [CC] Aplicar cierre automático de notas por universidad · Nuevo

Como Admin de Universidad, quiero que las actas de las secciones de mi universidad se cierren automáticamente según la fecha límite del período académico que configuré, para aplicar un cierre uniforme sin afectar a otras universidades.

Es un cambio solicitado por el cliente: el cierre es automático y común para las secciones de cada universidad, con fechas independientes entre universidades.

**Criterios de aceptación**

1. El Admin de Universidad define la fecha límite de cierre de notas de cada período académico de su universidad mediante la configuración existente del período.
2. Al vencer esa fecha límite, el sistema cierra automáticamente las actas abiertas de todas las secciones de la universidad asociadas a ese período, sin requerir que el Admin de Facultad las cierre manualmente.
3. El cierre de una universidad y período no afecta las actas de otras universidades ni de otros períodos; cada universidad utiliza sus propias fechas configuradas.
4. El estado de las actas cerradas queda reflejado en las consultas correspondientes y se bloquean las modificaciones ordinarias de notas.
5. Después del cierre automático, las correcciones posteriores solo pueden realizarse mediante el flujo de excepciones existente.

**En la aplicación**

- Reutiliza la regla de E7-05: el acta de una sección se cierra al terminar el día de la fecha de cierre de notas de **su** período (`AcademicPeriod.grades_closed`). La fecha es la de la configuración del período (E2-01 y E2-03), así que cada universidad y cada período cierran con la suya.
- En `/periodos`, la columna «Actas» muestra al Admin de Universidad si las actas de cada período están «Abiertas» o «Cerradas». API: `grades_closed` en `GET /api/academics/periods/` y en cada período.
- El estado se ve también en las actas del Admin de Facultad (E7-04), en las pantallas de notas y en la auditoría del curso (E7-03), y los cambios ordinarios responden 409 (E7-05). Después, solo el flujo de excepciones (E7-06 a E7-10) cambia una nota.
- `grades/test_automatic_close.py` prueba dos períodos de una universidad y otra universidad, cada uno con su fecha: al vencer una, solo se cierran las actas de ese período.

---

## Épica 8: Anuncios del curso

En la pantalla de cada sección, el profesor asignado publica, consulta, edita y retira anuncios (E8-01 a E8-04). Los alumnos con inscripción activa consultan los anuncios vigentes por sección o en una lista que reúne sus secciones con el acta abierta (E8-05). Las decisiones están en [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#anuncios-del-curso).

- Un anuncio es de una sección y tiene título, mensaje, quién lo publicó y cuándo. La sección, el autor y la fecha los fija el servidor.
- Lo publica el profesor responsable de la sección, y lo leen él y los alumnos con inscripción activa.

### E8-01 · Publicar anuncio · Nuevo

Como Profesor, quiero publicar un anuncio para mi curso, para comunicar información a todos sus alumnos.

**Criterios de aceptación**

1. El profesor puede publicar un anuncio dirigido a toda una sección que tiene asignada.
2. El anuncio contiene al menos un título y un mensaje.
3. El anuncio queda visible para todos los alumnos inscritos en la sección y muestra su fecha de publicación.
4. La función no permite enviar mensajes uno a uno mediante este flujo.

**En la aplicación**

- Pantalla `/mis-cursos/<id>/anuncios`, desde "Anuncios" en el panel del curso, para el profesor y el alumno. API: `GET` y `POST /api/announcements/sections/<id>/`.
- El formulario "Publicar anuncio" aparece solo para el profesor responsable de la sección. El anuncio queda para la sección completa (criterio 1) y aparece primero en la lista, sin recargar la pantalla. Solo publica quien tiene la sección asignada y conserva el rol Profesor: otra sección, una de otra universidad o una que se traspasó a otro profesor responden 404. El alumno, el ayudante, el corrector y el SuperAdmin reciben 403.
- El título, de hasta 150 caracteres, y el mensaje, de hasta 5000, son obligatorios, y los espacios al principio y al final no cuentan (400 en `title` o `body`). La pantalla revisa lo mismo antes de enviar y, si la API rechaza el anuncio, conserva lo escrito (criterio 2).
- Los alumnos con inscripción activa abren la misma pantalla y ven cada anuncio con su título, su mensaje, su fecha de publicación y quién lo publicó, sin el formulario (criterio 3). Un alumno de otra sección, o que se desinscribió, recibe 404, y la pantalla dice que no puede acceder a la sección.
- No hay destinatario (criterio 4): el servidor toma la sección de la URL y fija el autor y la fecha. Ignora cualquier otro campo que llegue, como un destinatario, otro autor u otra sección.
- Una sección desactivada, o con su período, curso, carrera o facultad desactivados, no recibe anuncios (409): la pantalla dice por qué y no muestra el formulario, y los anuncios se siguen consultando. Desactivar la universidad cierra la sesión de sus cuentas, como en el resto de la aplicación.

### E8-02 · Consultar anuncios publicados · Nuevo

Como Profesor, quiero consultar los anuncios que he publicado, para revisar las comunicaciones del curso.

**Criterios de aceptación**

1. El profesor puede consultar los anuncios publicados en sus secciones.
2. La consulta identifica la sección y fecha de cada anuncio.
3. No se muestran anuncios de secciones fuera del alcance del profesor.
4. Los anuncios eliminados dejan de aparecer entre las publicaciones vigentes.

**En la aplicación**

- La pantalla de E8-01, `/mis-cursos/<id>/anuncios`, lista los anuncios de la sección, del más reciente al más antiguo (criterio 1). API: `GET /api/announcements/sections/<id>/`. Cada sección del profesor tiene la suya, desde "Anuncios" en su panel del curso. Sin anuncios, la pantalla dice «Todavía no hay anuncios en esta sección.».
- El encabezado dice el curso, la sección y el período, y cada anuncio, su fecha de publicación y quién lo publicó (criterio 2).
- Solo se consultan las secciones que el profesor tiene asignadas (criterio 3): otra sección o una de otra universidad responden 404, y el ayudante, el corrector y el SuperAdmin reciben 403. Los anuncios son de la sección: si se traspasa (E2-22), el profesor nuevo ve los que publicó el anterior, con su nombre, y el anterior deja de verlos. Una sección desactivada se sigue consultando.
- Criterio 4. `test_retirar_por_api_oculta_solo_el_anuncio_elegido_a_profesor_y_alumno` publica dos anuncios y retira uno con `DELETE /api/announcements/<id>/`. Después, `GET` lista solo el otro anuncio para el profesor y el alumno inscrito. [Pruebas de anuncios](../backend/announcements/tests.py).

### E8-03 · Editar anuncio · Nuevo

Como Profesor, quiero editar un anuncio publicado, para corregir información cuando sea necesario.

**Criterios de aceptación**

1. El profesor puede editar un anuncio publicado en una sección que tiene asignada.
2. Los cambios se reflejan en la versión visible para los alumnos.
3. La edición afecta únicamente al anuncio seleccionado.
4. Un profesor no puede editar anuncios de una sección que no tiene asignada.

**En la aplicación**

- Desde «Anuncios» en el panel del curso, el profesor asignado pulsa «Editar» en un anuncio propio vigente. El formulario precarga el título y el mensaje y permite guardar o cancelar. `PATCH /api/announcements/<id>/` admite uno o ambos campos, con los límites de publicación, y devuelve 200 (criterio 1). `test_editar_parcialmente_y_validar_sin_modificar_ante_error` comprueba la edición parcial y las validaciones.
- Al consultar la sección por `GET /api/announcements/sections/<id>/`, el alumno con inscripción activa ve el texto actualizado y la fecha original (criterio 2).
- La API actualiza el anuncio indicado y registra `updated_at`. Conserva autor, sección y fecha de publicación. La pantalla reemplaza solo la fila editada y conserva el orden. `test_editar_anuncio_conserva_autor_seccion_fecha_y_otros_anuncios` comprueba el resultado para el alumno y que el otro anuncio no cambia (criterios 2 y 3).
- Se requiere el rol Profesor, la asignación vigente y la autoría. Una sección ajena o de otra universidad responde 404. Tras un traspaso, el profesor nuevo puede leer los anuncios del anterior, pero el endpoint no le permite modificarlos. Lo verifican `test_gestionar_responde_404_fuera_del_alcance_o_inexistente` y `test_traspasar_seccion_transfiere_acceso_pero_conserva_autoria_y_fecha` (criterio 4).
- Los usuarios autenticados sin permiso de Profesor, el SuperAdmin y las cuentas de una universidad desactivada reciben 403. Si la sección, su período, curso, carrera o facultad están desactivados, la API responde 409 y la pantalla oculta la acción «Editar».
- Las [pruebas de la pantalla](../frontend/src/features/announcements/AnnouncementsPage.test.jsx) verifican el formulario precargado, cancelar, guardar y mostrar errores. Las [pruebas de la API](../backend/announcements/tests.py) ejecutan el endpoint real.

### E8-04 · Eliminar anuncio · Nuevo

Como Profesor, quiero eliminar un anuncio, para retirar una comunicación que ya no deba mostrarse.

**Criterios de aceptación**

1. El profesor puede eliminar un anuncio publicado en una sección que tiene asignada.
2. Después de eliminarlo, el anuncio deja de ser visible para los alumnos.
3. La eliminación afecta únicamente al anuncio seleccionado.
4. Un profesor no puede eliminar anuncios de una sección que no tiene asignada.

**En la aplicación**

- En «Anuncios», el profesor asignado pulsa «Eliminar» en un anuncio propio vigente. La pantalla identifica el anuncio en un diálogo y permite cancelar sin retirarlo. Al confirmar, `DELETE /api/announcements/<id>/` responde 204 y conserva la fila con `deleted_at` y `deleted_by` (criterio 1).
- La consulta `GET /api/announcements/sections/<id>/` excluye el anuncio retirado para el profesor y los alumnos inscritos (criterio 2). La lista del profesor se actualiza al confirmar la operación.
- La prueba `test_retirar_por_api_oculta_solo_el_anuncio_elegido_a_profesor_y_alumno` usa el `DELETE` real y verifica que se conserva el otro anuncio de la sección y el de otra sección, así como la fecha y el responsable del retiro (criterios 1 a 3). `test_no_permitir_editar_ni_retirar_de_nuevo_un_anuncio_retirado` verifica el 404 en intentos posteriores.
- Solo el autor con rol Profesor y asignación vigente puede retirar el anuncio. Una sección ajena o de otra universidad responde 404. Tras un traspaso, el profesor nuevo lee los anuncios anteriores, pero no puede retirarlos. Lo verifican `test_gestionar_responde_404_fuera_del_alcance_o_inexistente` y `test_traspasar_seccion_transfiere_acceso_pero_conserva_autoria_y_fecha` (criterio 4).
- Los usuarios autenticados sin permiso de Profesor, el SuperAdmin y las cuentas de una universidad desactivada reciben 403. Si la sección, su período, curso, carrera o facultad están desactivados, la API responde 409 y la pantalla oculta la acción «Eliminar».
- Las [pruebas de la pantalla](../frontend/src/features/announcements/AnnouncementsPage.test.jsx) verifican la confirmación, la cancelación, los errores y la actualización de la lista. Las [pruebas de la API](../backend/announcements/tests.py) verifican la exclusión para ambos roles.

### E8-05 · Ver anuncios · Nuevo

Como Alumno, quiero consultar los anuncios de mis cursos, para mantenerme informado.

**Criterios de aceptación**

1. El alumno puede consultar los anuncios de las secciones en las que está inscrito.
2. Los anuncios se muestran ordenados desde los más recientes.
3. El alumno no puede ver anuncios de secciones en las que no está inscrito.
4. Los anuncios eliminados dejan de aparecer en la consulta.

**En la aplicación**

- El Alumno abre «Anuncios» desde su panel de «Mis cursos». En `/mis-anuncios` ve en una sola lista los anuncios de sus secciones cuya acta sigue abierta, con el curso, la sección, el período, el título, el mensaje, el autor y la fecha de cada uno. La lista es de solo lectura (criterio 1).
- Una sección sale de la lista el día siguiente a su fecha de cierre de notas, el mismo día en que entra al historial (E9-01). Sus anuncios se siguen consultando en «Anuncios» de esa sección, desde «Mis cursos», y la lista lo indica. Así el criterio 1 se cumple con la lista para las secciones en curso y con la pantalla de cada sección para las anteriores.
- `GET /api/announcements/my-announcements/` ordena por fecha de publicación descendente y desempata por identificador descendente. El orden abarca las secciones de la lista (criterio 2).
- La API exige el rol Alumno y filtra por inscripción activa y universidad. Cuando no hay anuncios autorizados, la lista está vacía. Las solicitudes sin sesión, sin rol Alumno o de SuperAdmin reciben 403 (criterio 3).
- La consulta excluye el anuncio retirado por el `DELETE` de E8-04. Los demás anuncios vigentes siguen visibles (criterio 4). [Pruebas de API](../backend/announcements/tests.py) y [pruebas de pantalla](../frontend/src/features/announcements/MyAnnouncementsPage.test.jsx).

---

## Épica 9: Historial académico

El Alumno consulta lo que cursó en períodos anteriores. Una sección entra a su historial cuando el acta de su período está cerrada (E7-05), y en el historial ve, por cada sección, su nota final y si aprobó. Está la consulta de las secciones, la nota final y el filtro por período (E9-01 a E9-03), y el material anterior y su descarga (E9-04 y E9-05), que se abren desde el historial con la misma pantalla y la misma API de la Épica 4. Las decisiones están en [07-cambios-y-decisiones.md](07-cambios-y-decisiones.md#historial-académico-e9) y en [Material del curso](07-cambios-y-decisiones.md#material-del-curso).

### E9-01 · Consultar secciones cursadas · Nuevo

Como Alumno, quiero consultar las secciones que cursé anteriormente, para conservar mi historial entre períodos.

**Criterios de aceptación**

1. El alumno puede consultar las secciones cursadas en períodos anteriores.
2. Una sección pasa al historial académico cuando su acta está cerrada.
3. La consulta identifica el curso, la sección y el período correspondiente.
4. El alumno solo puede consultar su propio historial.

**En la aplicación**

- Pantalla `/mi-historial`, en «Historial académico» del panel del Alumno. API: `GET /api/academics/my-history/`. Solo para el Alumno; a otro rol le responde 403.
- Responde una lista de períodos, del más reciente al más antiguo, cada uno con sus secciones: `period` (`id`, `code`, `year`, `term`) y `sections` (`id`, `number` y el `course` con `id`, `code` y `name`).
- Una sección está en el historial cuando el acta de su período está cerrada (criterio 2): el mismo cálculo que `AcademicPeriod.grades_closed`, repetido en la consulta como `closed_grades_q`, y una prueba comprueba que las dos coinciden. Una sección reprobada también aparece: no se mira la nota.
- Solo cuenta la inscripción activa: una desinscrita (E2-17) no aparece. Una sección desactivada (E2-14) aparece solo si el alumno tiene notas oficiales en ella.
- No recibe un id: es siempre el historial del usuario de la sesión, así que no se puede pedir el de otro (criterio 4). Sin historial responde `[]` y la pantalla dice «No cuenta con cursos anteriores.».

### E9-02 · Consultar nota final histórica · Nuevo

Como Alumno, quiero consultar la nota final obtenida en una sección anterior, para revisar mi resultado académico.

**Criterios de aceptación**

1. El alumno puede consultar la nota final de una sección que forma parte de su historial.
2. La nota mostrada corresponde al resultado final registrado al cierre del acta.
3. No se muestran notas finales de otros alumnos.
4. La información permanece disponible en períodos posteriores.

**En la aplicación**

- La misma pantalla y API de E9-01: cada sección trae `final_average` (texto con dos decimales, como `"5.20"`, o `null`) y `passed` (`true`, `false` o `null`). La pantalla las muestra en «Nota final» y «Resultado» (Aprobado o Reprobado).
- La nota final es el promedio ponderado de las notas oficiales de la sección, con la misma regla del libro de notas (E6-07, `compute_average`): si falta una evaluación, se promedian las que tienen nota. Se calcula al consultar y no se guarda; ver [la decisión](07-cambios-y-decisiones.md#historial-académico-e9).
- Sin notas oficiales, o con ponderaciones que no suman 100 %, `final_average`, `passed` y `evaluated_weight` son `null`, y la pantalla dice «Sin nota final» y «—». No se inventa un 1,0.
- `evaluated_weight` es el porcentaje de la sección que entró al promedio (100 si tiene todas las notas). Si es menos, falta una evaluación y la pantalla avisa «Parcial · 75 % evaluado» junto a la nota.
- Solo usa las notas de la inscripción del propio alumno (criterio 3), y hace una consulta de notas para todas sus secciones, no una por sección.
- Las notas del historial no dependen del período vigente (criterio 4).

**Agregado en la implementación:** `passed` y la columna «Resultado», y el aviso de nota parcial. La tarjeta pide la nota, no si aprobó ni si está completa; se agregaron con la misma regla de los reportes (4,0 con el promedio redondeado a un decimal) y con el porcentaje evaluado del libro de notas.

### E9-03 · Filtrar historial por período · Nuevo

Como Alumno, quiero filtrar mis cursos anteriores por período, para encontrar más fácilmente la información que busco.

**Criterios de aceptación**

1. El alumno puede filtrar sus secciones cursadas por período académico.
2. El filtro solo muestra elementos pertenecientes al período seleccionado.
3. Al quitar el filtro, se vuelve a mostrar el historial disponible completo.
4. El filtro no expone información académica de otros alumnos.

**En la aplicación**

- Selector «Período» en `/mi-historial`, con «Todos los períodos» por defecto y los períodos del propio historial (criterios 1 y 2).
- El filtro es de la pantalla: esconde períodos de la misma respuesta de `GET /api/academics/my-history/` y no pide nada más. Elegir «Todos los períodos» muestra de nuevo el historial completo (criterio 3).
- No agrega ningún dato: solo ofrece los períodos que la API ya entregó al alumno, así que no puede mostrar los de otros (criterio 4).

### E9-04 · Consultar material anterior · Nuevo

Como Alumno, quiero consultar los materiales de una sección que cursé anteriormente, para volver a utilizarlos.

**Criterios de aceptación**

1. El alumno puede consultar los materiales que fueron publicados en secciones que cursó anteriormente.
2. Solo se muestra material de secciones pertenecientes a su propio historial académico.
3. Los materiales permanecen agrupados por la sección correspondiente.
4. La consulta es de solo lectura para el alumno.

**En la aplicación**

- En `/mi-historial`, cada sección tiene «Ver material», que abre `/mi-historial/<id>/material`: la pantalla de Material de E4-05, con `GET /api/materials/sections/<id>/`. Es solo para el Alumno; el breadcrumb vuelve al historial.
- No hay endpoint nuevo. El acceso lo da la inscripción activa del alumno, también en períodos anteriores y en secciones desactivadas (criterio 2): una sección donde no está inscrito, o de la que se desinscribió, responde 404 y la pantalla dice «La sección no existe.».
- Cada enlace abre el material de una sola sección (criterio 3). Sin material, la pantalla dice «Todavía no hay material publicado en esta sección.».
- Es de solo lectura (criterio 4): la API responde `can_upload: false` y la pantalla no ofrece subir, reemplazar ni eliminar. Tampoco muestra quién subió o reemplazó cada archivo.

### E9-05 · Descargar material anterior · Nuevo

Como Alumno, quiero descargar material de una sección anterior, para conservar o reutilizar esos recursos.

**Criterios de aceptación**

1. El alumno puede descargar material disponible de una sección anterior de su historial.
2. La descarga está restringida a secciones que el alumno cursó.
3. El archivo descargado corresponde al material almacenado para esa sección.
4. La descarga no modifica el material histórico.

**En la aplicación**

- Desde la misma pantalla de E9-04, el nombre del archivo lleva a `GET /api/materials/<id>/file/` (E4-06): los PDF y las imágenes se abren en el navegador y el resto se descarga.
- La descarga exige la misma inscripción activa que la consulta (criterio 2): el material de una sección donde no está inscrito responde 404.
- Entrega el archivo vigente de ese material, también después de un reemplazo (criterio 3), y es un `GET` que no cambia nada (criterio 4).

---

## Épica 10: Reportes y métricas

Tiene código toda la épica: el rol Directorio (E10-01 a E10-03 y E10-07), el Admin de Facultad (E10-04) y el Admin de Universidad (E10-05 y E10-06).

### E10-01 · Consultar resumen consolidado · Nuevo

Como Directorio, quiero consultar un resumen consolidado de mis universidades, para tener visibilidad general de su operación académica.

**Criterios de aceptación**

1. El Directorio puede consultar un resumen consolidado de las universidades a las que tiene acceso.
2. El resumen es de solo lectura.
3. El resumen utiliza información académica registrada en la plataforma, incluyendo al menos indicadores de notas y asistencia.
4. El Directorio puede visualizar información agregada sin adquirir permisos de administración académica.

**En la aplicación**

- Pantalla `/directorio` (índice del área). API: `GET /api/reports/summary/`, el único endpoint de la pantalla; no tiene ninguna operación de escritura.
- Las universidades accesibles se calculan con `accounts.scoping.accessible_universities(user)`, la versión para el Directorio de `filter_by_university` (ver [02-roles-y-permisos.md](02-roles-y-permisos.md#cómo-se-aplican)).
- El resumen trae la estructura institucional (`universities_count`, `faculties_count`, `programs_count`) y los indicadores académicos: `sections_count` (solo las con profesor asignado), `professors_count`, `students_count` (inscripciones vigentes), `average_grade` y `attendance_percentage`.
- El Directorio solo tiene el rol Directorio, sin ningún otro: no puede crear, editar ni eliminar nada en `academics`, `organization` ni `institutions` (confirmado con la prueba de que recibe 403 en un endpoint de otra app).
- Solo el rol Directorio entra; cualquier otro rol, o sin sesión, recibe 403.

**Agregado en la implementación:** `average_grade` es el promedio de los promedios ponderados de cada inscripción (el mismo cálculo que el libro de notas, `grades.services.compute_average`), no el promedio plano de todas las notas: una evaluación que pesa menos aporta menos. Una inscripción sin nota oficial, o de una sección cuyas ponderaciones no suman 100 %, no aporta ningún promedio.

### E10-02 · Filtrar métricas por universidad · Nuevo

Como Directorio, quiero filtrar los indicadores por universidad, para analizar cada institución por separado.

**Criterios de aceptación**

1. El Directorio puede filtrar el resumen consolidado por una universidad a la que tenga acceso.
2. Al aplicar el filtro, los indicadores se recalculan utilizando solo datos de la universidad seleccionada.
3. No se muestran universidades fuera del alcance del Directorio.
4. Al quitar el filtro, vuelve a mostrarse el resumen consolidado correspondiente a su alcance.

**En la aplicación**

- Selector "Universidad" (`ReportFilters`) en `/directorio`, con las opciones de `GET /api/reports/universities/`, que solo trae las accesibles para el Directorio (criterio 3).
- `?university=<id>` en `GET /api/reports/summary/`: un id que no es un número entero responde 400; uno fuera del alcance del Directorio deja los indicadores en 0 o `None`, sin revelar que la universidad existe.
- Sin el parámetro, se recalcula sobre todas las universidades accesibles (criterio 4).

**Agregado en la implementación:** el mismo filtro, y el mismo parámetro `?university=<id>`, se aplican también al reporte de desempeño docente (E10-07, `GET /api/reports/professors/`), aunque la tarjeta solo menciona el resumen consolidado. La columna "Universidad" de ese reporte solo se muestra si el Directorio tiene acceso a más de una.

### E10-03 · Filtrar métricas por período · Nuevo

Como Directorio, quiero filtrar los indicadores por período académico, para analizar un intervalo específico.

**Criterios de aceptación**

1. El Directorio puede filtrar las métricas por un período académico.
2. Los indicadores mostrados utilizan únicamente datos del período seleccionado.
3. El filtro puede aplicarse sobre el resumen consolidado y sobre una universidad seleccionada cuando corresponda.
4. Al cambiar el período, la vista actualiza los indicadores mostrados.

**En la aplicación**

- Selector "Período" (`ReportFilters`), con las opciones de `GET /api/reports/periods/?university=<id>` (criterio 3: combinado con el filtro de universidad de E10-02).
- `?period=<id>` en `GET /api/reports/summary/` y `GET /api/reports/professors/`: un id que no es un número entero responde 400; uno fuera del alcance del Directorio deja los indicadores en 0 o `None` (resumen) o la lista vacía (reporte de profesores).
- Al cambiar la selección, la pantalla vuelve a pedir los indicadores con el nuevo filtro (criterio 4).

**Agregado en la implementación:** el filtro de período no afecta la estructura institucional del resumen (`universities_count`, `faculties_count`, `programs_count`), porque una facultad o una carrera no tienen período: solo afecta los indicadores académicos (secciones, profesores, alumnos, nota y asistencia).

### E10-04 · Reporte de notas por curso · Nuevo

Como Admin de Facultad, quiero consultar un reporte de notas de un curso, para revisar su rendimiento académico.

**Criterios de aceptación**

1. El Admin de Facultad puede consultar un reporte de notas de un curso o sección dentro de su facultad.
2. El reporte muestra las notas oficiales por alumno y evaluación, junto con los promedios calculados.
3. No se incluyen notas pendientes de validación como notas oficiales.
4. El Admin de Facultad no puede consultar por este reporte cursos fuera de su facultad.

**En la aplicación**

- Pantallas `/reportes/notas` (los cursos de su facultad), `/reportes/notas/cursos/<id>` (el reporte del curso) y `/reportes/notas/cursos/<id>/secciones/<id>` (el detalle de una sección, con cada alumno).
- API: `GET /api/reports/faculty/courses/`, `GET /api/reports/faculty/periods/`, `GET /api/reports/faculty/courses/<id>/grade-report/` y `GET /api/reports/faculty/sections/<id>/grade-report/`. La lista de cursos y el reporte del curso aceptan `?period=<id>`: un id que no es un número entero responde 400, y uno que no es de la universidad deja la lista vacía o el reporte sin secciones. `periods/` devuelve solo los períodos con alguna sección de un curso de la facultad, más el período por defecto, marcado con `is_default`.
- Criterio 1: el reporte del curso trae el resumen de todo el curso y una tarjeta por sección; el detalle de una sección trae su resumen y a cada alumno.
- Criterio 2: por alumno, su nota oficial en cada evaluación y su promedio, calculado con `grades.services.compute_average` (el mismo del libro de notas y de «mis notas»). Por evaluación, promedio, mínimo, máximo y porcentaje de alumnos con nota.
- Criterio 3: solo cuentan las notas oficiales. Las pendientes se cuentan aparte: el reporte del curso avisa cuántas hay y que no entran a ningún promedio. Las rechazadas no aparecen.
- Criterio 4: un curso o una sección de otra facultad, o de otra universidad, responde 404, igual que uno que no existe.
- Solo el Admin de Facultad entra, con su facultad activa; cualquier otro rol, o sin sesión, recibe 403. También el SuperAdmin, que no administra ninguna facultad.

**Agregado en la implementación**

- **Período:** la lista de cursos y el reporte del curso se acotan a un período, con un selector que ofrece los períodos con alguna sección de un curso de la facultad más el período por defecto (el activo más cercano a hoy, el mismo criterio de E10-05), que es el que se muestra al abrir. No hay opción «Todos los períodos». En la lista solo salen los cursos con alguna sección en el período elegido. El período viaja en la URL (`?period=12`) y se conserva al abrir un curso o una sección y al volver.
- **Resumen del grupo** (curso o sección): promedio, aprobación, avance medio, nota mínima y máxima, y cuántas inscripciones quedan fuera por no tener promedio, con la razón: `no_grades` (sin notas oficiales) o `invalid_weights` (ponderaciones que no suman 100 %). Cada indicador llega como `{"value", "reason"}`: con valor, `reason` es `null`; sin valor, `value` es `null`.
- **Los promedios son «a la fecha»:** cuentan las notas oficiales ya registradas, no son finales. El avance medio es el porcentaje de la ponderación que ya está evaluada, e indica qué tan firme es el promedio.
- **Aprobación:** aprueba el promedio redondeado a un decimal, con la mitad hacia arriba, que llega a 4,0 (3,95 aprueba; 3,94 no). Por eso el resumen se muestra con un decimal; la lista de alumnos sigue a dos decimales, igual que el libro de notas, y la pantalla lo explica en una nota.
- Un curso sin evaluaciones muestra «las ponderaciones no suman 100 %», porque el backend lo cuenta como `invalid_weights`.

### E10-05 · Reporte de rendimiento por facultad · Nuevo

Como Admin de Universidad, quiero comparar el rendimiento de las facultades o cursos de mi universidad, para identificar áreas que requieren atención.

**Criterios de aceptación**

1. El Admin de Universidad puede consultar indicadores de rendimiento agrupados por facultad dentro de su universidad.
2. El reporte utiliza datos académicos disponibles, incluyendo notas y asistencia.
3. La vista permite comparar las facultades o sus cursos mediante los mismos indicadores.
4. No se muestran datos de universidades fuera del alcance del administrador.

**En la aplicación**

- Pantallas `/reportes/rendimiento` (una fila por facultad) y `/reportes/rendimiento/facultades/<id>` (una fila por curso de esa facultad). Se llega desde «Rendimiento por facultad» en el panel del Admin de Universidad y en el del SuperAdmin.
- API: `GET /api/reports/university/faculties/performance/`, `GET /api/reports/university/faculties/<id>/courses/performance/` y `GET /api/reports/university/periods/`. Los dos reportes aceptan `?period=<id>`.
- Criterio 1: una fila por cada facultad activa de su universidad. Una facultad sin datos aparece igual, con la razón de cada indicador.
- Criterio 2: promedio, aprobación, nota mínima, nota máxima y avance medio, calculados como en E10-04 (solo notas oficiales), y el porcentaje de asistencia, calculado como en el resto del proyecto.
- Criterio 3: la tabla de facultades y la de cursos de una facultad tienen exactamente las mismas columnas, y se pueden ordenar por cualquiera de ellas. Los que no tienen valor quedan siempre al final.
- Criterio 4: el Admin de Universidad siempre ve la suya; si envía `?university=`, se ignora. Una facultad de otra universidad, desactivada o que no existe responde 404.
- Solo el Admin de Universidad y el SuperAdmin entran; cualquier otro rol, o sin sesión, recibe 403.

**Agregado en la implementación**

- **Asistencia:** presentes sobre todas las marcas del grupo, como entero (`attendance.services.attendance_percentage`). Se suman las marcas de todas las secciones, sin promediar por alumno ni por sección. Es el mismo criterio de E5-04, E5-06 y el Directorio: **Justificado cuenta como ausencia**, así una misma sección muestra el mismo porcentaje en todos los reportes. Cuenta solo las marcas de inscripciones vigentes.
- **Período por defecto:** al abrir el reporte se muestra el período activo más cercano a hoy (el que contiene la fecha actual o, si ninguno, el que empieza o termina más cerca); también se puede elegir otro o «Todos los períodos». El período viaja en la URL (`?period=12` o `?period=all`) y se conserva al pasar de las facultades a sus cursos.
- **Qué cuenta:** las secciones de las facultades activas, con todas sus carreras, cursos, secciones y períodos, aunque estén desactivados. Una facultad desactivada no aparece.
- **Cursos de una facultad:** solo salen los que tienen alguna sección en el período elegido; uno sin secciones no tiene nada que comparar.
- **SuperAdmin:** la API lo acepta si indica la universidad con `?university=<id>` (sin ese parámetro responde 400), para no mezclar universidades. En la pantalla elige la universidad en un selector a la derecha del de período; hasta que elige una no se muestra nada, y después solo los datos de esa universidad, que viaja en la URL (`?university=2`) y se conserva al abrir una facultad. Cambiar la universidad vuelve al período por defecto de la nueva. Llega hasta la tabla por curso, como el Admin de Universidad; el detalle por alumno (E10-04) sigue cerrado para él.
- Las notas pendientes no se muestran en este reporte: solo se cuentan por evaluación y por curso, como en E10-04.

### E10-06 · Reporte de rendimiento por carrera · Nuevo

Como Admin de Universidad, quiero consultar indicadores de rendimiento por carrera, para analizar sus resultados académicos.

**Criterios de aceptación**

1. El Admin de Universidad puede consultar indicadores de rendimiento agrupados por carrera.
2. El reporte utiliza datos de notas y asistencia de las secciones asociadas a cada carrera.
3. Solo se muestran carreras pertenecientes a la universidad administrada.
4. La información es de solo lectura desde el reporte.

**En la aplicación**

- Pantallas `/reportes/carreras` (una fila por carrera, con su facultad) y `/reportes/carreras/<id>` (una fila por curso de esa carrera). Se llega desde «Rendimiento por carrera» en el panel del Admin de Universidad.
- API: `GET /api/reports/university/programs/performance/`, `GET /api/reports/university/programs/<id>/courses/performance/` y `GET /api/reports/university/periods/` (el mismo de E10-05). Los dos reportes aceptan `?period=<id>`.
- Criterio 1: una fila por cada carrera activa de las facultades activas de su universidad, con su facultad al lado, porque dos facultades pueden tener carreras con el mismo nombre. Una carrera sin datos aparece igual, con la razón de cada indicador. La tabla se ordena por cualquier columna, como en E10-05.
- Criterio 2: los mismos indicadores de E10-05 (promedio, aprobación, nota mínima, nota máxima, avance medio y asistencia), calculados sobre las secciones de los cursos de cada carrera.
- Criterio 3: el Admin de Universidad siempre ve la suya; si envía `?university=`, se ignora. Una carrera de otra universidad, desactivada, de una facultad desactivada o que no existe responde 404.
- Criterio 4: la API solo tiene consultas (`GET`) y las pantallas no tienen acciones que modifiquen datos.
- Solo el Admin de Universidad entra; cualquier otro rol, o sin sesión, recibe 403.

**Agregado en la implementación**

- **Cursos de una carrera:** al abrir una carrera se ve la misma tabla por curso de E10-05, sin la columna de carrera. Solo salen los cursos que tienen alguna sección en el período elegido.
- **Qué cuenta:** las secciones de las carreras activas de facultades activas, con todos sus cursos, secciones y períodos, aunque estén desactivados. Una carrera desactivada, o de una facultad desactivada, no aparece.
- **Navegación:** el ítem «Reportes» del panel del Admin de Universidad se dividió en «Rendimiento por facultad» (E10-05) y «Rendimiento por carrera» (E10-06).
- **Igual que en E10-05:** la asistencia (Justificado cuenta como ausencia), el período por defecto que viaja en la URL y se conserva al abrir una carrera, la tabla sin umbrales, las notas pendientes fuera del reporte y el SuperAdmin, que elige la universidad en la pantalla (la API se la pide con `?university=<id>`).

### E10-07 · Reporte de desempeño docente · Nuevo

Como Directorio, quiero consultar indicadores académicos asociados a los profesores, para analizar el desempeño docente usando los datos disponibles en el sistema.

**Criterios de aceptación**

1. El Directorio puede consultar indicadores académicos asociados a los profesores de las universidades a las que tiene acceso.
2. Los indicadores se calculan a partir de datos disponibles en la plataforma, como notas y asistencia de las secciones asignadas.
3. El reporte no incorpora evaluaciones docentes realizadas por alumnos.
4. El reporte puede analizarse por universidad y período cuando se aplican los filtros disponibles.

**En la aplicación**

- Pantalla `/directorio/profesores`. API: `GET /api/reports/professors/`.
- Por profesor: `sections_count`, `average_grade` (el promedio de los promedios ponderados de cada inscripción de sus secciones, como en E10-01) y `attendance_percentage` (criterio 2).
- El criterio 3 es porque las evaluaciones docentes de alumnos no existen en la plataforma: no hay ninguna historia que las registre.
- Mismos filtros de universidad y período que el resumen (criterio 4; E10-02 y E10-03).
- El nombre se muestra con el nombre completo del perfil del profesor (`UserProfile.full_name`), o su correo si no tiene perfil.
- Solo el rol Directorio entra; cualquier otro rol, o sin sesión, recibe 403.

**Agregado en la implementación:** un profesor sin notas oficiales ni asistencia registrada queda con `average_grade` y `attendance_percentage` en `None`, en vez de un error o de mostrarlo con un 0 que sugeriría un desempeño nulo.

---

## Historias pendientes

Con E7-09 (#93), todas las historias tienen código: no queda ninguna pendiente.
