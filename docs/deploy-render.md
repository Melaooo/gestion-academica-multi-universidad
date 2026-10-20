# Despliegue en Render

Entorno de prueba de Berliné, desplegado desde la rama `feat/deploy` con el Blueprint [`render.yaml`](../render.yaml).

## Arquitectura

Un solo **Web Service** (Docker) sirve la API de Django y el frontend compilado en el **mismo origen**, con una base **Render Postgres**:

```
navegador ──HTTPS──▶ Render ──HTTP──▶ Gunicorn + Django (servicio berline) ──▶ Render Postgres (berline-db)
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

La imagen se construye con [`backend/Dockerfile`](../backend/Dockerfile): una etapa compila el frontend (`npm ci` y `npm run build`), otra instala el backend y ejecuta `collectstatic`, y la última copia `frontend/dist` junto al backend. Al arrancar, [`backend/start.sh`](../backend/start.sh) aplica las migraciones, crea el SuperAdmin inicial si corresponde y lanza Gunicorn.

## Servicios y costos

| Recurso | Nombre | Plan | Costo | Límites del plan Free |
|---|---|---|---|---|
| Web Service (Docker) | `berline` | `free` | USD 0 | Se duerme tras 15 min sin tráfico y tarda ~1 min en despertar. 750 horas al mes por workspace. Sin Shell ni pre-deploy command. |
| Render Postgres | `berline-db` | `free` | USD 0 | **Expira 30 días después de crearse** (14 días de gracia para pasar a un plan pago; después se elimina). 1 GB. Sin backups. Una base Free por workspace. |

Ambos están en la región `virginia`, la más cercana a Chile entre las de Render, y deben compartirla para usar la red privada. Cambiar cualquiera de los dos a un plan pago tiene costo y requiere la aprobación del equipo.

## Crear el entorno (una vez)

1. En Render: **New → Blueprint**, conectar el repositorio `Reth01/berline-grupo04` y elegir la rama **`feat/deploy`**. Render lee `render.yaml` y propone crear `berline` y `berline-db`.
2. Completar las variables que pide (marcadas con `sync: false`):
   - `DJANGO_SUPERADMIN_EMAIL`: correo del SuperAdmin de prueba.
   - `DJANGO_SUPERADMIN_PASSWORD`: una contraseña nueva y robusta, que no se use en otro lugar. Debe pasar los validadores de Django.
3. **Apply**. Render crea la base, construye la imagen y despliega. El primer build toma unos minutos.
4. Cuando el deploy queda **Live**, la URL aparece en el panel del servicio: `https://berline.onrender.com`, o con un sufijo si ese nombre ya está ocupado.

### Alternativa: runtime Python nativo, sin Blueprint

En vez de Docker, el Web Service puede crearse a mano con el runtime **Python 3** y [`build.sh`](../build.sh): compila el frontend, instala las dependencias, ejecuta `collectstatic` y las migraciones, y crea el SuperAdmin inicial si todavía no existe. En este caso `render.yaml` no se usa.

| Campo | Valor |
|---|---|
| Language | Python 3 |
| Branch | `feat/deploy` |
| Root Directory | vacío (raíz del repositorio) |
| Build Command | `./build.sh` |
| Start Command | `cd backend && gunicorn config.wsgi:application --threads 4 --access-logfile -` |
| Health Check Path | `/api/health/` |

Variables: las de la tabla siguiente (con `DATABASE_URL` igual a la *Internal Database URL* de la base), más `PYTHON_VERSION=3.14.8` y `NODE_VERSION=22`, las versiones que usa el CI. Gunicorn toma el puerto de `PORT`, que define Render.

## Variables de entorno

| Variable | Origen | Uso |
|---|---|---|
| `DATABASE_URL` | `render.yaml`, desde `berline-db` | Conexión a PostgreSQL por la red privada. |
| `DJANGO_SECRET_KEY` | `render.yaml`, `generateValue` | Clave de Django (256 bits aleatorios). No se ve ni se comparte. |
| `WEB_CONCURRENCY` | `render.yaml` (`2`) | Workers de Gunicorn (cada uno con 4 hilos). |
| `DJANGO_SUPERADMIN_EMAIL` | panel (`sync: false`) | Si existe y la cuenta no, `start.sh` crea el SuperAdmin. Puede quedar vacía. |
| `DJANGO_SUPERADMIN_PASSWORD` | panel (`sync: false`) | Contraseña de ese SuperAdmin. |
| `DJANGO_SUPERADMIN_FORCE_UPDATE` | opcional | Con `1`, el siguiente arranque actualiza la contraseña (cierra las sesiones del SuperAdmin). Quitarla después. |
| `RENDER_EXTERNAL_HOSTNAME` | Render, automática | Se agrega a `ALLOWED_HOSTS`. |

Opcionales, con valores por defecto seguros: `DJANGO_SECURE_HSTS_SECONDS` (`3600`), `DJANGO_SECURE_SSL_REDIRECT` (`1`), `DJANGO_LOG_LEVEL` (`INFO`). `DJANGO_DEBUG` **no** se define: sin ella Django corre con `DEBUG=False`. No hacen falta `DJANGO_CORS_ALLOWED_ORIGINS`, `DJANGO_CSRF_TRUSTED_ORIGINS` ni `DJANGO_COOKIE_SAMESITE`, porque el frontend y la API comparten origen.

## Base de datos y migraciones

- `berline-db` usa `ipAllowList: []`: solo el servicio la alcanza, por la red privada. Para inspeccionarla desde fuera, agregar temporalmente la IP propia en **berline-db → Info → Access Control** y quitarla al terminar.
- Las migraciones se aplican en cada arranque (`python manage.py migrate --noinput` en `start.sh`), porque el plan Free no tiene pre-deploy command. Si una migración falla, el servicio no arranca, el deploy queda en *Failed* y el motivo aparece en los logs.
- No se cargan los datos de prueba (`loaddata demo`): sus contraseñas son públicas en el README.

## Uso

- Aplicación: `https://<servicio>.onrender.com/` (acceso institucional) y `/superadmin/login` (SuperAdmin).
- Health check: `/api/health/` responde `{"status": "ok"}`. Render lo usa para dar el deploy por bueno.
- Admin de Django: `/admin/`, con un superusuario de Django. No se crea ninguno: sin Shell en el plan Free, habría que conectarse a la base desde fuera.

## Actualizar el despliegue

Cada push a `feat/deploy` despliega automáticamente. Para redesplegar sin cambios: **Manual Deploy → Deploy latest commit**. Si cambia `render.yaml`, Render sincroniza el Blueprint (**Blueprints → berline-grupo04**).

## Logs

En **berline → Logs**: el arranque (migraciones y SuperAdmin), una línea por solicitud de Gunicorn y los avisos y errores de Django, incluidos los tracebacks de los errores 500. Los errores del build están en **Events → el deploy → Build logs**.

## Errores frecuentes

| Síntoma | Causa probable |
|---|---|
| El build falla en `npm ci` | `package-lock.json` desactualizado: correr `npm install` en `frontend/` y subir el lock. |
| `ImproperlyConfigured: Falta la variable de entorno DJANGO_SECRET_KEY` | Se borró la variable: volver a generarla en Environment. |
| Deploy en *Failed* con error de conexión a la base | `berline-db` no está disponible, expiró o está en otra región. |
| `Bad Request (400)` | El host no está en `ALLOWED_HOSTS`. Con un dominio propio, agregarlo en `DJANGO_ALLOWED_HOSTS`. |
| `No se pudo crear el SuperAdmin` en los logs | La contraseña no pasa los validadores o el correo pertenece a una cuenta de universidad. |
| La primera visita tarda ~1 min | El servicio Free estaba dormido. |
| `403 CSRF Failed` | Se está llamando a la API desde otro dominio. Debe usarse la URL del servicio. |

## Revertir

- **Código**: en **berline → Deploys**, elegir un deploy exitoso anterior y **Rollback**. Si el plan no conserva ese build, `git revert <commit>` en `feat/deploy` y push: es lo más trazable.
- **Base de datos y variables**: un rollback no revierte migraciones ni cambia la base, y el plan Free no tiene backups. Una migración que borre o transforme datos debe probarse antes de desplegarse.

## Verificación local de la imagen

Desde la raíz del repositorio, con Docker:

```
docker build -f backend/Dockerfile -t berline-prod .
docker run --rm -p 8080:10000 -e PORT=10000 -e DJANGO_SECRET_KEY=<valor-largo-aleatorio> \
  -e DATABASE_URL=postgres://<usuario>:<clave>@<host>:5432/<base> \
  -e DJANGO_SECURE_SSL_REDIRECT=0 -e RENDER_EXTERNAL_HOSTNAME=localhost berline-prod
```

`DJANGO_SECURE_SSL_REDIRECT=0` solo para probar por HTTP en la máquina propia; en Render queda activa. `python manage.py check --deploy` informa dos avisos esperados: W009, porque la clave que genera Render tiene 44 caracteres aunque son 256 bits aleatorios, y W021, porque HSTS preload no aplica a un subdominio de `onrender.com`.

## Paso a `main`

Este entorno es de prueba y sigue a `feat/deploy`. Para producción:

1. Integrar estos cambios a `develop` por PR, y de `develop` a `main` según [CONTRIBUTING.md](../CONTRIBUTING.md#paso-a-producción).
2. Mantener este entorno como **staging** y crear producción aparte, en un nuevo Blueprint sobre `main` con otros nombres (`berline-prod`, `berline-prod-db`), en vez de cambiar la rama de este. Así staging sigue probando cambios antes de producción. Un merge a `main` no mueve servicios ni datos de Render: cada entorno tiene su propia base.
3. Para producción, la base no debería ser Free (expira a los 30 días y no tiene backups). Es un costo que el equipo debe aprobar.
4. Antes de crear el Blueprint de producción, cambiar `branch: feat/deploy` por `main` en el `render.yaml` que llegue a `main`, o quitar la línea (Render usa la rama del Blueprint).
