# Despliegue en Render

Despliegue de Berliné en Render: el Web Service `berline-grupo04` (`https://berline-grupo04.onrender.com`), con el runtime **Python 3 nativo**, despliega la rama `main`, la versión en producción. Se configura en el panel de Render: no hay un Blueprint conectado, así que [`render.yaml`](../render.yaml) no se aplica (ver [Alternativa: Blueprint con Docker](#alternativa-blueprint-con-docker-no-se-usa)).

## Arquitectura

Un solo **Web Service** sirve la API de Django y el frontend compilado en el **mismo origen**, con una base **Render Postgres**:

```
navegador ──HTTPS──▶ Render ──HTTP──▶ Gunicorn + Django (servicio berline-grupo04) ──▶ Render Postgres (berline-db)
                                         ├─ /api/…        API REST
                                         ├─ /admin/…      admin de Django
                                         ├─ /static/…     estáticos de Django (WhiteNoise)
                                         ├─ /assets/…     JS, CSS y fuentes de Vite (WhiteNoise)
                                         └─ otras rutas   index.html de React (config.views.frontend)
```

Se eligió el mismo origen, y no un Static Site separado, porque la autenticación usa la sesión de Django y CSRF:

- `frontend/src/api/client.js` lee el token desde la cookie `csrftoken`. Con la API en otro dominio, el frontend no puede leer esa cookie y todo POST, PATCH o DELETE fallaría por CSRF.
- `onrender.com` es un sufijo público: dos subdominios suyos son sitios distintos, así que la cookie de sesión necesitaría `SameSite=None` y los navegadores que bloquean cookies de terceros (Safari, por ejemplo) impedirían iniciar sesión.

Con el mismo origen todo funciona como en desarrollo con el proxy de Vite: `SameSite=Lax`, sin CORS y sin `VITE_API_URL`.

En cada despliegue corren dos scripts:

- **Build** ([`build.sh`](../build.sh)): compila el frontend (`npm ci` y `npm run build`), instala el backend, ejecuta `collectstatic` y las migraciones, y crea el SuperAdmin inicial si todavía no existe.
- **Arranque** ([`backend/start.sh`](../backend/start.sh)): aplica las migraciones (sin efecto si el build ya las aplicó), prepara los datos de prueba con `preparar_demo`, crea el SuperAdmin si la base se vació y lanza Gunicorn. Corre también en cada reinicio y cada vez que el servicio despierta.

## Servicios y costos

| Recurso | Nombre | Plan | Costo | Límites del plan Free |
|---|---|---|---|---|
| Web Service (Python 3) | `berline-grupo04` | `free` | USD 0 | Se duerme tras 15 min sin tráfico y tarda ~1 min en despertar. 750 horas al mes por workspace. Sin Shell ni pre-deploy command. |
| Render Postgres | `berline-db` | `free` | USD 0 | **Expira 30 días después de crearse** (14 días de gracia para pasar a un plan pago; después se elimina). 1 GB. Sin backups. Una base Free por workspace. |

Ambos están en la región `virginia`, la más cercana a Chile entre las de Render, y deben compartirla para usar la red privada. Cambiar cualquiera de los dos a un plan pago tiene costo y requiere la aprobación del equipo.

## Configuración del servicio

En **berline-grupo04 → Settings**:

| Campo | Valor |
|---|---|
| Language | Python 3 |
| Branch | `main` |
| Root Directory | vacío (raíz del repositorio) |
| Build Command | `./build.sh` |
| Start Command | `cd backend && sh start.sh` |
| Health Check Path | `/api/health/` |
| Auto-Deploy | After CI Checks Pass |

`start.sh` lanza Gunicorn con la misma configuración que el Start Command anterior (`cd backend && gunicorn config.wsgi:application --threads 4 --access-logfile -`): workers con 4 hilos (`gthread`), en el puerto de `PORT`, que define Render, y un registro por solicitud. Ese comando anterior no ejecuta `start.sh`, así que con él no se preparan los datos de prueba ni se desactiva el SuperAdmin de prueba.

Para crear el servicio desde cero: **New → Web Service**, conectar el repositorio `Reth01/berline-grupo04`, completar la tabla anterior y las variables de la sección siguiente, con `DATABASE_URL` igual a la *Internal Database URL* de `berline-db`.

### Alternativa: Blueprint con Docker (no se usa)

[`render.yaml`](../render.yaml) describe el mismo servicio con Docker: la imagen de [`backend/Dockerfile`](../backend/Dockerfile) compila el frontend, instala el backend y ejecuta `collectstatic`, y al arrancar corre el mismo `start.sh`. Hoy no hay ningún Blueprint conectado. Aplicarlo con **New → Blueprint** crearía los recursos que declara (un servicio `berline` y una base `berline-db`), aparte de `berline-grupo04`: antes hay que revisar esos nombres con el equipo.

## Variables de entorno

Se definen en **berline-grupo04 → Environment**. Ninguna se sube al repositorio.

| Variable | Uso |
|---|---|
| `DATABASE_URL` | *Internal Database URL* de `berline-db`: conexión a PostgreSQL por la red privada. |
| `DJANGO_SECRET_KEY` | Clave de Django: un valor largo y aleatorio. No se ve ni se comparte. |
| `PYTHON_VERSION`, `NODE_VERSION` | `3.14.8` y `22`, las versiones que usa el CI. |
| `WEB_CONCURRENCY` | Opcional: workers de Gunicorn, cada uno con 4 hilos. Sin ella, Gunicorn usa uno. |
| `DJANGO_SUPERADMIN_EMAIL` | Si existe y la cuenta no, `build.sh` y `start.sh` crean el SuperAdmin del servicio. No puede ser `superadmin@example.com`, el SuperAdmin de prueba, porque `preparar_demo` lo desactiva. Puede quedar vacía. |
| `DJANGO_SUPERADMIN_PASSWORD` | Contraseña de ese SuperAdmin: nueva, robusta y que no se use en otro lugar. Debe pasar los validadores de Django. |
| `DJANGO_SUPERADMIN_FORCE_UPDATE` | Opcional. Con `1`, el siguiente despliegue actualiza la contraseña (cierra las sesiones del SuperAdmin). Quitarla después. |
| `DJANGO_RESET_DEMO` | Opcional. Con un valor distinto al último aplicado, el siguiente arranque vacía la base y vuelve a cargar los datos de prueba, o la deja vacía si `DJANGO_EMPTY_DATABASE=1`. Cada valor limpia una sola vez. Vacía o sin definir, no limpia. Ver [Limpiar la base antes de una demo](#limpiar-la-base-antes-de-una-demo). |
| `DJANGO_EMPTY_DATABASE` | Con `1`, `preparar_demo` nunca carga los datos de prueba: el servicio parte vacío, solo con el SuperAdmin de `DJANGO_SUPERADMIN_EMAIL`, y un valor nuevo de `DJANGO_RESET_DEMO` solo vacía la base. Es el valor de producción desde la segunda iteración ([08-manual-de-acceso.md](08-manual-de-acceso.md)). Con otro valor o sin definir, los datos de prueba se cargan como antes. |
| `RENDER_EXTERNAL_HOSTNAME` | La define Render. Se agrega a `ALLOWED_HOSTS`. |

Opcionales, con valores por defecto seguros: `DJANGO_SECURE_HSTS_SECONDS` (`3600`), `DJANGO_SECURE_SSL_REDIRECT` (`1`), `DJANGO_LOG_LEVEL` (`INFO`). `DJANGO_DEBUG` **no** se define: sin ella Django corre con `DEBUG=False`. No hacen falta `DJANGO_CORS_ALLOWED_ORIGINS`, `DJANGO_CSRF_TRUSTED_ORIGINS` ni `DJANGO_COOKIE_SAMESITE`, porque el frontend y la API comparten origen.

## Base de datos y migraciones

- `berline-db` es **solo de demostración**: datos ficticios, cuentas con contraseñas públicas y sin backups. No se cargan datos reales de personas ni de universidades.
- El servicio se conecta a `berline-db` por la red privada (*Internal Database URL*), que Access Control no afecta, así que la base no necesita conexiones externas. **berline-db → Info → Access Control** debe quedar sin reglas, como declara `render.yaml` (`ipAllowList: []`): una regla `0.0.0.0/0` deja la base abierta a cualquier IP, protegida solo por su contraseña. Para inspeccionarla desde fuera, agregar temporalmente la IP propia (`<ip>/32`) y quitarla al terminar.
- Las migraciones se aplican en el build (`build.sh`) y otra vez al arrancar (`start.sh`), porque el plan Free no tiene pre-deploy command. Si una migración falla, el deploy queda en *Failed* y el motivo aparece en los logs.
- Los datos de prueba se preparan en cada arranque con `python manage.py preparar_demo`, después de las migraciones y antes de crear el SuperAdmin y de lanzar Gunicorn. Si la base no tiene ninguna universidad, los carga; si `DJANGO_RESET_DEMO` tiene un valor nuevo, vacía la base, los carga y guarda el valor. Con `DJANGO_EMPTY_DATABASE=1`, como en producción, no los carga nunca: un valor nuevo de `DJANGO_RESET_DEMO` solo vacía la base, y una base sin universidades queda así. Lo hace en una transacción: si la carga falla, la base queda como estaba, el servicio arranca igual y el motivo queda en los logs. Las cuentas están en [05-arquitectura.md](05-arquitectura.md#datos-de-prueba).
- No se preparan en `build.sh`: un reinicio y el despertar del plan Free no pasan por el build, y el SuperAdmin de prueba debe quedar desactivado en cada arranque.

### Credenciales de demostración

Con `DJANGO_EMPTY_DATABASE=1` la base de producción no tiene cuentas de prueba: solo el SuperAdmin de `DJANGO_SUPERADMIN_EMAIL`, y las cuentas que se crean siguiendo el [manual de acceso](08-manual-de-acceso.md). Lo que sigue aplica cuando se cargan los datos de prueba, como en desarrollo.

Las cuentas de prueba son exclusivamente de demostración: sus contraseñas están en el repositorio y siguen un patrón predecible, así que solo se usan sobre datos descartables y sus contraseñas no se reutilizan en otro lugar.

- **SuperAdmin de prueba** (`superadmin@example.com`): `preparar_demo` lo deja inactivo y sin contraseña utilizable en cada arranque, dentro de la misma transacción que carga los datos, así que no queda habilitado ni un instante. En Render se entra con el SuperAdmin de `DJANGO_SUPERADMIN_EMAIL`. En desarrollo, `loaddata demo` lo sigue cargando habilitado.
- **Cuentas de universidad** (`admin@prueba.cl`, `profesor@prueba.cl` y las demás): quedan habilitadas, porque son las que se usan en la demo. Quien tenga la URL y el repositorio puede entrar con ellas.

### Limpiar la base antes de una demo

`DJANGO_RESET_DEMO` permite volver a empezar cuando el equipo lo decide. Lo que se crea para probar se conserva en los reinicios, los despliegues y al despertar el servicio; solo un valor nuevo de la variable vacía la base. Con `DJANGO_EMPTY_DATABASE=1`, como en producción, la base queda vacía; sin ella, se vuelven a cargar los datos de prueba.

Vaciar la base borra todo de forma **permanente**, sin backups ni forma de deshacerlo: universidades, cuentas, cursos, material, notas, archivos y sesiones. Después quedan solo el SuperAdmin de `DJANGO_SUPERADMIN_EMAIL`, que `start.sh` vuelve a crear, y los datos de prueba si `DJANGO_EMPTY_DATABASE` no vale `1`.

Para dejar la producción vacía, como pide el [manual de acceso](08-manual-de-acceso.md), se definen las dos variables en el mismo despliegue: `DJANGO_EMPTY_DATABASE=1` y un valor nuevo de `DJANGO_RESET_DEMO`. `DJANGO_SUPERADMIN_EMAIL` y `DJANGO_SUPERADMIN_PASSWORD` deben ser las de la cuenta del manual. Requiere que `main` tenga `DJANGO_EMPTY_DATABASE`: con una versión anterior, el mismo despliegue vaciaría la base y cargaría los datos de prueba.

1. Confirmar que el Start Command es `cd backend && sh start.sh`. Con el comando anterior la variable no hace nada, y la limpieza quedaría pendiente para el primer arranque con `start.sh`, en un momento imprevisto.
2. En **berline-grupo04 → Environment**, cambiar `DJANGO_RESET_DEMO` a un valor que no se haya usado, por ejemplo la fecha: `2026-11-16`. No usar secretos como valor: aparece en los logs.
3. Guardar y desplegar. Ese despliegue limpia la base.
4. Dejar la variable con ese valor, sin borrarla. Los arranques siguientes con el mismo valor no vuelven a limpiar; para limpiar otra vez, se pone un valor nuevo.

Por ejemplo, si la variable vale `prueba-2` y ese valor ya se aplicó, una facultad creada para probar sigue ahí después de redesplegar o de que el servicio despierte. Al cambiar el valor a `prueba-3` y desplegar, la facultad desaparece y la base vuelve a los datos de prueba. Volver a desplegar con `prueba-3` ya no limpia.

**Comprobar el resultado.** En **berline-grupo04 → Logs**, cuando el despliegue quede en *Live*:

| Arranque | Mensajes de `preparar_demo` y del SuperAdmin |
|---|---|
| Con un valor nuevo | `SuperAdmin de prueba desactivado: superadmin@example.com.`, `Base vaciada y datos de prueba cargados (DJANGO_RESET_DEMO=<valor>).` y `SuperAdmin creado: <correo del panel>` |
| Con un valor nuevo y `DJANGO_EMPTY_DATABASE=1` | `Base vaciada sin datos de prueba (DJANGO_RESET_DEMO=<valor>, DJANGO_EMPTY_DATABASE=1).` y `SuperAdmin creado: <correo del panel>` |
| Con el mismo valor y `DJANGO_EMPTY_DATABASE=1` | `DJANGO_EMPTY_DATABASE=1: no se cargan los datos de prueba.` y `SuperAdmin ya existe: <correo del panel> (no se modifica).` |
| Con el mismo valor, o sin la variable | `La base ya tiene datos: no se cargan los datos de prueba.` y `SuperAdmin ya existe: <correo del panel> (no se modifica).` |
| Con la base sin universidades | `SuperAdmin de prueba desactivado: superadmin@example.com.` y `Datos de prueba cargados en la base vacía.` |
| Si falla | `No se pudieron preparar los datos de prueba; revisa el mensaje anterior.`, después del error. La base queda como estaba |

Después, entrar con el SuperAdmin del panel por `/superadmin/login` y comprobar que `superadmin@example.com` es rechazado. Con los datos de prueba, entrar también con `admin@prueba.cl` por `/login`. Con `DJANGO_EMPTY_DATABASE=1`, **Universidades** debe estar vacía y `admin@prueba.cl` debe ser rechazado.

Precauciones:

- La primera vez que se define la variable, la base no tiene ningún valor guardado, así que limpia.
- No guardarla sin desplegar: las variables se aplican en el siguiente despliegue, y la limpieza quedaría para un momento imprevisto.
- El valor aplicado se guarda en la base (`DemoReset`). Con una base nueva, por ejemplo cuando la Free expira, el valor que siga definido limpia esa base nueva en su primer arranque.
- No cabe un valor de más de 100 caracteres: la limpieza falla, la base queda como estaba y el error queda en los logs.

## Uso

- Aplicación: `https://berline-grupo04.onrender.com/` (acceso institucional) y `/superadmin/login` (SuperAdmin).
- Health check: `/api/health/` responde `{"status": "ok"}`. Render lo usa para dar el deploy por bueno.
- Admin de Django: `/admin/`, con un superusuario de Django. No se crea ninguno: sin Shell en el plan Free, habría que conectarse a la base desde fuera.

## Actualizar el despliegue

Cada cambio que llega a `main`, en cada cierre de entrega, se despliega automáticamente cuando el CI pasa (Auto-Deploy: *After CI Checks Pass*). Para redesplegar sin cambios: **Manual Deploy → Deploy latest commit**.

Para probar otra rama antes de que llegue a `main`:

1. En **berline-grupo04 → Settings → Build & Deploy**, cambiar **Branch** a la rama y guardar. Render la despliega.
2. Al terminar, volver **Branch** a `main` y desplegar con **Manual Deploy → Deploy latest commit**.

Las migraciones de la rama probada quedan aplicadas en la base al volver a `main`: Django ignora las que `main` no conoce, y se vuelven a reconocer cuando la rama llega a `main`, siempre que no se renombren. Por eso no se renombra ni se reemplaza una migración que ya se probó en Render.

## Logs

En **berline-grupo04 → Logs**: el arranque (migraciones, datos de prueba y SuperAdmin), una línea por solicitud de Gunicorn y los avisos y errores de Django, incluidos los tracebacks de los errores 500. Los errores del build, incluidas sus migraciones, están en **Events → el deploy → Build logs**.

## Errores frecuentes

| Síntoma | Causa probable |
|---|---|
| El build falla en `npm ci` | `package-lock.json` desactualizado: correr `npm install` en `frontend/` y subir el lock. |
| `ImproperlyConfigured: Falta la variable de entorno DJANGO_SECRET_KEY` | Se borró la variable: volver a definirla en Environment. |
| Deploy en *Failed* con error de conexión a la base | `berline-db` no está disponible, expiró o está en otra región. |
| `Bad Request (400)` | El host no está en `ALLOWED_HOSTS`. Con un dominio propio, agregarlo en `DJANGO_ALLOWED_HOSTS`. |
| `No se pudo crear el SuperAdmin` en los logs | La contraseña no pasa los validadores o el correo pertenece a una cuenta de universidad. |
| No aparece ningún mensaje de los datos de prueba en los logs del arranque | El Start Command no es `cd backend && sh start.sh`. |
| `No se pudieron preparar los datos de prueba` en los logs | Un fixture no se pudo cargar. La base quedó como estaba; el error anterior dice cuál falló. |
| Aparecen los datos de prueba en una producción que debía quedar vacía | `DJANGO_EMPTY_DATABASE` no vale `1`, o `main` todavía no la tiene. |
| La primera visita tarda ~1 min | El servicio Free estaba dormido. |
| `403 CSRF Failed` | Se está llamando a la API desde otro dominio. Debe usarse la URL del servicio. |

## Revertir

- **Código**: en **berline-grupo04 → Deploys**, elegir un deploy exitoso anterior y **Rollback**. Si el plan no conserva ese build, se corrige con una rama `fix/` desde `develop`, que llega a `main` en el siguiente PR de `develop` a `main`.
- **Start Command**: `cd backend && sh start.sh` también funciona con el `start.sh` de versiones anteriores (migraciones, SuperAdmin y Gunicorn). Para volver al comando anterior: `cd backend && gunicorn config.wsgi:application --threads 4 --access-logfile -`.
- **Base de datos y variables**: un rollback no revierte migraciones ni cambia la base, y el plan Free no tiene backups. Una migración que borre o transforme datos debe probarse antes de desplegarse.

## Verificación local de la imagen

Desde la raíz del repositorio, con Docker (la alternativa del Blueprint):

```
docker build -f backend/Dockerfile -t berline-prod .
docker run --rm -p 8080:10000 -e PORT=10000 -e DJANGO_SECRET_KEY=<valor-largo-aleatorio> \
  -e DATABASE_URL=postgres://<usuario>:<clave>@<host>:5432/<base> \
  -e DJANGO_SECURE_SSL_REDIRECT=0 -e RENDER_EXTERNAL_HOSTNAME=localhost berline-prod
```

`DJANGO_SECURE_SSL_REDIRECT=0` solo para probar por HTTP en la máquina propia; en Render queda activa. `python manage.py check --deploy` informa dos avisos esperados: W009, porque la clave que genera Render tiene 44 caracteres aunque son 256 bits aleatorios, y W021, porque HSTS preload no aplica a un subdominio de `onrender.com`.

## Rama del servicio

El servicio `berline-grupo04` sigue a `main`. No hay staging: los cambios se prueban en local, o cambiando temporalmente la rama del servicio como se indica en [Actualizar el despliegue](#actualizar-el-despliegue).

La base sigue siendo Free: expira a los 30 días y no tiene backups. Pasarla a un plan pago es un costo que el equipo debe aprobar.
