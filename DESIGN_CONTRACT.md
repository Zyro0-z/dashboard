# DESIGN_CONTRACT.md — contrato entre ingeniería y diseño

Panel personal (PWA móvil iPhone 390×844, standalone, offline-first): Calendario Universitario + gimnasio.
Este documento es **la única fuente de verdad** para estilizar. Todo lo que el JS controla está aquí.

---

## 1. Qué puede y qué no puede tocar `agy`

| Editable (capa visual) | NO tocar |
|---|---|
| `styles/tokens.css` · `styles/layout.css` · `styles/components.css` | `js/*` (incluye `js/lib`, `js/ui`, `js/views`, `js/sync`, `js/seed.js`, `js/boot-theme.js`…) |
| `assets/icons.svg` (sprite) | `index.html` |
| `assets/icons/*.png` (iconos de la PWA: 180, 192, 512) | `sw.js` · `manifest.json` · `.nojekyll` · `package.json` · `.gitignore` · `README.md` |
| Se pueden **añadir** archivos nuevos en `styles/` o `assets/` (se sirven y cachean solos, pero para enlazar un CSS nuevo hace falta `@import` desde un CSS existente) | `tests/*` · `DESIGN_CONTRACT.md` |

Reglas de oro:

1. El JS **nunca** inyecta estilos estéticos. Solo cambia atributos (`data-*`, `aria-*`, `hidden`) y las custom properties numéricas de §6.
2. El JS **no depende de la estructura del DOM** (ni hijos, ni hermanos, ni clases). Solo localiza por `id`, `data-role` y `name` de controles de formulario. Puedes usar pseudo-elementos, `order`, `grid`, `position`, reordenar visualmente, ocultar o decorar cualquier cosa.
3. **Nunca** cambies el significado de `[hidden]` (`display:none !important` es obligatorio) ni quites los hit-targets ≥ 44 px.
4. Los selectores de estado deben basarse en atributos (`[data-state="..."]`), no en clases: las clases (`.card`, `.chip`, `.btn`…) son solo ganchos estáticos del HTML y el JS no las toca.
5. Cero emojis en toda la UI (texto, `aria-label`, `title`).
6. Las salidas de los sheets duran hasta **250 ms** (el JS pone `hidden` tras 250 ms): las transiciones de salida deben ser ≤ 250 ms.

---

## 2. Estructura del DOM y atributos

### 2.0 `<html>`, `<body>` y raíz

| Elemento | Atributos controlados por JS | Valores |
|---|---|---|
| `<html>` | `data-theme` | `obsidian` · `paper` · `slate-glass` · `sand` · `nordic-moss` |
| `<html>` | `data-sync` (estado global de la sincronización) | `off` · `idle` · `syncing` · `pending` · `offline` · `error` |
| `<body>` | `data-scroll-lock` (atributo booleano, presente solo con algún sheet abierto) | presente / ausente |
| `<body>` | `data-boot-error="true"` (solo si el arranque falla) | `true` |
| `#app` (`<main>`) | `data-view` | `today` · `calendar` · `radar` · `settings` |
| `#app` | `data-dataset` | `empty` (no hay ninguna asignatura) · `filled` |

Estructura global (en orden DOM): `#app-shell` → `#statusbar-scrim`, `#sim-clock`, `#update-banner`, `#app` (4 paneles), `#tabbar`, `#fab-add`; después `#scrim`, los 7 sheets, `#toast` y las `<template>`.

`#app` es el contenedor que hace scroll (con `body[data-scroll-lock] #app { overflow:hidden }`). `#tabbar`, `#fab-add`, `#statusbar-scrim`, `#sim-clock`, `#update-banner`, `.sheet`, `#scrim` y `#toast` son `position: fixed`.

### 2.1 Chrome global

| Elemento | Notas |
|---|---|
| `#statusbar-scrim` | Capa vacía bajo la barra de estado. Fondo = `var(--statusbar-scrim)`. Ver §3.3. |
| `#sim-clock` | `data-state="simulated"`, `hidden` salvo que la URL lleve `?now=`. Hijos: `[data-icon="clock"]`, `data-role="label"`, `data-role="value"` (numérico, `YYYY-MM-DD HH:mm`). |
| `#update-banner` | `hidden` salvo nueva versión. Hijos: `data-icon="refresh"`, `data-role="text"`, `data-role="reload"` (botón). |
| `#tabbar` | `role="tablist"`. 4 botones `role="tab"` `data-role="tab"` con `id="tab-today|tab-calendar|tab-radar|tab-settings"`, `data-tab="today|calendar|radar|settings"`, `aria-selected="true|false"`, `tabindex` (0 el activo, -1 el resto). Hijos: `data-icon="tab-…"` y `data-role="label"`. |
| `#fab-add` | Botón `+` (Quick Add). Hijo `data-icon="add"`. |
| `#toast` | `role="status"`. `hidden` + `data-state="open|closed"` + `data-kind="info|error"`. Hijo `data-role="text"`. Aparece arriba. |
| `#scrim` | `hidden` + `data-state="open|closed"`. Comparte todos los sheets. |

### 2.2 Paneles (`role="tabpanel"`, `hidden` los inactivos)

`#panel-today`, `#panel-calendar`, `#panel-radar`, `#panel-settings` (`class="view"`; contenido en `.view-header`, `.section`, `.card`, `.notice`, `.empty`, `.list`, `.timeline`, `.chips`, `.chip`, `.btn`, `.icon-btn`, `.field`, `.field-row`, `.field-label`, `.stack`, `.disclosure`, `.filters`, `.month-nav`, `.cal-weekdays`, `.cal-grid`).

#### Hoy (`#panel-today`)

| Elemento | Atributos JS | Valores |
|---|---|---|
| `#today-date` | texto numérico | «Martes, 1 de diciembre» |
| `#today-holiday` | `hidden` | visible solo si hoy es festivo; hijo `data-role="label"`; `data-state="holiday"` fijo |
| `#alert-banner` | `hidden`, `data-state` | `today` · `soon`; hijos `data-role="text"`, `data-role="go"` (botón → pestaña Entregas) |
| `#next-card` | `data-state`, `data-kind` | `data-state`: `filled` · `empty`. `data-kind`: `class` · `gym` · `milestone` · `none`. Hijos: `data-role="label"`, `icon` (`data-icon` dinámico; `hidden` si vacío), `title`, `meta`, `countdown` (numéricos meta y countdown), `empty-text`. En `empty`: `title/meta/countdown/icon` van `hidden` y `empty-text` visible. |
| `#timeline` (`<ol>`) | `data-state` | `filled` · `empty` |
| `#today-empty` | `hidden` | visible cuando no hay nada programado; `data-state="empty"` fijo |

#### Calendario (`#panel-calendar`)

| Elemento | Atributos JS |
|---|---|
| `#cal-prev`, `#cal-next`, `#cal-today` | botones (sin estado) |
| `#cal-title` | texto «Diciembre 2026» (`aria-live`) |
| `#cal-weekdays` | estático (L M X J V S D), decorativo |
| `#cal-grid` | `role="grid"`; `--cal-weeks` = 4, 5 o 6 (filas). Contiene filas `role="row"` (de `tpl-cal-week`) con celdas de `tpl-cal-day`. |
| `#cal-detail` | `data-state`: `filled` · `empty`. Hijos: `data-role="title"` (numérico), `holiday` (`hidden`; hijo `holiday-label`), `list` (`<ol>` con el mismo formato que `#timeline`, incluido el separador `now` si el día es hoy), `empty` (`hidden`). |

**Celda de día** (`tpl-cal-day`, `<button role="gridcell">`):

| Atributo | Valores |
|---|---|
| `data-date` | `YYYY-MM-DD` |
| `data-density` | `0` ninguno · `1` un elemento · `2` 2–3 · `3` 4 o más (cuenta clases activas + gym + hitos; las canceladas/festivo no cuentan) |
| `data-state` | `today` (ausente si no es hoy) |
| `data-outside` | `true` si el día es del mes anterior/siguiente (ausente si no) |
| `data-holiday` | `true` si hay festivo (ausente si no) |
| `aria-selected` | `true` (día seleccionado) · `false` |
| `aria-label` | «lunes, 30 de noviembre, 3 elementos» |
| hijos | `data-role="number"` (numérico) y `data-role="markers"` (contenedor de marcadores) |

**Marcador** (`<span data-role="marker">`, máximo uno por tipo y día, en este orden): `data-type` = `class` · `gym` · `exam` · `delivery` · `work` · `defense`. Sin texto.

#### Entregas / Radar (`#panel-radar`)

| Elemento | Atributos JS |
|---|---|
| `#radar-filters-type`, `#radar-filters-subject` | contienen chips de `tpl-chip` |
| `#radar-list` (`<ol>`) | `data-state`: `filled` · `empty` |
| `#radar-empty` | `hidden`; hijo `data-role="text"` (cambia entre «No hay entregas pendientes.» y «Ningún hito coincide con los filtros.») |
| `#grades-section` | `data-state`: `open` · `closed` |
| `#grades-toggle` | `aria-expanded="true|false"`, `aria-controls="grades-panel"` |
| `#grades-panel` | `hidden` cuando está plegado |
| `#grades-list` | contiene `tpl-grade-card` |
| `#grades-empty` | `hidden` |

**Chip de filtro** (`tpl-chip`, raíz `<button class="chip">`): `aria-pressed="true|false"`, `data-value`, `data-group` = `filterTypes` · `filterSubjects`; los de tipo llevan `data-type` (`exam|delivery|work|defense`), los de asignatura `data-subject` (1–8). Hijos: `data-role="icon"`, `data-role="label"`.

**Fila de hito** (`tpl-milestone-row`, `<li>`):

| Atributo | Valores |
|---|---|
| `data-urgency` | `overdue` · `today` · `soon` (≤ 48 h) · `week` (≤ 7 d) · `later` · `done` |
| `data-type` | `exam` · `delivery` · `work` · `defense` |
| `data-status` | `pending` · `progress` · `done` |
| `data-subject` | `1`…`8` |

Hijos (`data-role`): `open` (botón que abre la edición, contiene los siguientes), `icon`, `title`, `subject` (siglas), `type`, `date` (num.), `time` (num., `hidden` si no hay hora), `countdown` (num.: «Vencido hace 3 d», «Hoy · en 3 h 15 min», «Mañana», «En 5 d»; vacío si está entregado), `weight` (num., «30 %», `hidden` si 0), `grade` (num., «Nota 7,5», `hidden` si no hay), `progress` (num., «2/5», `hidden` si no hay checklist; lleva `--progress`), y **hermano** de `open`: `status-btn` (botón que cicla Pendiente → En progreso → Entregado) con `status-icon` y `status-label`. `aria-label` del `status-btn` lo pone el JS.

**Tarjeta de notas** (`tpl-grade-card`, `<article>`):

| Atributo | Valores |
|---|---|
| `data-state` | `ok` · `overweight` (pesos > 100 %) · `no-remaining` (no queda peso por evaluar). Precedencia: overweight > no-remaining > ok |
| `data-plan` | `complete` · `incomplete` (los pesos de todos los hitos suman < 100 %) |
| `data-subject` | `1`…`8` |

Hijos: `title`, `code`, `accumulated` (num.), `bar` (decorativo; lleva `--grade-pct`), `graded` (num.), `remaining` (num.), `message` (`hidden` si no hay aviso), `targets` (`<ul>`). Cada **objetivo** (`tpl-grade-target`, `<li>`): `data-target` = `5` y los dos objetivos configurables (por defecto `7`, `9`), `data-state` = `achieved` · `reachable` · `impossible`; hijos `label` y `value` (num.).

#### Ajustes (`#panel-settings`)

| Elemento | Atributos JS |
|---|---|
| `#term-options` | chips (`data-group="term"`, `data-value="Q1|Q2"`, `aria-pressed`) |
| `#subjects-list` / `#subjects-empty` | filas `tpl-subject-row` / `hidden` |
| `#schedule-editor` | 7 secciones `tpl-schedule-day` |
| `#exceptions-list` / `#exceptions-empty` | filas `tpl-exception-row` / `hidden` |
| `#gym-routine` | 7 filas `tpl-gym-day` (se crean una vez; el JS actualiza sus valores) |
| `#gym-url` | `<input type="url">`; `aria-invalid="true"` si la URL no es válida |
| `#gym-url-hint` | `data-state`: `set` · `unset` · `invalid` (el texto lo cambia el JS) |
| `#theme-options` | chips (`data-group="theme"`, `data-value` = los 5 temas, `aria-pressed`) |
| `#target-a`, `#target-b` | inputs de objetivos de nota; `aria-invalid` |
| `#btn-add-subject`, `#btn-add-block`, `#btn-add-exception` | botones |
| `#btn-export-ics`, `#btn-export-backup`, `#btn-import-backup`, `#btn-seed`, `#btn-clear`, `#input-import-file` (`hidden`) | datos |

Filas:
- `tpl-subject-row` (`<li>`): `data-subject` 1–8, `data-term` `Q1|Q2`. Hijos: `open` (botón), `data-slot="swatch"`, `name`, `code`, `term`, `teacher` (`hidden` si vacío).
- `tpl-schedule-day` (`<section>`): `data-weekday` 1–7, `data-state` `filled|empty`. Hijos: `title`, `list`, `empty`.
- `tpl-block-row` (`<li>`): `data-subject`, `data-type` `theory|practice|lab`. Hijos: `open`, `swatch`, `start`, `end` (num.), `title`, `type`, `room` (`hidden` si vacío).
- `tpl-exception-row` (`<li>`): `data-kind` `cancel|move|holiday`, `data-past="true"` (ausente si la fecha no ha pasado). Hijos: `open`, `icon`, `date` (num.), `kind`, `detail`.
- `tpl-gym-day` (`<li>`): `data-weekday` 1–7, `data-state` `rest|training|invalid`. Hijos: `day`, `name` (input texto), `time` (input hora), `rest` (checkbox).

### 2.3 Timeline (Hoy y detalle del Calendario)

`<ol>` con `<li>` de tres plantillas más el separador. Todos llevan `data-phase` y `data-state`.

**Elemento de clase / hito** (`tpl-timeline-item`, `<li>`):

| Atributo | Clase (`data-kind="class"`) | Hito (`data-kind="milestone"`) |
|---|---|---|
| `data-state` | `past` · `current` · `upcoming` · `cancelled` · `moved` · `holiday` | `past` · `upcoming` · `done` |
| `data-phase` | `past` · `current` · `upcoming` (siempre; independiente de `cancelled/moved/holiday`) | `past` · `upcoming` |
| `data-type` | `theory` · `practice` · `lab` | `exam` · `delivery` · `work` · `defense` |
| `data-subject` | 1–8 | 1–8 |
| `data-status` | — | `pending` · `progress` · `done` |
| `data-allday` | — | `true` si no tiene hora (se ordena al principio del día) |

Hijos (`data-role`): `open` (botón que contiene el resto; en clases abre el editor de excepción, en hitos la edición), `icon`, `start` y `end` (num.; `end` oculto en hitos), `allday` (`hidden` salvo hito sin hora), `title`, `subject` (siglas), `type` (etiqueta), `room` (`hidden` si vacío o hito), `badge` (clase: «Cancelada» / «Cambiada» / «Festivo», `hidden` si normal; hito: estado «Pendiente / En progreso / Entregado»), `original` (num.; «Antes: 11:00–13:00 · Aula 1», solo en `moved`).

**Bloque de gimnasio** (`tpl-gym-block`, `<li data-kind="gym">`): `data-state` = `past` · `current` · `upcoming` · `done`; `data-phase` = `past|current|upcoming`. Hijos: `icon`, `start` (num.), `title` (nombre de la sesión), `badge` (`hidden` salvo completado), `toggle` (`<button aria-pressed="true|false">` con `toggle-label`: «Marcar completado» / «Completado»), `open-app` (`<a>`): `data-state="set"` con `href` y `target="_blank" rel="noopener"`, o `data-state="unset"` sin `href` y con `aria-disabled="true"`. Los días de descanso o sin configurar **no** generan bloque.

**Separador de hora actual** (`tpl-now`, `<li role="separator">`): hijos `data-slot="line"` y `time` (num.). Está en su posición cronológica dentro de la lista (después de lo que ya empezó), solo en el día de hoy.

### 2.4 Sheets (patrón único)

`<section class="sheet" role="dialog" aria-modal="true" hidden data-state="closed">` + `#scrim`.

Ciclo: **abrir** = se quita `hidden`, `data-state="closed"` durante un frame (reflow) y luego `data-state="open"`; **cerrar** = `data-state="closed"` y, a los 250 ms, `hidden`. Primer control enfocado: el que lleva `data-autofocus` o el primero. El foco vuelve al disparador. Escape y el scrim cierran el sheet superior. `#sheet-confirm` se apila sobre otros sheets (`z-index` superior).

| Sheet | Contenido (por `name` salvo indicación) |
|---|---|
| `#sheet-quickadd` (`#form-quickadd`) | chips `data-group="type"` (`exam|delivery|work|defense`), chips `data-group="shortcut"` (`tomorrow|next-monday|week`), `date`, `subjectId` (select), `title` (`data-autofocus`), `data-role="error"` (`role="alert"`, `hidden`), `data-role="submit"` |
| `#sheet-milestone` (`#form-milestone`) | `title`, chips `type`, `subjectId`, `date`, `time`, `data-role="clear-time"`, chips `data-group="status"` (`pending|progress|done`), `weight`, `grade`, `data-role="checklist"` (`<ul>` de `tpl-checklist-edit-item`), `data-role="checklist-new"` (input), `data-role="checklist-add"`, `error`, `delete`, `submit`. `#milestone-title` cambia entre «Editar hito» y «Nuevo hito». |
| `#sheet-subject` (`#form-subject`) | `name`, `code`, chips `data-group="color"` (`data-value="1".."8"` y `data-subject="1".."8"`; hijo `data-slot="swatch"`), chips `data-group="term"` (`Q1|Q2`), `teacher`, `notes`, `error`, `delete`, `submit`. `#subject-title`. |
| `#sheet-block` (`#form-block`) | `subjectId`, `weekday` (1–7), `start`, `end`, `room`, chips `data-group="type"` (`theory|practice|lab`), `error`, `delete`, `submit`. `#block-title`. |
| `#sheet-exception` (`#form-exception`) | chips `data-group="kind"` (`cancel|move|holiday`), `date`, bloque `data-role="block-field"` (select `blockId`), bloque `data-role="move-fields"` (`room`, `start`, `end`), bloque `data-role="label-field"` (`label`), `error`, `delete`, `submit`. Los tres bloques alternan `hidden` según el tipo. `#exception-title`. |
| `#sheet-sync` (`#form-sync`) | `data-connection` = `off` (sin vincular) · `on` (vinculado). Campos: `#sync-owner`, `#sync-repo` (texto) y `#sync-token` (`type="password"`, `autocomplete="off"`; en `on` los tres están `disabled`). Botones: `#btn-sync-connect` (`type="submit"`, solo en `off`), `#btn-sync-now` y `#btn-sync-disconnect` (solo en `on`; los alterna `hidden`). `#sync-message` (`aria-live="polite"`, `data-state` = `info` · `error`, `hidden` si está vacío). `#sync-title`. |
| `#sheet-confirm` | `data-variant`: `default` · `danger` · `alert` (solo botón de aceptar). Hijos `data-role`: `title`, `close`, `message`, `details` (`<ul>`, `hidden` si vacío), `cancel` (`hidden` en `alert`), `confirm`. |

Todos los botones de cierre llevan `data-role="close"`; `delete` está `hidden` al crear. `[data-slot="grabber"]` es un `<span>` decorativo vacío al inicio de cada sheet.

**Chips de formulario** (`data-role="chip"`): `aria-pressed="true|false"`, selección única por grupo (`data-group`), valor en `data-value`.

**Fila de checklist en edición** (`tpl-checklist-edit-item`, `<li>`): `data-state` = `todo` · `done`; hijos `toggle` (checkbox), `text` (input), `remove` (botón).

### 2.5 Plantillas (`<template>`)

Cada plantilla tiene **un** elemento raíz con `data-role="root"` (la de marcador usa `data-role="marker"`). Todas las plantillas están al final del `<body>` de `index.html`:

`tpl-timeline-item`, `tpl-gym-block`, `tpl-now`, `tpl-cal-week`, `tpl-cal-day`, `tpl-marker`, `tpl-milestone-row`, `tpl-chip`, `tpl-grade-card`, `tpl-grade-target`, `tpl-subject-row`, `tpl-schedule-day`, `tpl-block-row`, `tpl-exception-row`, `tpl-gym-day`, `tpl-checklist-edit-item`.

### 2.6 `data-slot` (puntos de decoración, siempre vacíos y `aria-hidden`)

| Slot | Dónde | Pensado para |
|---|---|---|
| `rail` | `tpl-timeline-item`, `tpl-gym-block` | línea vertical del timeline |
| `accent` | timeline, gym, `#next-card`, filas del radar, `tpl-grade-card`, `#sync-section` | barra o brillo de color por asignatura/tipo |
| `line` | `tpl-now` | línea del indicador de hora actual |
| `swatch` | filas de asignatura y de bloque, chips de color | muestra de color (`--subject-color`) |
| `bar` | `tpl-grade-card` (`data-role="bar"`) | barra de nota (usa `--grade-pct`) |
| `dot` | `#sync-status` | punto de color por estado de sincronización |
| `grabber` | los 7 sheets | tirador |

Están ocultos (`display:none`) en el wireframe; actívalos a tu gusto.

### 2.7 Contenido que el JS escribe como texto

Español, sin emojis: nombres de días y meses, estados, cuentas atrás («Empieza en 1 h 15 min», «En curso · termina en 20 min»), avisos de nota («Necesitas un 6,25 en el 30 % restante», «Conseguido», «Inalcanzable»), mensajes de error y toasts. Los números decimales usan coma.

### 2.8 Sincronización (Ajustes → `#sync-section`)

Estructura (solo estados; sin estética):

- `#sync-section` (`<section>`, `data-connection` = `off` · `on`).
  - `#sync-status` (`<p role="status">`, **`data-state`** = `off` · `idle` · `syncing` · `pending` · `offline` · `error`): hijos `data-slot="dot"` (punto de color por estado), `data-role="icon"` (`data-icon` cambia: `cloud-off` en `off`/`offline`, `cloud` en `idle`/`pending`, `sync` en `syncing`, `alert` en `error`) y `data-role="label"` (texto: Desconectada · Sincronizada · Sincronizando · Pendiente · Sin conexión · Error).
  - `#sync-last` (`<time data-numeric>`, `datetime="YYYY-MM-DDTHH:mm"`; «—» si nunca).
  - `#btn-sync-open` abre `#sheet-sync`.
- `<html data-sync>` refleja el mismo estado que `#sync-status`; sirve para decorar cualquier otro sitio (p. ej. un punto en la pestaña Ajustes) sin que el JS toque más elementos.
- `#btn-seed` («Cargar datos de ejemplo») lleva `data-state="available"` o **`data-state="locked"` + `aria-disabled="true"`** mientras la sincronización está vinculada (ya cubierto por `[aria-disabled="true"]`; el JS no deshabilita el botón, solo avisa con un toast).

| `data-state` | Significado | Mensaje en `#sync-message` |
|---|---|---|
| `off` | sin vincular (estado por defecto) | vacío |
| `idle` | sincronizado | «Sincronizado.» |
| `syncing` | petición en curso | «Sincronizando…» |
| `pending` | hay cambios locales sin subir | «Hay cambios pendientes de sincronizar.» |
| `offline` | sin red y sin cambios pendientes | «Sin conexión. Los cambios se subirán cuando vuelva la red.» |
| `error` | último intento fallido (token, permisos, repo no encontrado, repo público, conflicto, datos remotos inválidos) | texto del error, `#sync-message[data-state="error"]` |

Prioridad cuando coinciden: `syncing` > `error` > `pending` > `offline` > `idle`.

**Restricciones de la CSP** (están en `index.html` y no se pueden aflojar desde la capa visual): `default-src 'self'; connect-src 'self' https://api.github.com; img-src 'self' data:; style-src 'self'; script-src 'self'`. Consecuencias para el diseño:

- Nada de `style="..."` ni `<style>` en línea: solo hojas de `styles/*` (y `@import` relativos).
- Nada de tipografías ni imágenes remotas (Google Fonts, CDN…): fuentes e imágenes deben ir en `assets/` o como `data:` (solo imágenes). Para fuentes propias usa `@font-face` con archivos de `assets/`.
- `url()` en CSS solo hacia archivos del propio repo.
- Las custom properties de §6.2 siguen funcionando (CSSOM, no cuenta como estilo en línea).

---

## 3. Tema, tokens y asignaturas

### 3.1 Valores de `data-theme` en `<html>`

`obsidian` (por defecto, también en `:root`) · `paper` · `slate-glass` · `sand` · `nordic-moss`.
`styles/tokens.css` tiene **un bloque por tema con todos los tokens**: cambia solo valores. `paper` y `sand` son claros; los otros, oscuros (cada bloque declara `color-scheme`).

### 3.2 Tokens (propósito)

| Token | Propósito |
|---|---|
| `--bg` | fondo de la app |
| `--surface` | tarjetas, filas, tab bar |
| `--surface-elevated` | sheets, toasts, celdas seleccionadas, chips activos |
| `--text-primary` / `--text-secondary` / `--text-tertiary` | texto principal / secundario / terciario (pestañas inactivas) |
| `--border-hairline` | bordes finos |
| `--accent` | color de acento (pestaña activa, botón primario, foco, hoy) |
| `--accent-contrast` | texto sobre `--accent` |
| `--success` · `--warning` · `--danger` · `--info` | semánticos (gym completado, alerta «soon», vencido/peligro, informativo) |
| `--milestone-exam` · `--milestone-delivery` · `--milestone-work` · `--milestone-defense` | color por tipo de hito (iconos, marcadores) |
| `--subject-1` … `--subject-8` | colores de asignatura. Cualquier elemento con `data-subject="n"` recibe `--subject-color: var(--subject-n)` en `components.css` |
| `--space-1` … `--space-8` | escala de espaciado (4, 8, 12, 16, 20, 24, 32, 48 px) |
| `--radius-s` · `--radius-m` · `--radius-l` | radios |
| `--font-sans` | familia tipográfica |
| `--fs-xs` · `--fs-s` · `--fs-m` · `--fs-l` · `--fs-xl` · `--fs-2xl` | escala de tamaños |
| `--fw-regular` · `--fw-medium` · `--fw-bold` | pesos (extra, para uso libre) |
| `--tabbar-height` | altura de la tab bar **sin** safe-area (el layout suma `env(safe-area-inset-bottom)`) |
| `--hit-min` | mínimo de área táctil (44 px) |
| `--ease-out` | curva de easing |
| `--dur-fast` · `--dur-base` | duraciones (`--dur-base` ≤ 250 ms para las salidas de sheet) |
| `--blur-surface` | radio de blur para superficies de cristal (`backdrop-filter: blur(var(--blur-surface))`) |
| `--shadow-elevated` | sombra de superficies elevadas (extra) |
| `--scrim` | color del fondo atenuado tras los sheets |
| `--statusbar-scrim` | **fondo** (acepta gradiente) de `#statusbar-scrim`; ver §3.3 |

### 3.3 Aviso: barra de estado de iOS

Con `apple-mobile-web-app-status-bar-style = black-translucent` iOS pinta el **texto de la barra de estado en blanco** y el contenido se extiende bajo ella. Sobre los temas claros (`paper`, `sand`) ese texto es ilegible. `#statusbar-scrim` (altura `env(safe-area-inset-top)`, `position: fixed`, `z-index: 40`) existe para que diseño lo resuelva con `--statusbar-scrim` (p. ej. un degradado oscuro arriba en los temas claros). Los placeholders actuales: `transparent` en los oscuros y un degradado negro semitransparente en los claros.
El `<meta>` de la barra de estado **se lee al instalar** la PWA: cambiarlo exige desinstalarla y reinstalarla.

---

## 4. Iconos (`assets/icons.svg`)

Sprite de `<symbol id="icon-<nombre>" viewBox="0 0 24 24">` (el `<svg>` raíz no puede llevar `style="…"` por la CSP: se oculta con `width="0" height="0"`) con trazo `currentColor`, `fill="none"`, `stroke-width="1.5"`, redondeado. Uso generado por `js/ui/icons.js`:
`<svg class="icon" aria-hidden="true"><use href="./assets/icons.svg#icon-nombre"/></svg>` dentro de cualquier elemento `[data-icon="nombre"]`. Puedes rediseñar el contenido de cada `<symbol>` pero **mantén todos los ids**. Si añades iconos nuevos, nadie los usará hasta que el JS los pida.

IDs (55):
`tab-today`, `tab-calendar`, `tab-radar`, `tab-settings`, `add`, `close`, `check`, `chevron-left`, `chevron-right`, `chevron-up`, `chevron-down`, `external-link`, `download`, `upload`, `edit`, `trash`, `refresh`, `filter`, `link`, `gym`, `rest`, `type-theory`, `type-practice`, `type-lab`, `class`, `subject`, `exam`, `delivery`, `work`, `defense`, `status-pending`, `status-progress`, `status-done`, `clock`, `room`, `alert`, `holiday`, `cancelled`, `moved`, `subtasks`, `grade`, `weight`, `target`, `info`, `teacher`, `sample-data`, `theme`, `empty-today`, `empty-calendar`, `empty-radar`, `sync`, `cloud`, `cloud-off`, `key`.

Los iconos **dinámicos** (el JS cambia `data-icon`) son: estado de sincronización → `cloud-off|cloud|sync|alert` (`#sync-status [data-role="icon"]`); clase → `type-theory|type-practice|type-lab`; hito → `exam|delivery|work|defense`; estado → `status-pending|status-progress|status-done`; excepción → `cancelled|moved|holiday`; `#next-card [data-role="icon"]`; chips de tipo. El resto son estáticos en el HTML.
Los PNG de la PWA (`assets/icons/icon-180.png`, `icon-192.png`, `icon-512.png`) son placeholders (iOS ignora SVG en `apple-touch-icon` y en el manifest): sustitúyelos por PNG finales **del mismo tamaño y nombre**, sin transparencia en el de 180.

---

## 5. Matriz de estados vacío / lleno

| Vista | Elemento que marca el estado | Vacío | Lleno |
|---|---|---|---|
| Global | `#app[data-dataset]` | `empty` (0 asignaturas) | `filled` |
| Hoy · agenda | `#timeline[data-state]` y `#today-empty` | `empty`, `#today-empty` visible | `filled`, `#today-empty` `hidden` |
| Hoy · siguiente | `#next-card[data-state]` | `empty` (`data-kind="none"`, `empty-text` visible) | `filled` (`data-kind` = class/gym/milestone) |
| Hoy · alerta | `#alert-banner[hidden]` | `hidden` | visible con `data-state` `today|soon` |
| Hoy · festivo | `#today-holiday[hidden]` | `hidden` | visible |
| Calendario · día | `#cal-detail[data-state]` y `[data-role="empty"]` | `empty` y mensaje visible | `filled` |
| Calendario · celdas | `data-density` de cada celda | `0` | `1`–`3` |
| Entregas · lista | `#radar-list[data-state]` y `#radar-empty` | `empty`, `#radar-empty` visible | `filled` |
| Entregas · notas | `#grades-empty` | visible (sin hitos) | `hidden` (hay tarjetas) |
| Ajustes · asignaturas | `#subjects-empty` | visible | `hidden` |
| Ajustes · horario | `[data-state]` de cada `tpl-schedule-day` | `empty` (texto «Sin clases.») | `filled` |
| Ajustes · excepciones | `#exceptions-empty` | visible | `hidden` |
| Ajustes · gym | `[data-state]` de cada fila de rutina; `#gym-url-hint[data-state]` | `rest` / `unset` | `training` / `set` |
| Gym (bloque) | `[data-role="open-app"][data-state]` | `unset` (sin `href`, `aria-disabled="true"`) | `set` |

Para previsualizar vacíos: botón **Vaciar datos** (`#btn-clear`).

### Matriz de la sección de sincronización

| Situación | `html[data-sync]` | `#sync-status[data-state]` | `#sync-section` / `#sheet-sync` `data-connection` | Botones del sheet | `#btn-seed` |
|---|---|---|---|---|---|
| Sin vincular | `off` | `off` | `off` | `#btn-sync-connect`; campos editables | `available` |
| Conectado y al día | `idle` | `idle` | `on` | `#btn-sync-now`, `#btn-sync-disconnect` | `locked` |
| Sincronizando | `syncing` | `syncing` | `on` | ídem | `locked` |
| Cambios sin subir | `pending` | `pending` | `on` | ídem | `locked` |
| Sin red | `offline` | `offline` | `on` | ídem | `locked` |
| Error | `error` | `error` (+ `#sync-message[data-state="error"]`) | `on` (o `off` si falló al conectar) | ídem | `locked` si estaba vinculado |


---

## 6. Números y custom properties dinámicas

### 6.1 Elementos con `data-numeric` (aplica `font-variant-numeric: tabular-nums`)

`#today-date`, `#sim-clock [data-role="value"]`, `#next-card` → `meta` y `countdown`, `#cal-detail` → `title`, y en plantillas: `start`, `end`, `time`, `original`, `number` (día de la celda), `date`, `countdown`, `weight`, `grade`, `progress`, `accumulated`, `graded`, `remaining`, `value`. `layout.css` ya define `[data-numeric] { font-variant-numeric: tabular-nums }`.

### 6.2 Custom properties que fija el JS (`style.setProperty`)

Son lo **único** que el JS escribe en `style`.

| Propiedad | Elemento | Rango | Significado |
|---|---|---|---|
| `--progress` | `[data-role="progress"]` de `tpl-milestone-row` | `0`–`100` (entero) | % de la checklist completada |
| `--grade-pct` | `[data-role="bar"]` de `tpl-grade-card` | `0`–`100` (entero) | nota acumulada × 10 (5,9 → 59) |
| `--cal-weeks` | `#cal-grid` | `4`–`6` | filas del mes visible |

---

## 7. Cómo previsualizar

```bash
python3 -m http.server 8000        # desde la raíz del repo; módulos ES y Service Worker no funcionan en file://
# abre http://localhost:8000/
```

- **Datos de ejemplo:** Ajustes → `#btn-seed` («Cargar datos de ejemplo»). Genera datos relativos a hoy con todos los estados (8 asignaturas, excepciones, gym, 25 hitos, notas aprobada/inalcanzable/incompleta/pesos excedidos/sin peso restante). Pide confirmación si ya hay datos. Fija el cuatrimestre activo para que las 4 asignaturas «de escaparate» sean las visibles; cambia de cuatrimestre en Ajustes para ver las otras 4.
- **Estados vacíos:** Ajustes → `#btn-clear` («Vaciar datos»), con sheet de confirmación.
- **Reloj simulado:** añade `?now=YYYY-MM-DDTHH:mm` (p. ej. `http://localhost:8000/?now=2026-12-01T10:15`). El reloj queda **congelado** en ese instante (capturas estables) y aparece `#sim-clock`.
- **Estados de sincronización (solo interfaz, sin red):** añade `?sync=idle|syncing|pending|offline|error` (y `off`, el valor por defecto). Ejemplos: `http://localhost:8000/?now=2026-12-01T10:15&sync=pending` y luego Ajustes → «Configurar sincronización». La simulación fija el estado de `<html data-sync>`, `#sync-status`, `#sync-last` (con la hora simulada), `#sync-message` y los `data-connection`; los botones no hacen peticiones ni guardan nada (el sheet muestra «Simulación de interfaz…»). Funciona junto a `?now=`.
- **Ver sheets/estados sin datos:** el botón `#fab-add` abre Quick Add; toca cualquier fila para abrir su sheet; `#btn-clear` + `#btn-seed` abren `#sheet-confirm` (`data-variant="danger"`). La variante `alert` aparece al importar un backup inválido.
- **Service Worker:** usa stale-while-revalidate sobre todo lo same-origin y revalida saltándose la caché HTTP, así que tus cambios en `styles/*` y `assets/*` se ven **en la siguiente recarga** (la primera sirve lo viejo y revalida; la segunda ya es lo nuevo; si detecta cambios sale `#update-banner` con «Recargar»). En desarrollo, DevTools → Application → «Update on reload» / «Bypass for network» evita la espera.
- **Cambiar de tema:** Ajustes → chips de `#theme-options`, o desde la consola: `document.documentElement.dataset.theme = 'paper'`.

Previsualiza a 390 px de ancho (iPhone) y respeta `env(safe-area-inset-*)`.

---

## 8. Comprobación de integridad tras el relevo

Al terminar la capa visual, nada de lo que no debías tocar puede haber cambiado:

```bash
git diff --stat pre-agy -- js sw.js manifest.json index.html tests
```

Debe salir **vacío**. Además: `node --test` debe seguir pasando (incluye `tests/dom-contract.test.js`, que verifica el contrato DOM, la ausencia de emojis y las rutas relativas).
