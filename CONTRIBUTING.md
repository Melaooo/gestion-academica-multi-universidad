# Flujo de trabajo

Cómo trabajamos en este repositorio. Estas reglas son acuerdos del equipo: GitHub no las bloquea, así que cada integrante es responsable de cumplirlas.

Para levantar el proyecto en tu máquina, ver el [README](README.md#cómo-levantar-el-proyecto).

## Ramas

| Rama | Propósito | Sale de | Se integra a |
|---|---|---|---|
| `main` | Versión en producción. Cada entrega queda marcada con un tag `vX.Y`. | — | — |
| `develop` | Integración del trabajo terminado. Rama por defecto del repositorio. | `main` | `main` |
| `feat/<descripcion>` | Nueva funcionalidad, una tarjeta de Trello por rama. | `develop` | `develop` |
| `fix/<descripcion>` | Corrección de un defecto. | `develop` | `develop` |
| `docs/<descripcion>` | Cambios solo de documentación. | `develop` | `develop` |

- Nadie hace push directo a `main` ni a `develop`: todo cambio entra por pull request.
- Nunca se hace force push sobre `main` ni `develop`.
- `<descripcion>` es un resumen breve, en minúsculas y con guiones. Ejemplos: `feat/crear-curso`, `fix/fecha-cierre-acta`, `docs/flujo-de-trabajo`.
- Refactor, pruebas y configuración usan `feat/`; el tipo exacto se indica en el título del PR.
- Para trabajar en paralelo sobre una misma funcionalidad, se puede sacar una rama desde otra rama de trabajo, con el mismo formato de nombre. Su pull request va hacia la rama de la que salió y lo revisa y aprueba la persona responsable de esa rama. Solo la rama de origen abre el PR hacia `develop`.

## Commits

Usamos [Conventional Commits 1.0.0](https://www.conventionalcommits.org/es/v1.0.0/):

```
tipo(ámbito): descripción
```

- La descripción va en español, con verbo en infinitivo, en minúsculas y sin punto final: `feat(academics): crear sección de un curso`.
- Un `!` antes de los dos puntos marca un cambio incompatible: `feat(syllabus)!: cambiar formato de respuesta de propuestas`.
- El ámbito es opcional cuando el cambio no pertenece a un módulo: `chore: actualizar dependencias`.

### Tipos

| Tipo | Uso |
|---|---|
| `feat` | Nueva funcionalidad |
| `fix` | Corrección de un defecto |
| `docs` | Solo documentación |
| `refactor` | Cambio de código que no agrega funcionalidad ni corrige un defecto |
| `test` | Agregar o corregir pruebas |
| `style` | Formato, sin cambios de lógica |
| `chore` | Configuración, dependencias y mantenimiento |

### Ámbitos

El ámbito es el nombre de la carpeta que cambia: una app de `backend/` o una feature de `frontend/src/features/`.

| Ámbito | Carpeta | Contenido |
|---|---|---|
| `accounts` | `backend/accounts/` | Autenticación y sesiones |
| `institutions` | `backend/institutions/` | Universidades |
| `organization` | `backend/organization/`, `frontend/src/features/organization/` | Facultades y carreras |
| `user_management` | `backend/user_management/` | Administradores y usuarios |
| `academics` | `backend/academics/`, `frontend/src/features/academics/` | Períodos, cursos, secciones e inscripciones |
| `syllabus` | `backend/syllabus/`, `frontend/src/features/syllabus/` | Syllabus, propuestas y aprobación |
| `grades` | `backend/grades/`, `frontend/src/features/grades/` | Evaluaciones, ponderaciones y notas |
| `materials` | `backend/materials/`, `frontend/src/features/materials/` | Material del curso |
| `attendance` | `backend/attendance/`, `frontend/src/features/attendance/` | Asistencia |
| `announcements` | `backend/announcements/`, `frontend/src/features/announcements/` | Publicación y consulta de anuncios por sección |
| `exceptions` | `backend/exceptions/`, `frontend/src/features/exceptions/` | Excepciones para cambiar una nota con el acta cerrada |
| `platform` | `frontend/src/features/platform/` | Área SuperAdmin: universidades y sus administradores |
| `reports` | `backend/reports/`, `frontend/src/features/reports/` | Reportes y métricas, áreas del Directorio y del Admin de Facultad |
| `users` | `frontend/src/features/users/` | Administradores y usuarios |
| `assignments` | `frontend/src/features/assignments/` | Asignaciones de profesores, ayudantes y correctores |
| `config` | `backend/config/` | Configuración de Django y URLs generales |
| `ui`, `api`, `db`, `docker`, `deploy` | — | Cambios transversales |

Al crear una app o feature nueva, por ejemplo para la Épica 4, se agrega a esta tabla con el nombre de su carpeta.

## Migraciones y dependencias

- Cada app tiene sus propias migraciones. Se generan solo para la app modificada y se suben en el mismo PR que el cambio de modelos:
  ```
  docker compose exec backend python manage.py makemigrations <app>
  ```
- No se edita una migración que ya está en `develop`: cualquier cambio va en una migración nueva.
- Si al incorporar `develop` quedan dos migraciones en conflicto dentro de una app, se resuelven con `python manage.py makemigrations --merge` antes de abrir el PR.
- Las dependencias se agregan con versión fija: en `requirements.txt` (raíz del repositorio) como `paquete==x.y.z`, o con `npm install` en `frontend/`, subiendo también `package-lock.json`.

## Pull requests

1. Partir desde `develop` actualizado:
   ```
   git switch develop
   git pull
   git switch -c feat/crear-curso
   ```
2. Hacer commits siguiendo la convención.
3. Antes de abrir el PR, incorporar los últimos cambios de `develop` y resolver los conflictos localmente:
   ```
   git pull origin develop
   ```
4. Comprobar que todo funciona después de incorporar `develop`:
   ```
   docker compose exec backend python manage.py test   # backend
   npm test                                             # frontend, desde frontend/
   npm run build                                        # frontend, desde frontend/
   ```
5. Abrir el PR hacia `develop` y completar la plantilla, incluyendo el link a la tarjeta de Trello. El título también sigue Conventional Commits, porque se convierte en el commit que queda en `develop`.
6. Adjuntar el PR a la tarjeta en Trello y moverla a **En revisión**.

## Revisión

- Cada PR necesita la aprobación de al menos una persona distinta de sus autores.
- El autor responde o corrige cada comentario. Quien escribió el comentario marca la conversación como resuelta.
- No se hace merge mientras quede alguna conversación sin resolver, aunque el PR ya esté aprobado.
- No se hace merge con el CI en rojo. El CI (GitHub Actions) corre en cada PR hacia `develop` o `main`: revisa que no falten migraciones, ejecuta las pruebas del backend y del frontend y compila el frontend.

## Merge

- Hacia `develop` se usa **Squash and merge**: el PR queda como un solo commit con el título del PR.
- Hacia otra rama de trabajo se usa **Create a merge commit**.
- El merge lo hace el autor, una vez aprobado y sin conversaciones pendientes.
- La rama se borra automáticamente después del merge.
- La tarjeta pasa a **Terminado** y conserva el link al PR.

## Paso a producción

Al cierre de cada entrega se abre un PR de `develop` a `main`, con las mismas reglas de revisión. Se integra con **Create a merge commit** (no squash, para que `main` y `develop` no diverjan) y luego se marca la versión:

```
git switch main
git pull
git tag -a v1.0 -m "Entrega 5"
git push origin v1.0
```

Un defecto encontrado en producción se corrige con una rama `fix/` desde `develop` y llega a `main` en el siguiente PR de `develop` a `main`.
