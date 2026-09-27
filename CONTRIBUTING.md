# Flujo de trabajo

Cómo trabajamos en este repositorio. Estas reglas son acuerdos del equipo: GitHub no las bloquea, así que cada integrante es responsable de cumplirlas.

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

## Commits

Usamos [Conventional Commits 1.0.0](https://www.conventionalcommits.org/es/v1.0.0/):

```
tipo(ámbito): descripción
```

- La descripción va en español, con verbo en infinitivo, en minúsculas y sin punto final: `feat(notas): registrar calificación por evaluación`.
- Un `!` antes de los dos puntos marca un cambio incompatible: `feat(api)!: cambiar formato de respuesta de notas`.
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

Corresponden a los módulos del sistema definidos en la arquitectura C4 (Entrega 3).

| Ámbito | Módulo |
|---|---|
| `academico` | Gestión académica: universidades, facultades, carreras, cursos, secciones y asignaciones |
| `syllabus` | Syllabus y cronograma |
| `materiales` | Gestión de materiales |
| `notas` | Notas, actas y excepciones |
| `asistencia` | Asistencia |
| `anuncios` | Comunicación con el curso |
| `reportes` | Reportes |
| `auth` | Autenticación |
| `permisos` | Autorización por rol y universidad |
| `auditoria` | Bitácora de auditoría |
| `ui`, `api`, `db`, `docker`, `deploy` | Cambios transversales |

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
4. Abrir el PR hacia `develop` y completar la plantilla, incluyendo el link a la tarjeta de Trello. El título también sigue Conventional Commits, porque se convierte en el commit que queda en `develop`.
5. Adjuntar el PR a la tarjeta en Trello.

## Revisión

- Cada PR necesita la aprobación de al menos una persona distinta del autor, del subequipo correspondiente (frontend o backend).
- El autor responde o corrige cada comentario. Quien escribió el comentario marca la conversación como resuelta.
- No se hace merge mientras quede alguna conversación sin resolver, aunque el PR ya esté aprobado.

## Merge

- Hacia `develop` se usa **Squash and merge**: el PR queda como un solo commit con el título del PR.
- El merge lo hace el autor, una vez aprobado y sin conversaciones pendientes.
- La rama se borra automáticamente después del merge.

## Paso a producción

Al cierre de cada entrega se abre un PR de `develop` a `main`, con las mismas reglas de revisión. Se integra con **Create a merge commit** (no squash, para que `main` y `develop` no diverjan) y luego se marca la versión:

```
git switch main
git pull
git tag -a v1.0 -m "Entrega 5"
git push origin v1.0
```

Un defecto encontrado en producción se corrige con una rama `fix/` desde `develop` y llega a `main` en el siguiente PR de `develop` a `main`.
