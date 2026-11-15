# Sistema de diseño Berliné SGA

Contrato visual del frontend. Sale del Figma «Sistema de Gestión Académica — Journeys UX» (hoja de
sistema + journeys J1 a J4) y de las reglas para pantallas de app de `taste-skill`. Donde el Figma y
`taste-skill` chocan, gana el Figma; esas excepciones están listadas al final.

Todo valor visual vive en `src/styles/tokens.css` como variable `--sga-*`. Los componentes y las
features consumen variables; ningún HEX suelto fuera de `tokens.css`.

## 1. Atmósfera

Pantallas de trabajo, claras y silenciosas. Un rail de navegación navy a la izquierda, un panel
blanco con la navegación del contexto y un lienzo gris muy claro donde las tarjetas blancas llevan
el contenido. El único color de marca, terracotta, aparece en la acción primaria, en el ítem activo
del panel y en el logo; todo lo demás es tinta navy y grises azulados. Cada universidad puede
cambiar ese color de marca y el tono del rail por otra paleta institucional (§2); el resto no cambia. Nada brilla: sin degradados,
sin glows, sin íconos en cuadros de color, sin sombras fuertes.

## 2. Paleta

Marca (hoja del Figma):

| Rol | Token | HEX |
|---|---|---|
| Navy · texto principal, rail | `--sga-navy` | `#17262F` |
| Slate · texto secundario, etiquetas | `--sga-slate` | `#61767E` |
| Mist · bordes, íconos inactivos | `--sga-mist` | `#A6B4B8` |
| Terracotta · marca, ítem activo, logo | `--sga-terracotta` | `#A9816E` |
| Sand · tinte de acento | `--sga-sand` | `#BC9F90` |

Derivados (necesarios para contraste WCAG 2.2, texto 4.5:1 y componentes 3:1):

| Rol | Token | HEX |
|---|---|---|
| Fondo del lienzo | `--sga-ground` | `#F3F4F5` |
| Superficie (tarjetas, panel, topbar) | `--sga-surface` | `#FFFFFF` |
| Relleno interior, hover de fila | `--sga-raised` | `#F6F7F8` |
| Borde de tarjetas y panel | `--sga-border` | `#E4E8EA` |
| Regla entre filas | `--sga-rule` | `#EEF1F2` |
| Borde de controles (inputs, botón secundario) | `--sga-control` | `#C9D1D4` |
| Texto terciario (meta, placeholder; 5.2:1 sobre el lienzo) | `--sga-faint` | `#566A71` |
| Ítems «próximamente» del panel (apagados pero legibles, 3.5:1) | `--sga-disabled` | `#7A8C93` |
| Botón primario (terracotta un paso más oscura: blanco encima 4.8:1) | `--sga-primary` | `#8F6A58` |
| Botón primario hover | `--sga-primary-hover` | `#7E5C4C` |
| Texto en acento (enlaces «Revisar», «Editar») | `--sga-accent-ink` | `#8A6350` |
| Tinte de acento (ítem activo del panel, aviso informativo) | `--sga-accent-tint` | `#F3ECE7` |
| Rail: texto inactivo | `--sga-rail-muted` | `#A6B4B8` |
| Rail: ítem activo (fondo) | `--sga-rail-active` | `rgba(255, 255, 255, 0.12)` |
| Rail: ítem deshabilitado (4.5:1 sobre navy) | `--sga-rail-disabled` | `#7F9096` |
| Foco | `--sga-focus` | `#8F6A58` |

Estados semánticos (chips, avisos, texto de estado). Siempre tinte pálido + tinta oscura del mismo tono:

| Estado | Fondo | Tinta | Borde de aviso |
|---|---|---|---|
| Éxito (`success`) | `--sga-success-bg: #E6F2EA` | `--sga-success-ink: #2F6B45` | `--sga-success: #4F9A6B` |
| Advertencia (`warning`) | `--sga-warning-bg: #FBEFD9` | `--sga-warning-ink: #8A5A12` | `--sga-warning: #D7A24A` |
| Error (`danger`) | `--sga-danger-bg: #FBE7E3` | `--sga-danger-ink: #A33A2B` | `--sga-danger: #C9533F` |
| Nuevo / informativo (`info`) | `--sga-accent-tint: #F3ECE7` | `--sga-accent-ink: #8A6350` | `--sga-terracotta: #A9816E` |
| Neutro (`neutral`) | `--sga-neutral-bg: #EEF1F2` | `--sga-neutral-ink: #4F626A` | — |

Avatares de iniciales: cinco tonos de la paleta, elegidos por hash del nombre:
`#17262F`, `#61767E`, `#A9816E`, `#BC9F90`, `#4F626A`; iniciales en blanco.

Presupuesto de color: el lienzo es gris y tinta; el color va en la acción primaria, en el estado y
en el ítem activo. Nunca en un cero ni en un dato sin cambio.

### Paletas institucionales

Cada universidad elige una paleta (E1-30, `University.palette`). `App.jsx` pone su clave en
`<html data-palette>` para los usuarios de esa universidad, y `tokens.css` reemplaza los tokens
de acento: `--sga-terracotta`, `--sga-primary`, `--sga-primary-hover`, `--sga-accent-ink`,
`--sga-accent-tint` y `--sga-focus` (y con ellos `--sga-info*`, `--sga-rail-logo` y
`--sga-focus-ring`), y los del rail: `--sga-rail-bg`, `--sga-rail-muted` y `--sga-rail-disabled`.
Los grises, el texto, los estados y los avatares no cambian. El login, el SuperAdmin y el
Directorio usan siempre Terracota.

| Paleta | Clave | Marca | Primario | Hover | Tinta | Tinte | Blanco sobre primario |
|---|---|---|---|---|---|---|---|
| Terracota (por defecto) | `terracotta` | `#A9816E` | `#8F6A58` | `#7E5C4C` | `#8A6350` | `#F3ECE7` | 4.8:1 |
| Azul | `blue` | `#5B7FA6` | `#33608F` | `#2A5079` | `#305B88` | `#E8EEF5` | 6.5:1 |
| Petróleo | `teal` | `#4F8A8F` | `#2D6A70` | `#25585D` | `#2B666B` | `#E5F0F0` | 6.2:1 |
| Verde | `green` | `#62906F` | `#3F6E50` | `#345C43` | `#3C6A4D` | `#E8F0EA` | 5.9:1 |
| Burdeo | `burgundy` | `#A35D66` | `#8C3D49` | `#76323D` | `#873A46` | `#F5E9EB` | 7.3:1 |
| Violeta | `violet` | `#8270A8` | `#5F4D8C` | `#4F4076` | `#5C4A88` | `#EEEAF5` | 7.2:1 |

El rail de cada paleta (Terracota conserva el navy de la hoja del Figma):

| Paleta | Fondo del rail | Texto inactivo | Deshabilitado | Inactivo sobre el fondo | Deshabilitado sobre el fondo |
|---|---|---|---|---|---|
| Terracota | `#17262F` | `#A6B4B8` | `#7F9096` | 7.3:1 | 4.7:1 |
| Azul | `#14263D` | `#A9BCD3` | `#7F93AD` | 7.9:1 | 4.9:1 |
| Petróleo | `#102E30` | `#A3C2C3` | `#78999B` | 7.6:1 | 4.7:1 |
| Verde | `#132C1E` | `#A8C4B0` | `#7C9B85` | 8.0:1 | 4.9:1 |
| Burdeo | `#2E1419` | `#D1AEB3` | `#A8858A` | 8.5:1 | 5.2:1 |
| Violeta | `#1F1833` | `#BAB0D2` | `#9087A9` | 8.3:1 | 5.0:1 |

Toda paleta nueva cumple lo mismo que Terracota: blanco sobre el primario y la tinta sobre blanco y
sobre el tinte, 4.5:1 o más; el foco (el primario) sobre el lienzo y la marca sobre blanco, 3:1 o más;
y en el rail, el texto inactivo y el deshabilitado sobre su fondo, 4.5:1 o más.
Verde y Burdeo se parecen a los tonos de éxito y error; los estados se distinguen igual porque
siempre llevan texto.

## 3. Tipografía

Fuente única: **Inter** (variable, local en `src/styles/fonts/inter-variable.ttf`, licencia OFL).
Figuras tabulares en tablas, métricas y cualquier número alineado (`font-variant-numeric: tabular-nums`).

| Uso | Token | Tamaño / interlineado / peso |
|---|---|---|
| Título de pantalla (h1, uno por pantalla) | `--sga-fs-title` | 22 / 28 / 600 |
| Encabezado de sección (h2) | `--sga-fs-section` | 16 / 22 / 600 |
| Título de tarjeta (h3) | `--sga-fs-card` | 15 / 20 / 600 |
| Cuerpo (tablas, descripciones) | `--sga-fs-body` | 14 / 20 / 400 |
| Etiqueta de campo, cabecera de tabla, etiqueta de métrica | `--sga-fs-label` | 13 / 18 / 500 |
| Meta, breadcrumb, caption | `--sga-fs-meta` | 12 / 16 / 400 |
| Eyebrow (una por pantalla: la del panel) | `--sga-fs-eyebrow` | 11 / 16 / 500, mayúsculas, tracking 0.06em |
| Valor de métrica | `--sga-fs-kpi` | 24 / 28 / 600 |

Nada por debajo de 11 px. Pesos: 400, 500 y 600; 700 solo en el logo.

## 4. Espaciado, radios, elevación

- Grid de 4 px. MUST use 4px grid for spacing. Gutter único de 16 px entre bloques; 24 px entre secciones.
- Lienzo: padding 28 px; ancho máximo del contenido 1160 px.
- Tarjeta: padding 20 px. Formulario: 16 px entre campos, 24 px entre grupos.
- Radios: controles y chips 8 px (`--sga-radius-control`), tarjetas y paneles 12 px (`--sga-radius-card`),
  avatares y chips de estado redondos (`--sga-radius-full: 999px`). Solo esos tres.
- Elevación: una tarjeta en reposo lleva borde `--sga-border` y la sombra `--sga-shadow-card`
  (`0 1px 2px rgba(23, 38, 47, 0.05)`). Sombra real solo en lo que flota (menú, diálogo):
  `--sga-shadow-float: 0 12px 32px -12px rgba(23, 38, 47, 0.25)`.
- Alturas: control 36 px, input 38 px, botón primario de pie de página 40 px, fila de tabla 44 px,
  cabecera de tabla 36 px, ítem del panel 36 px, ítem del rail 56 px, topbar 64 px.
- Movimiento: 150 ms `cubic-bezier(.22, 1, .36, 1)` en color y fondo; nada se desplaza. Con
  `prefers-reduced-motion`, 0 ms.

## 5. Marco (`AppShell`)

Tres columnas: **rail** 72 px navy → **panel** 208 px blanco con borde derecho → **lienzo** fluido.

- Rail: logo `SGA` en tile terracotta 40×40 radio 10; debajo, ítems de 56 px con ícono 20 px outline
  (trazo 1.5) y etiqueta 11 px; activo en blanco sobre `--sga-rail-active` (radio 8); inactivo en
  `--sga-rail-muted`; deshabilitado en `--sga-rail-disabled` con tooltip «Próximamente». «Salir» al pie.
- Panel: cabecera con eyebrow (11 px mayúsculas slate) y título (15 / 600 navy), separada por una regla;
  lista de ítems 14 px slate, 36 px de alto, radio 8; el activo lleva fondo `--sga-accent-tint`, barra
  izquierda 3 px terracotta y texto navy 600.
- Topbar (dentro del lienzo, 64 px, fondo blanco, borde inferior): breadcrumb 12 px slate con « / »,
  título h1 22 px; a la derecha, nombre del usuario 13 px y avatar 32 px.
- Lienzo: fondo `--sga-ground`, padding 28 px.
- Teléfono (< 768 px): el rail se pliega a una barra superior de 48 px con el logo, el título de la
  pantalla y un botón de menú que abre rail + panel en un drawer a pantalla completa. Las tablas pasan a
  filas de dos líneas por debajo de 640 px. Excepción: el libro de notas (`GradebookPage`) es una matriz de
  alumnos × evaluaciones; no se parte en filas de dos líneas sino que se desplaza horizontalmente dentro de su
  marco, con la columna del alumno fija.

## 6. Componentes (`src/components/ui/`)

Uno por archivo, con su CSS al lado. Solo clases con prefijo `sga-`.

| Componente | Variantes / props | Figma |
|---|---|---|
| `Button` | `variant: primary \| secondary \| danger \| ghost`, `size: md \| lg`, `pending`, `as` (Link) | Acción primaria terracotta, secundaria blanca con borde navy, destructiva roja clara |
| `StatusChip` | `tone: success \| warning \| danger \| info \| neutral` | APROBADO / PENDIENTE / RECHAZADO / NUEVO (11 px, mayúsculas, 22 px alto, radio completo) |
| `Avatar` | `name`, `size: sm(28) \| md(32) \| lg(44)` | iniciales sobre tono de la paleta |
| `MetricStrip` + `Metric` | `label`, `value`, `caption`, `tone` (solo el valor) | «Profesores 4 · confirmados»: tarjeta blanca, etiqueta 12 slate, valor 24, caption 12 |
| `DataTable` | `columns: [{ key, label, align, width, render }]`, `rows`, `rowKey`, `empty`, `loading`, `onRowClick` | cabecera gris 12 px sentence case, filas 44 px, números a la derecha, sin zebra |
| `Notice` | `tone: info \| success \| warning \| danger`, `title`, `children`, `action` | aviso con barra izquierda 3 px y fondo tintado |
| `Card` | `title`, `meta`, `actions`, `padding` | tarjeta blanca radio 12 |
| `Field`, `TextArea`, `Select` | `label`, `hint`, `error`, `revealPassword` | etiqueta 12 arriba, input 38 px blanco, borde control |
| `Toggle` | `checked`, `label`, `description` | interruptor 36×20 terracotta cuando está activo |
| `FilterChips` | `options`, `value`, `onChange` | «Todos (42) · Ingeniería Civil · Disponibles» (chips 28 px, activo navy sobre `--sga-neutral-bg`) |
| `SearchBar` | `placeholder`, `value`, `onChange`, `actions` | buscador ancho + botón «Filtros» + botón primario |
| `PageActions` | `children` | pie con botón primario y secundario, 12 px entre ellos, 24 px arriba |
| `EmptyState` | `title`, `children`, `action` | marco punteado, una frase, acción opcional |
| `LoadingRows` | `rows`, `columns` | barras grises del tamaño real, sin shimmer |
| `ErrorBlock` | `message`, `onRetry` | dentro del bloque, con «Reintentar» |
| `ConfirmDialog` | `title`, `description`, `confirmLabel`, `tone`, `onConfirm`, `onCancel` | diálogo con `--sga-shadow-float`; nombra el objeto que afecta |
| `Icon` | `name` | set único outline 20 px trazo 1.5 (`src/components/icons.jsx`) |

## 7. Patrones de pantalla

- **Directorio** (listas): `SearchBar` + `FilterChips` + `DataTable` + conteo «N de M» + `PageActions`.
- **Panel / ficha** (detalle, inicio): `Notice` opcional + `MetricStrip` (3-4 métricas) + tabla «Resumen»
  campo/valor o tablas de sub-recursos + `PageActions`.
- **Formulario**: `Card` con h2 «Datos de …», campos en dos columnas (una en teléfono), `PageActions`
  con «Guardar/Crear» primario y «Cancelar» secundario. Acciones destructivas al final, con `ConfirmDialog`.
- **Cola de revisión**: `MetricStrip` + tabla + tarjeta de revisión con chips de verificación y par
  «Aprobar / Rechazar con observaciones».
- **Acceso**: tarjeta centrada 400 px sobre `--sga-ground`, logo tile, h1, campos y botón primario a lo ancho.

Cada pantalla responde una pregunta y tiene una acción principal. Datos reales del backend; los estados
vacío, cargando y error se muestran dentro del bloque que les corresponde, sin perder el marco.
Las figuras faltantes se escriben con un guion gris; un cero real se imprime.

## 8. Reglas

MUST:
- MUST use `Inter` as primary font.
- MUST use 4px grid for spacing.
- Usar solo variables `--sga-*`; un HEX fuera de `tokens.css` es un defecto.
- Un h1 por pantalla, en la topbar.
- Números alineados a la derecha, figuras tabulares, decimales fijos.
- Etiquetas en «sentence case»; la única mayúscula con tracking es la eyebrow del panel y los chips de estado.
- Todo texto alcanza 4.5:1 sobre su fondo; todo control, 3:1.
- Foco visible: anillo 2 px `--sga-focus` con 2 px de separación.

NEVER:
- NEVER use gradients on backgrounds, buttons, cards or text.
- NEVER use glows, glass or backdrop blur.
- NEVER put icons inside tinted squares or coloured circles.
- NEVER use zebra rows or a coloured header band in tables.
- NEVER use emoji.
- NEVER use placeholder data (lorem, Acme, John Doe).
- NEVER use violet, indigo or saturated blue as accent.
- NEVER use a title above 32px or a figure at 48px or more.
- NEVER colour a zero or an unchanged value.
- NEVER use more than three border radii (8, 12, 999).

## 9. Excepciones a `taste-skill` (decisiones del Figma)

1. **Rail navy sobre pantalla clara.** `taste-skill` prohíbe el sidebar oscuro; el Figma lo define así.
   Se mantiene. (sin regla medible en el inspector).
2. **Botón primario con el color de marca.** El Figma usa terracotta; se usa `--sga-primary`
   (`#8F6A58`, terracotta oscurecida un paso para que el texto blanco llegue a 4.8:1).
   (sin regla medible en el inspector).
3. **Ítem activo del panel con tinte de acento y barra izquierda.** Definido en la hoja del Figma.
4. **Radio 12 px en tarjetas.** La hoja del Figma dice «esquinas redondeadas 12px».
5. **Borde + sombra suave en tarjetas.** La hoja dice «sombra suave, borde mist claro»; la sombra queda
   por debajo del 8 % de negro que `taste-skill` tolera.

6. **Chips de estado en mayúsculas con tracking (11 px).** La hoja del Figma los define así
   («APROBADO», «PENDIENTE»). El inspector los marca como `micro-label`.
7. **Etiquetas del rail a menos de 16 px del borde.** El rail mide 72 px y sus etiquetas van centradas;
   el inspector lo marca como `edge-text`.
8. **Tinte sand `#F3ECE7` en el ítem activo del panel y en el aviso informativo.** Es el tinte de la
   hoja del Figma (sand sobre blanco); el inspector lo marca como `palette-cream` porque es un beige
   cálido. Nunca se usa como fondo de pantalla ni de tarjeta, solo en esos dos acentos.
9. **Ítems «próximamente» del rail y del panel por debajo de 4.5:1.** Son controles inactivos
   (WCAG 1.4.3 los exime) y deben leerse apagados frente a los activos: `#7F9096` sobre navy (4.5:1)
   y `#7A8C93` sobre blanco (3.5:1). Llevan el texto oculto «(próximamente)» para lectores de pantalla.
   El inspector los marca como `contrast`; es la única fuente aceptada de ese aviso.

Reglas del inspector (`inspect.mjs --app`) que se permiten por estas decisiones:
`--allow micro-label,edge-text,palette-cream` (el rail navy y el botón terracotta no disparan ninguna regla medible
del inspector en su versión 2.1.3; quedan como decisiones documentadas). `placeholder-data` salta con el correo
`superadmin@example.com` del fixture demo, no con datos del frontend. `hero-void` y `tiny-text` son
avisos, no fallos: el lienzo queda vacío bajo listas cortas, y los metadatos van a 12 px por diseño.
