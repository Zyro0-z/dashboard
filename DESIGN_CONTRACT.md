# DESIGN_CONTRACT.md — contrato entre ingeniería y diseño

Panel personal (PWA móvil iPhone 390×844, standalone, offline-first): agenda universitaria y personal + gimnasio.
Este documento es **la única fuente de verdad** para estilizar. Todo lo que el JS controla está aquí.
Versión de datos: **v3** (categorías de usuario, eventos, actividades recurrentes).

---

## 1. Qué puede y qué no puede tocar `agy`

| Editable (capa visual) | NO tocar |
|---|---|
| `styles/tokens.css` · `styles/layout.css` · `styles/components.css` | `js/*` (incluye `js/lib`, `js/ui`, `js/views`, `js/sync`, `js/seed.js`, `js/boot-theme.js`…) |
| `assets/icons.svg` (sprite) | `index.html` |
| `assets/icons/*.png` (iconos de la PWA: 180, 192, 512) y `assets/splash/*.png` (imágenes de arranque de iOS: mismo nombre y tamaño en píxeles) | `sw.js` · `manifest.json` · `.nojekyll` · `package.json` · `.gitignore` · `README.md` |
| Se pueden **añadir** archivos nuevos en `styles/` o `assets/` (para enlazar un CSS nuevo hace falta `@import` desde un CSS existente) | `styles/debug.css` (**sondas del diagnóstico: NO editable**) · `tests/*` · `DESIGN_CONTRACT.md` |

Reglas de oro:

1. El JS **nunca** inyecta estilos estéticos. Solo cambia atributos (`data-*`, `aria-*`, `hidden`) y las custom properties numéricas de §6.
2. El JS **no depende de la estructura del DOM** (ni hijos, ni hermanos, ni clases). Solo localiza por `id`, `data-role`, `<template>` y `name` de controles de formulario. Puedes usar pseudo-elementos, `order`, `grid`, `position`, reordenar visualmente, ocultar o decorar cualquier cosa.
3. **Nunca** cambies el significado de `[hidden]` (`display:none !important` es obligatorio) ni quites los hit-targets ≥ 44 px.
4. Los selectores de estado deben basarse en atributos (`[data-state="..."]`), no en clases: las clases (`.card`, `.chip`, `.btn`, `.segmented`…) son ganchos estáticos del HTML y el JS no las toca.
5. Cero emojis en toda la UI (texto, `aria-label`, `title`).
6. Las salidas de los sheets duran hasta **250 ms** (el JS pone `hidden` tras 250 ms): las transiciones de salida deben ser ≤ 250 ms.
7. **Los bloques `/* WIREFRAME-V2: a sustituir por agy */`** (esqueleto de la ronda anterior) **y `/* WIREFRAME-V3: a sustituir por agy */`** al final de `styles/layout.css` (aviso con acción, `#boot-error`, y lo que añada la Ronda 1) y de `styles/components.css` (hero de clase con `--subject-color`) (V3: esqueleto mínimo de la lógica nueva) son provisionales. Sustitúyelos por el diseño final **conservando las garantías de §2.9 (shell sin hueco inferior) y §2.4 (pie del sheet siempre visible)**, y conserva el comportamiento: el botón del aviso debe poder pulsarse y `#boot-error` debe quedar por encima de todo. Las reglas anteriores a esos bloques son del diseño anterior y siguen en pie.

---

## 2. Estructura del DOM y atributos

### 2.0 `<html>`, `<body>` y raíz

| Elemento | Atributos controlados por JS | Valores |
|---|---|---|
| `<html>` | `data-theme` | `obsidian` · `paper` · `slate-glass` · `sand` · `nordic-moss` |
| `<html>` | `data-sync` (estado global de la sincronización) | `off` · `idle` · `syncing` · `pending` · `offline` · `error` |
| `<body>` | `data-scroll-lock` (booleano; presente con algún sheet abierto) | presente / ausente |
| `<body>` | `data-boot-error="true"` (solo si el arranque falla) | `true` |
| `#app` (`<main>`) | `data-view` | `today` · `calendar` · `radar` · `settings` |
| `#app` | `data-dataset` | `empty` (no hay ninguna asignatura **ni** evento **ni** actividad) · `filled` |

`<head>`: `viewport` = `width=device-width, initial-scale=1, viewport-fit=cover`; `apple-mobile-web-app-capable` y `mobile-web-app-capable` = `yes`; `<meta name="referrer" content="no-referrer">`; `theme-color` igual que `theme_color` y `background_color` de `manifest.json` (`#090a0d`, el fondo del tema oscuro); `link rel="apple-touch-startup-image"` provisionales en `assets/splash/` (uno por iPhone actual, con `media` exacta, fondo oscuro + icono; **agy debe rediseñarlas respetando los tamaños en píxeles del nombre de archivo**; no van al precache). `styles/debug.css` va enlazado en `index.html` y no se importa desde otros CSS.

Estructura global (orden DOM):

```
body
├─ #shell                       (flex column, position: fixed; inset: 0)
│  ├─ #statusbar-scrim, #sim-clock, #update-banner
│  ├─ #app-scroll[data-role=scroll]   ← ÚNICA zona con scroll
│  │   └─ main#app > 4 paneles
│  ├─ nav#tabbar                 (hermana de #app-scroll; NO fija; flex: none)
│  └─ #fab-add                   (dentro de #shell)
├─ #scrim, 10 sheets (.sheet)
├─ #toast
└─ <template>…
```

Quedan prohibidos los ids antiguos `#app-shell` y las referencias a `#app` como contenedor de scroll.

### 2.1 Chrome global

| Elemento | Notas |
|---|---|
| `#statusbar-scrim` | Capa vacía bajo la barra de estado. Fondo = `var(--statusbar-scrim)`. Ver §3.3. |
| `#sim-clock` | `data-state="simulated"`, `hidden` salvo que la URL lleve `?now=`. Hijos: `[data-icon="clock"]`, `data-role="label"`, `data-role="value"` (numérico, `YYYY-MM-DD HH:mm`). |
| `#update-banner` | `hidden` salvo nueva versión. Hijos: `data-icon="refresh"`, `data-role="text"`, `data-role="reload"` (botón). |
| `#tabbar` | `role="tablist"`. 4 botones `role="tab"` `data-role="tab"` con `id="tab-today|tab-calendar|tab-radar|tab-settings"`, `data-tab="today|calendar|radar|settings"`, `aria-selected`, `tabindex` (0 el activo, -1 el resto). Hijos: `data-icon="tab-…"` y `data-role="label"` («Hoy», «Calendario», «Próximos», «Ajustes»). Los ids técnicos de la pestaña «Próximos» siguen siendo `radar`. |
| `#fab-add` | Botón `+` (Quick Add). Hijo `data-icon="add"`. `aria-label="Nuevo evento"`. |
| `#toast` | `role="status"`. `hidden` + `data-state="open|closed"` + `data-kind="info|error"`. Hijos `data-role="text"` y `<button data-role="action" hidden>` (acción del aviso: «Deshacer», «Recargar»; `hidden` si no hay). Con acción dura 6 s y debe poder pulsarse (no `pointer-events: none`); `ms: 0` lo deja fijo hasta pulsar o hasta otro aviso. |
| `#boot-error` | `role="alert"`, `hidden` salvo que el arranque falle (módulo que no carga, error de script o 8 s sin arrancar). Hijos `data-role="text"` y `data-role="reload"` (botón «Recargar»: borra la caché de la app, no los datos). Lo gestiona `js/boot-guard.js` (script clásico), independiente de `main.js`. |
| `#scrim` | `hidden` + `data-state="open|closed"`. Compartido por todos los sheets. |

### 2.2 Paneles (`role="tabpanel"`, `hidden` los inactivos)

`#panel-today`, `#panel-calendar`, `#panel-radar`, `#panel-settings` (`class="view"`; contenido en `.view-header`, `.section`, `.card`, `.notice`, `.empty`, `.list`, `.timeline`, `.chips`, `.chip`, `.segmented`, `.btn`, `.icon-btn`, `.field`, `.field-row`, `.field-label`, `.stack`, `.disclosure`, `.filters`, `.month-nav`, `.cal-weekdays`, `.cal-grid`, `.sheet-header`, `.sheet-body`, `.sheet-footer`, `.sheet-actions`).

#### Hoy (`#panel-today`)

| Elemento | Atributos JS | Valores |
|---|---|---|
| `#today-date` | texto numérico | «Martes, 1 de diciembre» |
| `#today-holiday` | `hidden` | visible solo si hoy es festivo; hijo `data-role="label"` |
| `#alert-banner` | `hidden`, `data-state` | `today` · `soon`; hijos `data-role="text"`, `data-role="go"` (→ pestaña Próximos) |
| `#next-card` | `data-state`, `data-kind`, `data-cat`, `data-emphasis`, `data-subject` | `data-state`: `filled` · `empty`. `data-kind`: `class` · `activity` · `gym` · `event` · `none`. `data-cat` (1–12) y `data-emphasis` (`high|normal`) solo con `activity` y `event` (ausentes en el resto). `data-subject` (1–8, color de la asignatura) solo con `class`: el hero debe usar `--subject-color` igual que la tarjeta de esa clase en el timeline (AG-015). Hijos: `data-role="label"`, `icon` (`data-slot="icon"`), `title`, `meta`, `countdown`, `empty-text`; `data-slot="accent"`. |
| `#timeline` (`<ol>`) | `data-state` | `filled` · `empty` |
| `#today-empty` | `hidden` | visible si no hay nada programado |

#### Calendario (`#panel-calendar`)

| Elemento | Atributos JS |
|---|---|
| `#cal-prev`, `#cal-next`, `#cal-today` | botones |
| `#cal-title` | texto «Diciembre 2026» (`aria-live`) |
| `#cal-grid` | `role="grid"`; `--cal-weeks` = 4, 5 o 6. Filas de `tpl-cal-week`, celdas de `tpl-cal-day`. |
| `#cal-detail` | `data-state`: `filled` · `empty`. Hijos: `title` (num.), `holiday` (`hidden`), `list` (`<ol>` igual que `#timeline`), `empty`. |

**Celda de día** (`tpl-cal-day`): `data-date`, `data-density` (`0` ninguno · `1` · `2` 2–3 · `3` 4 o más; cuenta clases, actividades, gym y eventos; las canceladas y el festivo no cuentan), `data-state="today"`, `data-outside="true"`, `data-holiday="true"`, `aria-selected`, `aria-label`. Hijos `number` y `markers`.

**Marcador** (`tpl-marker`, `data-role="marker"`; sin texto): `data-kind` = `class` · `activity` · `gym` · `event`; `data-cat` (1–12) solo en `activity` y `event`. Máximo un `class` y un `gym` por día; uno por categoría para `activity` y `event`. Orden: class, activity, gym, event.

#### Próximos / Radar (`#panel-radar`)

| Elemento | Atributos JS |
|---|---|
| `#radar-filters-category`, `#radar-filters-subject` | filas de chips (`data-scroll`: una sola línea con scroll horizontal) |
| `#radar-list` (`<ol>`) | `data-state`: `filled` · `empty` |
| `#radar-more` (`<button>`) | `hidden` salvo que haya eventos fuera de la ventana (vencidos y de ±60 días se ven siempre); `data-role="label"`: «Ver todos (N más)». Al pulsarlo se muestran todos hasta recargar |
| `#radar-empty` | `hidden`; `data-role="text"`: «Sin eventos» / «Sin resultados» |
| `#grades-section` | **`hidden` salvo que exista algún evento de categoría con nota y asignatura**; `data-state`: `open` · `closed` |
| `#grades-toggle` | `aria-expanded`, `aria-controls="grades-panel"` |
| `#grades-panel` / `#grades-list` | `hidden` plegado / `tpl-grade-card` |

**Chip de filtro** (`tpl-chip`): `aria-pressed`, `data-value`, `data-group` = `filterCategories` · `filterSubjects`; los de categoría llevan `data-cat` y `data-emphasis`, los de asignatura `data-subject`.

**Fila de evento** (`tpl-event-row`, `<li>`):

| Atributo | Valores |
|---|---|
| `data-urgency` | `overdue` · `today` · `soon` (≤ 48 h) · `week` (≤ 7 d) · `later` · `done` |
| `data-cat` | `1`…`12` (color de la categoría) |
| `data-emphasis` | `high` · `normal` |
| `data-status` | `pending` · `progress` · `done` |
| `data-subject` | `1`…`8`; ausente si el evento no tiene asignatura |

Hijos (`data-role`): `open` (botón), `icon` (`data-icon` = icono de la categoría), `title`, `subject` (siglas; `hidden` sin asignatura), `type` (nombre de la categoría), `date` (num.), `time` (num., `hidden` sin hora), `countdown` (num.), `weight` (num.; solo categoría con nota), `grade` (num.), `progress` (num., `--progress`), y **hermano** de `open`: `status-btn` con `status-icon` y `status-label`.

**Tarjeta de notas** (`tpl-grade-card`): `data-state` `ok|overweight|no-remaining`, `data-plan` `complete|incomplete`, `data-subject`. Objetivo (`tpl-grade-target`): `data-target`, `data-state` `achieved|reachable|impossible`.
La calculadora **solo** usa eventos de categoría con nota (`graded`) y asignatura; el resto de eventos no aparece en ella.

#### Ajustes (`#panel-settings`) — inicio y subpáginas

```
#settings[data-subview="home|subjects|schedule|exceptions|categories|periods|templates|gym|appearance|grades|sync|archive|trash|data|diagnostics"]
├─ header[data-role=settings-header] > #settings-back (hidden en home) + h1#settings-title
└─ [data-role=settings-page][data-page=…][hidden]   (15 páginas; solo una sin hidden; el orden del HTML es el de `SUBVIEWS` en `settings.js`, y un test lo exige)
```

- `#settings-title` toma el nombre de la página: Ajustes · Asignaturas · Horario · Excepciones · Categorías · Exámenes · Plantillas · Gimnasio · Apariencia · Notas · Sincronización · Archivo · Papelera · Datos · Diagnóstico.
- Tocar la pestaña **Ajustes** estando en una subpágina vuelve a `home`. Al cambiar de pestaña, la subpágina abierta se recuerda (solo durante la sesión).
- **Inicio (`data-page="home"`)**: 3 grupos `[data-role="group"]` con filas `[data-role="row"][data-target="<subview>"]`, cada una con `data-slot="icon" | "label" | "value" | "chevron"` (el valor es el resumen: «8», «20 + 2», «7 · 9»…).
- **Fila agrupada genérica**: `[data-role="group"] > [data-role="row"]` con `data-slot="label"` y `data-slot="value"`. El valor puede ser texto, un `<input>`, un `segmented` o un `status-chip`.

| Subpágina | Contenido |
|---|---|
| `subjects` | `#term-options` (segmentado), `#subjects-list` / `#subjects-empty`, `#btn-add-subject` |
| `schedule` | `#schedule-editor` (7 `tpl-schedule-day`: clases `tpl-block-row` + actividades `tpl-activity-row`), `#btn-add-block`, `#btn-add-activity` |
| `exceptions` | `#exceptions-list` / `#exceptions-empty`, `#btn-add-exception` |
| `categories` | `#categories-list` / `#categories-empty`, `#btn-add-category` |
| `gym` | `#gym-summary[data-state=empty|filled]` (ver §2.10), `#gym-routine` (7 `tpl-gym-day`, con `role="switch"`), `#gym-url` (`aria-invalid`), `#gym-url-hint[data-state=set|unset|invalid]` |
| `appearance` | `#theme-options` (chips `data-group="theme"`) |
| `grades` | `#target-a`, `#target-b` (objetivos de la calculadora) |
| `sync` | `#sync-section[data-connection]` (ver §2.8), `#btn-sync-open` |
| `data` | `#btn-export-ics`, `#btn-import-ics`, `#input-import-ics` (`hidden`), `#btn-add-holidays`, `#backup-days` y `#alarm-options` (chips), `#btn-export-backup`, `#btn-import-backup`, `#input-import-file` (`hidden`), `#btn-export-premigration` (`hidden` salvo que quede una copia previa a una migración), `#btn-seed`, `#btn-clear`; además `#storage-state` (`data-state`: `persisted` · `best-effort` · `unknown`; texto «Protegido» / «Sin proteger» / «Desconocido») y `#last-backup` (`data-state`: `ok` · `old` (más de `backupDays` días; 0 = nunca `old`) · `none`; texto = fecha o «Nunca») dentro de `[data-role="data-status"]` |
| `periods` | `#periods-list` (`tpl-period-row`) / `#periods-empty`, `#btn-add-period` |
| `templates` | `#templates-list` (`tpl-template-row`) / `#templates-empty` |
| `archive` | `#archive-list` (`tpl-archive-row`) / `#archive-empty`, `#btn-add-archive` |
| `trash` | `#trash-list` (`tpl-trash-row`) / `#trash-empty`, `#btn-empty-trash` |
| `diagnostics` | `#btn-debug`, `[data-role="debug"]` > `[data-role="debug-list"]` (`<dl>` de `tpl-debug-row`), `[data-role="probes"]` (sondas; ver §2.9) |

Filas:
- `tpl-subject-row`: `data-subject` 1–8, `data-term`. Hijos `open`, `name`, `code`, `term`, `teacher`; slots `swatch`, `title`, `subtitle`, `meta`, `chevron`.
- `tpl-schedule-day`: `data-weekday` 1–7, `data-state` `filled|empty`. Hijos `title`, `list`, `empty`.
- `tpl-block-row`: `data-subject`, `data-type` `theory|practice|lab`. Hijos `open`, `start`, `end`, `title`, `type`, `room`.
- `tpl-activity-row`: `data-cat`, `data-emphasis`. Hijos `open`, `icon`, `start`, `end`, `title`, `type` (nombre de categoría), `room`.
- `tpl-exception-row`: `data-kind` `cancel|move|holiday`, `data-past="true"`. Hijos `open`, `icon`, `date`, `kind`, `detail`.
- `tpl-category-row`: `data-cat`, `data-emphasis`, `data-graded` (`true|false`). Hijos `open`, `icon`, `name`, `summary` («Alta · Con nota · 3», el último número = elementos que la usan), `badge`; slots `accent`, `icon`, `title`, `meta`, `badge`, `chevron`.
- `tpl-gym-day`: `data-weekday`, `data-state` `rest|training|invalid`. Hijos `day`, `name`, `time`, `training` (`role="switch"`, etiqueta «Entreno»; `aria-checked="true"` = día de entreno, `false` = descanso; el dato guardado sigue siendo `rest`, lo contrario).

### 2.3 Timeline (Hoy y detalle del Calendario)

`<ol>` con `<li>` de `tpl-timeline-item` (tres tipos), `tpl-gym-block` y `tpl-now`. Todos llevan `data-phase` y `data-state`.

**Elemento** (`tpl-timeline-item`, `<li>`):

| Atributo | Clase (`data-kind="class"`) | Actividad (`activity`) | Evento (`event`) |
|---|---|---|---|
| `data-state` | `past` · `current` · `upcoming` · `cancelled` · `moved` · `holiday` | igual que clase | `past` · `upcoming` · `done` |
| `data-phase` | `past` · `current` · `upcoming` | igual | `past` · `upcoming` |
| `data-type` | `theory` · `practice` · `lab` | — | — |
| `data-subject` | 1–8 | — | 1–8 si tiene asignatura |
| `data-cat` + `data-emphasis` | — | 1–12 + `high|normal` | 1–12 + `high|normal` |
| `data-status` | — | — | `pending` · `progress` · `done` |
| `data-allday` | — | — | `true` si no tiene hora (se ordena al principio del día) |

Hijos (`data-role`): `open`, `icon`, `start`, `end`, `allday`, `title`, `subject`, `type`, `room`, `badge`, `original`, `progress`. Slots: `rail`, `accent`, `icon`, `time`, `title`, `subtitle`, `meta`, `badge`, `progress`, `chevron`.
- Clase: `type` = Teoría/Prácticas/Laboratorio; `badge` = «Cancelada» · «Cambiada» · «Festivo» (`hidden` si normal).
- Actividad: `type` = nombre de la categoría; `subject` `hidden`; mismos `badge`/`original` que la clase (admite excepciones cancelar/mover).
- Evento: `type` = nombre de la categoría; `room` = lugar; `badge` = estado (Pendiente / En curso / Hecho); `end` visible solo con hora de fin; `progress` = «2/5» con `--progress`.

**Gimnasio** (`tpl-gym-block`, `data-kind="gym"`): `data-state` `past|current|upcoming|done`; hijos `icon`, `start`, `title`, `badge`, `toggle` (`aria-pressed`; texto «Marcar hecho» / «Hecho»), `open-app` (`data-state="set"` con `href`, o `unset` con `aria-disabled="true"`).
**Separador de hora actual** (`tpl-now`, `<li role="separator">`): hijos `data-slot="line"` y `time`.

### 2.4 Sheets (patrón único)

`<section class="sheet" role="dialog" aria-modal="true" hidden data-state="closed">` + `#scrim`.

**Zonas obligatorias en todos los sheets** (en este orden): `[data-slot="grabber"]`, `[data-role="sheet-header"]` (título + cerrar), `[data-role="sheet-body"]` (**única zona con scroll**; en los formularios es el propio `<form>`), `[data-role="sheet-footer"]` (**siempre visible, nunca dentro del scroll**: error `<p data-role="error" role="alert">` + `.sheet-actions`). Los botones de enviar están en el pie con `type="submit" form="form-…"`.

Los campos con error de validación llevan `aria-invalid="true"` (también los grupos de chips por su `id`) junto al mensaje de `[data-role="error"]`; se quita al editar el campo. Tocar fuera (scrim) o pulsar Escape en un formulario **con cambios** pide confirmación en `#sheet-confirm` («Descartar cambios» con «Seguir editando» / «Descartar»); sin cambios cierra. Borrar un registro no pide confirmación (se ofrece «Deshacer» en el aviso) salvo asignaturas, categorías en uso y operaciones masivas.

Ciclo: **abrir** = se quita `hidden`, `data-state="closed"` un frame y luego `data-state="open"`; **cerrar** = `data-state="closed"` y, a los 250 ms, `hidden`. Escape y el scrim cierran el sheet superior. `#sheet-confirm` y `#sheet-reassign` se apilan sobre otros sheets.

**Teclado de iOS**: `js/ui/viewport.js` mantiene sobre `<html>` las custom properties `--vv-height` y `--vv-offset` (px, numéricas; de `visualViewport`) y pone `data-state="keyboard"` en el sheet abierto mientras el teclado está visible. **`keyboard` sustituye a `open`**: el CSS debe tratarlo como `open` (posición visible) y además ajustar `bottom: calc(var(--vv-offset) * 1px)` y `max-height` con `--vv-height` para que el pie quede sobre el teclado.

**Formularios sin scroll a 390×844 y 375×667** (verificado): lo esencial arriba; lo secundario bajo un único disclosure `[data-role="more"]` (`aria-expanded`) que revela `[data-role="more-panel"]` (`hidden`); dos campos por fila (`.field-row`); chips/segmentados en lugar de selects largos; sin textos de ayuda. «Más» siempre se abre plegado. Con «Más» abierto el cuerpo puede hacer scroll, pero el pie sigue visible.

| Sheet | Contenido |
|---|---|
| `#sheet-quickadd` (`#form-quickadd`) | `title` (`data-autofocus`); `#qa-categories` (chips con `data-cat`, una fila con scroll horizontal); `[data-role="subject-field"]` (`hidden` salvo categoría con nota) con `#qa-subjects`; chips `data-group="shortcut"` (`today|tomorrow|next-monday|week|other`) + `date` (`hidden` salvo «Otra»); `time-control` (`[data-role="time-switch"]` `role="switch"` + `time` desactivado si el interruptor está apagado) |
| `#sheet-event` (`#form-event`) | `title`; `#ev-categories`; `date` + `time-control`; segmentado `data-group="status"`; «Más»: `endTime`, `place`, `notes`, `[data-role="graded-fields"]` (`hidden` salvo categoría con nota: `#ev-subjects`, `weight`, `grade`), checklist (`data-role="checklist"`, `checklist-new`, `checklist-add`). `#event-title`: «Evento». |
| `#sheet-subject` (`#form-subject`) | `name` + `code`; chips `data-group="color"` (`data-subject` 1–8, `swatch`); segmentado `term`; «Más»: `teacher`, `notes`. |
| `#sheet-block` (`#form-block`) | `#blk-subjects`; segmentado `weekday` (1–7, L M X J V S D); `start` + `end`; segmentado `type`; `room`. |
| `#sheet-activity` (`#form-activity`) | `title`; `#act-categories`; chips multi-selección `#act-days` (`data-group="weekdays"`); `start` + `end`; `room`. |
| `#sheet-exception` (`#form-exception`) | segmentado `kind` (`cancel|move|holiday`); `date`; `[data-role="target-field"]` con `#exc-targets` (clases y actividades de ese día); `[data-role="move-fields"]` (`start`, `end`, `room`); `[data-role="label-field"]` (`label`). Se alternan por `hidden` según el tipo. |
| `#sheet-category` (`#form-category`) | `name`; `#cat-colors` (12, `data-cat`); `#cat-icons` (24 `icon-cat-*`); segmentado `emphasis` (`normal|high`); `[data-role="graded-switch"]` (`role="switch"`). |
| `#sheet-reassign` | `[data-role="message"]`, `#reassign-categories` (chips), `cancel`, `confirm`. Se abre al borrar una categoría en uso. |
| `#sheet-confirm` | `data-variant`: `default` · `danger` · `alert`. Hijos `title`, `close`, `message`, `details` (`<ul>`, `hidden` si vacío), `cancel` (`hidden` en `alert`), `confirm`. |
| `#sheet-sync` (`#form-sync`) | `data-connection` `off|on`. `#sync-owner` + `#sync-repo`, `#sync-token` (`type="password"`, `autocomplete="off"`). `#btn-sync-connect`, `#btn-sync-now`, `#btn-sync-disconnect` (alternados por `hidden`). `#sync-message` (`data-state` `info|error`). |

Todos los botones de cierre llevan `data-role="close"`; `delete` está `hidden` al crear.

**Controles semánticos**: segmentados = `.segmented[role="radiogroup"]` con botones `role="radio"` + `aria-checked` (selección única; `data-group`, `data-value`). Interruptores = `<button role="switch" aria-checked>`. Chips multi/único = `aria-pressed`. Todos con `data-role="chip"` salvo el interruptor.

### 2.5 Plantillas (`<template>`)

Cada una con **un** elemento raíz `data-role="root"` (la de marcador usa `data-role="marker"`):
`tpl-timeline-item`, `tpl-gym-block`, `tpl-now`, `tpl-cal-week`, `tpl-cal-day`, `tpl-marker`, `tpl-event-row`, `tpl-chip`, `tpl-grade-card`, `tpl-grade-target`, `tpl-subject-row`, `tpl-schedule-day`, `tpl-block-row`, `tpl-activity-row`, `tpl-exception-row`, `tpl-category-row`, `tpl-gym-day`, `tpl-checklist-edit-item`, `tpl-debug-row`, y las de la Ronda 2: `tpl-trash-row`, `tpl-template-row`, `tpl-period-row`, `tpl-archive-row`, `tpl-archive-count`, `tpl-ics-count`, `tpl-ics-map`, `tpl-gym-week-day`, `tpl-search-row`, `tpl-search-part` (ver §2.10), y las de la Ronda 3: `tpl-shortcut-row`, `tpl-week-hour`, `tpl-week-day`, `tpl-week-block`, `tpl-attendance-card` (ver §2.11).

### 2.6 `data-slot` (puntos de decoración / semántica visual)

Disponibles en tarjetas y filas: **`icon`, `title`, `subtitle`, `meta`, `badge`, `accent`, `chevron`, `progress`, `time`, `countdown`**. Además:

| Slot | Dónde | Pensado para |
|---|---|---|
| `rail` | `tpl-timeline-item`, `tpl-gym-block` | línea vertical |
| `accent` | timeline, gym, `#next-card`, `tpl-event-row`, `tpl-category-row`, `tpl-grade-card`, `#sync-section` | barra de color (`--cat-color` / `--subject-color`) |
| `line` | `tpl-now` | línea de la hora actual |
| `swatch` | filas de asignatura y bloque, chips de color | muestra de color |
| `dot` | `#sync-status` | punto de estado |
| `grabber` | los 15 sheets | tirador |
| `label` / `value` | filas agrupadas, `tpl-debug-row`, `tpl-gym-day` | pares etiqueta/valor |
| `chevron` | filas que abren una pantalla | flecha (en timeline y «Próximos» el wireframe la oculta) |

Los slots vacíos y decorativos son `aria-hidden`. En el wireframe algunos están `display:none`.

### 2.7 Contenido que el JS escribe como texto

Español, sin emojis: días y meses, estados, cuentas atrás, avisos de nota, mensajes de error y toasts. Los decimales usan coma. La lista final de textos está en §9.

### 2.8 Sincronización (Ajustes → Sincronización)

- `#sync-section` (`data-connection` `off|on`) con `#sync-status` (`role="status"`, `data-state` `off|idle|syncing|pending|offline|error`; hijos `data-slot="dot"`, `data-role="icon"` (`cloud-off` en off/offline, `cloud` en idle/pending, `sync` en syncing, `alert` en error) y `data-role="label"`), `#sync-last` (`<time data-numeric>`) y `#btn-sync-open`.
- `<html data-sync>` refleja el mismo estado. La fila «Sincronización» del inicio de Ajustes muestra su resumen (No · Sí · Sincronizando · Pendiente · Sin conexión · Error).
- `#btn-seed` lleva `data-state="available"` o `data-state="locked"` + `aria-disabled="true"` con la sincronización vinculada.
- **Guardia de versión**: si la nube tiene un `schemaVersion` mayor que el de la app, la sincronización se detiene sin escribir nada: `data-state="error"` y mensaje «Actualiza la app.» Un cliente v3 migra una nube v2 en su primera escritura (los dispositivos v2 dejarán de poder sincronizar: hay que actualizar ambos).

| `data-state` | Significado | Mensaje |
|---|---|---|
| `off` | sin vincular | vacío |
| `idle` | sincronizado | «Sincronizado.» |
| `syncing` | petición en curso | «Sincronizando…» |
| `pending` | cambios locales sin subir | «Hay cambios pendientes de sincronizar.» |
| `offline` | sin red | «Sin conexión. Los cambios se subirán cuando vuelva la red.» |
| `error` | último intento fallido (token, permisos, repo, conflicto, datos remotos, **versión**, límite de GitHub con «Reintento en N min») | texto del error |

En `idle` el mensaje pasa a «Sincronizado. N registro(s) ignorado(s).» si la nube contiene registros inválidos (se apartan y se conservan en la nube; no bloquean). Las subidas automáticas se agrupan (30 s tras la última edición, máx. 1/min; inmediatas al salir de la app o con el botón), así que `pending` puede durar hasta ~1 min.

Prioridad: `syncing` > `error` > `pending` > `offline` > `idle`.

**CSP** (en `index.html`, no se puede aflojar): `default-src 'self'; connect-src 'self' https://api.github.com; img-src 'self' data:; style-src 'self'; script-src 'self'`. Sin `style="…"` ni `<style>`, sin fuentes/imágenes remotas (solo `assets/` o `data:` para imágenes), `url()` solo a archivos del repo.

### 2.9 Shell y Diagnóstico (bug del hueco inferior)

Garantías que debe cumplir cualquier diseño:

```css
html, body { height: 100%; }
#shell      { position: fixed; inset: 0; display: flex; flex-direction: column; overflow: hidden; }
#app-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
#app        { overflow: visible; flex: none; }          /* no es contenedor de scroll */
#tabbar     { position: relative; flex: none; padding-bottom: env(safe-area-inset-bottom); }
#fab-add    { position: absolute; }                    /* dentro de #shell */
body[data-scroll-lock] #app-scroll { overflow: hidden; }
```

La barra de pestañas **no** es `position: fixed` ni se compensa con `padding-bottom` de `#app`: así no puede quedar ningún hueco bajo ella aunque el alto de la ventana cambie (iOS standalone, barra de Safari…).

**Diagnóstico** (Ajustes → Diagnóstico): `#btn-debug` mide y rellena `[data-role="debug-list"]` con `tpl-debug-row` (`key` / `val`): `innerWidth × innerHeight`, `visualViewport`, `screen`, `100vh/svh/lvh/dvh` (por sondas), `env(safe-area-inset-top/bottom)` (por sondas), `navigator.standalone`, `display-mode: standalone`, `bottom` de `#shell`, `#app-scroll`, `#tabbar` y el hueco bajo `#tabbar` (debe ser 0). Las sondas (`[data-probe="vh|svh|lvh|dvh|safe-top|safe-bottom"]`) y su CSS viven en `styles/debug.css`, **no editable**: no ocultes ni cambies `[data-role="probes"]` salvo con `visibility`/posición fuera de pantalla ya definidos allí.

---

### 2.10 Ronda 2 (esquema v4): funciones nuevas y su contrato

Todo el DOM de esta ronda sigue las reglas de siempre: el JS solo usa `id`, `data-role`, plantillas, `data-*`, `aria-*` y `hidden`; ningún estilo en línea salvo custom properties. El CSS de esta ronda es un esqueleto en el bloque `/* WIREFRAME-V3: a sustituir por agy */` de `styles/components.css` (y de `layout.css` donde haga falta): se reemplaza entero.

**Sheets nuevos** (mismas zonas obligatorias que §2.4: grabber, cabecera, cuerpo, pie con error + acciones):

| Sheet | Contenido |
|---|---|
| `#sheet-ics` (`data-result`: `ready` · `empty`) | `[data-role=ics-name]`, `[data-role=ics-counts]` (`<dl>` de `tpl-ics-count`), `[data-role=ics-mapping-field]` > `[data-role=ics-mapping]` (`tpl-ics-map`), `[data-role=ics-invalid]`, `cancel`, `confirm`. Se usa `data-result` y no `data-state` porque `openSheet` ya escribe `data-state`. |
| `#sheet-holidays` | `#hol-years` (chips), chips multi `data-group="holidayScope"` (`national|region|local`), `<dl data-role=holiday-summary>` con `holiday-new` y `holiday-existing`, `cancel`, `confirm`. |
| `#sheet-period` (`#form-period`) | `name`, `#per-terms` (chips), `start`, `end`; pie con `delete` (oculto al crear) y `submit`. |
| `#sheet-archive` | segmentado `data-group="archiveScope"` (`term|before`), `[data-role=archive-term-field]` con `#arc-terms`, `[data-role=archive-before-field]` con `#arc-cutoffs`, `[data-role=archive-counts]` (`tpl-archive-count`), `[data-role=archive-label]`, `cancel`, `confirm`. |
| `#sheet-search` (`data-result`: `idle` · `results` · `empty`) | `[data-role=search-field]` con `#search-input` (`type=search`) y `[data-role=clear]`; `[data-role=search-count]`; `#search-results` (`tpl-search-row`); `[data-role=search-empty]`; `cancel`. Cada resultado abre el editor correspondiente ENCIMA (apilado); al cerrarlo se vuelve a la búsqueda. |

**Campos nuevos del evento** (`#sheet-event`, `#sheet-quickadd`):

- `#sheet-quickadd`: chip `data-group="shortcut"` `data-value="none"` («Sin fecha»: sin fecha ni hora, el evento va a la bandeja) y `[data-role=template-field]` (`hidden` sin plantillas) con `#qa-templates`.
- `#sheet-event`: `[data-role=undated-field]` con el interruptor `[data-role=undated-switch]`; `[data-role=dated-fields]` (fecha y hora, ocultos si no tiene fecha); en «Más», `[data-role=dated-more]` con `endDate` (varios días / nocturno), `[data-role=repeat-field]` (segmentado `data-group="repeat"`: `none|weekly|monthly|yearly`), `[data-role=repeat-options]` (`repeatEvery`, `repeatUntil`; `hidden` si no repite) y `[data-role=occurrence]` (`hidden` salvo que se abra una ocurrencia de un evento recurrente) con `occ-skip` («Saltar»), `occ-done` («Hecha») y `occ-move` («Mover»). Botones del pie, visibles solo al editar: `add-calendar` («Calendario», solo con fecha), `duplicate`, `save-template`.

**Marcas y controles nuevos en las vistas** (`span`, `repeat`, `attend` y `streak` son de los elementos de `tpl-timeline-item` / `tpl-gym-block`, es decir de Hoy y del detalle del Calendario):

- `data-span` en la raíz del elemento de día: `start` · `middle` · `end` (evento de varios días); ausente si es de un día. `[data-role=span-count]` muestra «2/3» (`hidden` si no es de varios días).
- `[data-role=repeat-mark]` (`data-icon="refresh"`, `hidden`) y `data-repeat="yes"` en la raíz: ocurrencia de un evento recurrente.
- `[data-role=attend]` en las clases: `hidden` si la clase está cancelada, en festivo o aún no ha empezado. `data-attendance`: `none` · `yes` · `no` (ciclo al tocar: sin marcar → «Asistí» → «Falté» → sin marcar); `aria-pressed` = `true` salvo en `none`. Su etiqueta está en `[data-role=attend-label]`.
- `tpl-gym-block`: `[data-role=streak]` (`data-slot="streak"`, `data-numeric`): racha actual, solo hoy y si es mayor que 0.
- `#radar-scope` (segmentado `data-group="radarScope"`: `dated` · `inbox`): «Fechas» / «Sin fecha»; `[data-role=inbox-count]` (`data-slot="badge"`) dentro del segundo, `hidden` con 0.
- `#today-period` y `[data-role=period]` del detalle del Calendario (`.notice[data-state=period]`, `hidden`): periodo de exámenes en curso.
- `#backup-banner` (`.notice[data-state=backup]`, `hidden`; `role` de texto `text`, botones `export` y `dismiss`): aviso de copia en Hoy. Se muestra si hay datos, `backupDays` > 0 y hace más de ese número de días de la última exportación (o nunca); «Luego» lo oculta el resto del día.
- `#btn-search` (`.icon-btn`, en la cabecera de Hoy): abre `#sheet-search`.

**Filas nuevas (plantillas con raíz `data-role="root"`):**

- `tpl-trash-row`: `data-kind` = nombre del almacén (`events|subjects|blocks|activities|exceptions|categories|templates|examPeriods`), `data-cat`, `data-subject`. Hijos `icon`, `title`, `kind`, `date`, `count` (`hidden` si es una sola pieza; número de elementos en cascada), `restore`.
- `tpl-template-row`: `data-cat`. Hijos `icon`, `title`, `summary`, `remove`.
- `tpl-period-row`: `data-state` `past|active|upcoming`, `data-term`. Hijos `open`, `title`, `term`, `range`.
- `tpl-archive-row`: `data-scope` `term|before`, `data-content` `local|cloud` (dónde está el contenido en este dispositivo). Hijos `title`, `summary`, `size`, `restore`, `remove`.
- `tpl-archive-count`, `tpl-ics-count`: `dl` > `div[data-role=root][data-kind]` con `dt[data-role=label]` y `dd[data-role=value]`. `data-kind` del archivo: `subjects|blocks|exceptions|events|gymLog|attendance|examPeriods`; del `.ics`: `events|duplicates|cancelled|invalid|recurring|multi|allday|exceptions|converted|truncated|expanded|unsupported`.
- `tpl-ics-map`: `data-matched` (`yes|no`); hijos `name`, `count`, `target` (`<select>`).
- `tpl-gym-week-day` (resumen del gimnasio): `data-state` `rest|pending|done|missed`, `data-today="yes"`; hijo `label` (inicial del día).
- `tpl-search-row`: `data-kind` `event|class|activity|subject`, `data-cat`, `data-emphasis`; un único botón `open` con `icon`, `title`, `meta`, `date` y `chevron`. `title` se compone de `tpl-search-part` (`data-mark` `yes|no`): lo marcado es lo que coincide con la consulta (se pinta como resaltado; el texto nunca se inserta como HTML).
- `#gym-summary` (`dl`, `data-state` `empty|filled`): `div[data-kind=week|streak|best]` con `dd` `gym-week` («2/3»), `gym-streak`, `gym-best`, y `ol[data-role=gym-week-days]` con 7 `tpl-gym-week-day`.

Contenido que escribe el JS en la ronda 2 (todo en español, sin emojis): «Asistí», «Falté», «Asistencia», «Sin copia» / «Sin copia hace N d», «Sin fecha», «Hecha», «Saltar», «Mover», «Calendario», «Duplicar», «Plantilla», «Copia previa», «Archivar», «Restaurar», «Papelera», «Buscar», «Sin resultados», «Racha», «Semana», «Mejor», «En curso» (evento de varios días ya empezado).

### 2.11 Ronda 3 (interfaz): escritorio, gestos, temas, onboarding, KPIs, gráficas, vacíos y formas

Mismas reglas de siempre: el JS solo usa `id`, `data-role`, plantillas, `data-*`, `aria-*` y `hidden`; solo escribe `style` por custom properties (`--pull`, `--swipe-x`, `--drag-y`, `--pct`, `--start`, `--span`, `--lane`, `--lanes`, `--grid-minutes`; ver §6.2). El CSS de la ronda es un esqueleto en bloques `/* WIREFRAME-V3: a sustituir por agy (ronda 3 · bloque N: …) */` al final de `styles/layout.css` (bloques 1, 3 a 11); agy los sustituye por el diseño final.

**Adaptable (bloque 1).** `#shell[data-layout="compact|regular"]` (`regular` ≥ 960 px) y `<html data-pointer="fine|coarse">`. En `regular` la barra de pestañas pasa a columna lateral, `#detail-pane` (380 px) muestra el detalle del día a la derecha y `#cal-detail` se oculta; `#panel-today`, `#panel-calendar`, `#panel-radar` son las secciones de cada pestaña. En `fine` los botones de acción de las filas se ven al pasar el ratón.

**Atajos (bloque 2).** `#sheet-shortcuts` (abre con `?`; botón `#btn-shortcuts` en Ajustes → Datos), lista `#shortcuts-list` con `tpl-shortcut-row` (`data-group="general|navegacion|calendario"`, `data-role="keys"` con una tecla por hijo, `data-role="label"`). Teclas: `n` nuevo, `/` buscar, `?` atajos, `Esc` cerrar, `t` hoy, `1`–`4` pestañas, flechas día/semana, `Re Pág`/`Av Pág` mes o semana, `m`/`w` vista. No actúan con un sheet abierto ni con el foco en un campo.

**Semana y agenda (bloque 3).** `#cal-view` (`role="radiogroup"`, chips `data-group="calview"`, `data-value="month|week"`), `#month-view` (el mes de siempre) y `#week-view` (`#week-days` con `tpl-week-day`, `#week-hours` con `tpl-week-hour`). `tpl-week-day`: `data-date`, `data-state="today|"`, `data-selected`, `data-holiday`, `data-count`; hijos `day-head` (botón), `holiday`, `allday` (`<ol>`), `slots` (`<ol>`), `now`. `tpl-week-block`: `data-kind="class|activity|gym|event"` más `data-cat`, `data-emphasis`, `data-subject`, `data-status`, `data-allday`; posición por `--start`, `--span` (minutos), `--lane`, `--lanes`. `#week-days[--grid-minutes]`. En compacto la semana es una agenda vertical por días; en `regular`, una rejilla de horas.

**Gestos (bloque 4).** Filas deslizables (`tpl-timeline-item`, `tpl-event-row`): `[data-swipe]` = `none|complete|delete`, `data-swiping="true"` durante el gesto, `--swipe-x` (px), botones `[data-role="swipe-actions"]` con `swipe-done` y `swipe-delete` (cada uno con `*-label`). Solo táctil/lápiz; con ratón están los botones. Sheets: se arrastran desde `[data-slot="grabber"]` y la cabecera; `data-dragging="true"` y `--drag-y` (px). Equivalentes accesibles siempre disponibles (botón cerrar, scrim, Escape).

**Tirar para sincronizar (bloque 5).** `#pull-sync` (primer hijo de `#app-scroll`): `data-state="idle|pulling|ready|syncing"`, `--pull` (px), `hidden` en reposo; hijos `[data-slot="indicator"]` > `data-role="icon"` y `data-role="label"`. Solo táctil y con la sincronización conectada. Nuevo estado de sync `conflict` en `html[data-sync]`, `#sync-status[data-state]` y la fila de Sincronización (otra instalación escribió a la vez; la app conserva lo más reciente por elemento y avisa).

**Tema Auto, acento y densidad (bloque 6).** `<html>` lleva `data-theme` (`obsidian|paper|slate-glass|sand|nordic-moss`, resuelto), `data-accent` (`theme|azure|teal|green|amber|coral|rose|violet`) y `data-density-mode` (`comfortable|compact`). Ajustes → Apariencia: `#theme-options` (chips `data-group="theme"`, incluye `data-value="auto"`), `#theme-auto` con `#theme-auto-dark` y `#theme-auto-light` (chips `data-group="theme-dark|theme-light"`, visibles solo con Auto), `#accent-options` (`data-group="accent"`), `#density-options` (`data-group="density"`, `data-value="comfortable|compact"`). `<meta id="meta-theme-color">` lo actualiza el JS. Valores por dispositivo (no se sincronizan).

**Onboarding (bloque 7).** `#sheet-onboarding[data-step="1|2|3"]`, `#onboarding-title`; pasos `<div data-role="step">` (uno visible), puntos `[data-role="dot"]`, `#onboarding-term` (chips `data-group="onboarding-term"`, `data-value="Q1|Q2"`), `#btn-onboarding-create`, `#btn-onboarding-seed` (datos de ejemplo), `data-role="skip"`/`back`/`next`. Cerrar = saltar. Se muestra una vez por dispositivo.

**Hoy: KPIs y semana de gimnasio (bloque 8).** `#kpi-strip` con tres `[data-role="kpi"]` (`data-kpi="events|important|gym"`, `data-state="empty|filled"`; `important` además `data-cat`, `data-emphasis` y botón `data-role="open"`), cada uno con `data-slot="icon|value|label"`. `#gym-week` (`data-state="empty|filled"`, `hidden` sin rutina): `gym-week-count`, `gym-week-days` con `tpl-gym-week-day` (`data-state="done|pending|rest|missed"`, `data-today`).

**Notas y estadísticas (bloque 9).** SVG generado por JS, sin colores ni estilos en línea; cada pieza lleva `data-part` y el SVG `data-chart="ring|weights|spark"` con `role="img"` y `aria-label`. Anillo: partes `track` y `value`, `--pct` (0–100) con `pathLength="100"`. Barra de pesos: `segment` con `data-state="graded|pending|free"` y `data-level="low|mid|high"` (solo graded). Evolución: `pass` (línea del aprobado), `line`, `dot` con `data-level="low|mid|high"`. Contenedores `[data-slot="chart"]`. `#grades-summary` (`data-state`, `ring`, `average`, `passed|open|risk`), `#attendance-title`, `#attendance-list` con `tpl-attendance-card` (`data-subject`, `data-level="low|ok"` (≥ 80 % = ok), `ring`, `attended`, `absent`, `rate`).

**Vacíos y carga (bloque 10).** Cada `.empty` (`data-state="empty"`) lleva `[data-slot="illustration"][data-illustration="empty-*"]` (el JS inserta `<svg class="illustration"><use href="./assets/icons.svg#illu-…">`), `data-role="text"` (2–4 palabras) y un botón `[data-role="action"]` con `data-action="create|clear-filters"` o `data-target="<id del botón genérico>"` y `data-role="action-label"`. Cuando el vacío está visible, el botón genérico de añadir se oculta (el vacío lo sustituye). Excepciones: papelera vacía (sin acción posible) y vacío de la búsqueda. Carga: `#panel-today|calendar|radar[data-state="loading|ready"]` con `aria-busy="true"` mientras carga; esqueleto `[data-role="skeleton"][aria-hidden="true"]` (sin texto) con `[data-slot="block"][data-size="kpi|card|row|nav|grid"]` y `[data-slot="strip"]`. En `loading` el panel solo muestra cabecera y esqueleto.

**Forma por categoría (bloque 11).** `data-shape="circle|square|triangle|diamond|plus|hexagon"` = (color − 1) mod 6, en marcadores del calendario (`tpl-marker`, solo los que llevan categoría) y en chips con `data-cat` (`tpl-chip` ahora tiene `[data-slot="shape"]`, visible en chips de categoría sin muestra de color; el selector de color usa `[data-slot="swatch"]`). Las formas son para no depender solo del color.

**Añadir rápido (bloque 13).** `#fab-quick` (botón flotante ⚡, `data-icon="bolt"`, `aria-label="Añadir rápido"`) en el lado opuesto al `#fab-add` (en `regular` junto a él); se oculta en Ajustes igual que el «+». Abre `#sheet-natural[data-result="idle|ready"]` con `#form-natural` (campo `name="text"`, `lang="es"`, `enterkeyhint="done"`), vista previa `[data-role="natural-preview"]` (`natural-title`, `natural-when`, `natural-category`) y `natural-hint`; pie con `cancel` y `submit` («Añadir»; Enter también guarda). Entiende «práctica de coche mañana a la 1:30»: día (hoy, mañana, pasado mañana, día de la semana, «el 15», «5 de diciembre», dd/mm, «en 3 días»), hora («a las 10», «17h30», «y media», «menos cuarto», «de 10 a 12», franjas), categoría y asignatura por nombre. Sin fecha reconocida va a la bandeja; solo con hora, a hoy. La voz es el dictado del teclado del iPhone (la API de reconocimiento de voz de Safari no funciona en apps instaladas). CSS en el último bloque de `styles/layout.css` (final, no `WIREFRAME-V3`).

**Rondas 1–2 revisadas (bloque 12).** Papelera, plantillas, periodos, archivo, importar `.ics`, festivos, copia y búsqueda comparten estructura: lista `ul.list` + `*-empty` con ilustración/texto, filas con `data-slot` (`accent`, `icon`, `title`, `meta`, `time`, `badge`, `chevron`) y sheets con cabecera/cuerpo/pie y tirador. `#sheet-ics[data-result="empty|ready"]` y `#sheet-search[data-result="idle|empty|results"]` están documentados en §5. El test `tests/dom-contract.test.js` lo comprueba.

## 3. Tema, tokens y categorías

### 3.1 Valores de `data-theme` en `<html>`

`obsidian` (por defecto, también en `:root`) · `paper` · `slate-glass` · `sand` · `nordic-moss`. `styles/tokens.css` tiene **un bloque por tema con todos los tokens**. `paper` y `sand` son claros; los otros, oscuros. Desde la ronda 3 el ajuste de usuario admite además `auto` (sigue al sistema con un tema para oscuro y otro para claro); en `<html>` `data-theme` siempre lleva el tema ya resuelto. También `data-accent` y `data-density-mode` (§2.11); `styles/tokens.css` define el acento por `html[data-accent]` y la densidad por `html[data-density-mode]`.

### 3.2 Tokens

| Token | Propósito |
|---|---|
| `--bg` | fondo |
| `--surface` · `--surface-elevated` · `--surface-subtle` | tarjetas/filas · sheets y toasts · inputs |
| `--text-primary` / `--text-secondary` / `--text-tertiary` | texto |
| `--border-hairline` · `--border-strong` | bordes |
| `--accent` · `--accent-contrast` · `--accent-soft` | acento y texto sobre él |
| `--success` · `--warning` · `--danger` · `--info` | semánticos |
| **`--cat-1` … `--cat-12`** | **colores de categoría** (12 por tema, contraste WCAG verificado sobre `--bg` y `--surface`). Todo elemento con `data-cat="n"` debería recibir `--cat-color: var(--cat-n)`. Sustituyen a `--milestone-*`, que siguen en `tokens.css` solo por compatibilidad con reglas antiguas. |
| `--subject-1` … `--subject-8` | colores de asignatura (`data-subject="n"` → `--subject-color`) |
| `--space-1` … `--space-8` | 4, 8, 12, 16, 20, 24, 32, 48 px |
| `--radius-s/m/l/pill` · `--font-sans` · `--fs-*` · `--fw-*` | radios, tipografía |
| `--tabbar-height` · `--hit-min` | altura de la tab bar sin safe-area · 44 px |
| `--ease-out` · `--dur-fast` · `--dur-base` | animación (`--dur-base` ≤ 250 ms) |
| `--blur-surface` · `--shadow-elevated` · `--scrim` · `--statusbar-scrim` | superficies |

### 3.3 Categorías (datos y presentación)

Una categoría = nombre, icono (uno de 24 `icon-cat-*`), color 1–12, `emphasis` (`high|normal`) y `graded` (bool). Por defecto (ids fijos, creadas por la migración y por «Vaciar datos»):

| Id | Nombre | Icono | Color | Énfasis | Con nota |
|---|---|---|---|---|---|
| `cat-exam` | Examen | `cat-examen` | 1 | high | sí |
| `cat-delivery` | Entrega | `cat-entrega` | 2 | normal | sí |
| `cat-work` | Trabajo | `cat-trabajo` | 3 | normal | sí |
| `cat-defense` | Defensa | `cat-defensa` | 4 | high | sí |
| `cat-medical` | Cita médica | `cat-medico` | 5 | normal | no |
| `cat-driving` | Prácticas de coche | `cat-coche` | 6 | normal | no |
| `cat-personal` | Personal | `cat-estrella` | 7 | normal | no |
| `cat-other` | Otro | `cat-otro` | 8 | normal | no |

**`data-emphasis="high"`** equivale a lo que antes eran Examen y Defensa: más grosor de acento, fondo teñido con el color de la categoría, título en negrita y la etiqueta de tipo como píldora. El diseño debe hacerlo visible en `li[data-urgency]`, `li[data-kind="event"]`, `li[data-kind="activity"]`, `#next-card`, `tpl-category-row` y chips. Un evento cuya categoría se borró (no debería ocurrir: se reasigna) se muestra como «Sin categoría» con color 8.

### 3.4 Barra de estado de iOS

Con `black-translucent` el texto de la barra es blanco y el contenido se extiende bajo ella. `#statusbar-scrim` (alto `env(safe-area-inset-top)`, `position: fixed`) existe para resolverlo con `--statusbar-scrim` en los temas claros. El `<meta>` se lee al instalar la PWA.

---

## 4. Iconos (`assets/icons.svg`)

Sprite de `<symbol id="icon-<nombre>" viewBox="0 0 24 24">`, trazo `currentColor`, `fill="none"`, `stroke-width="1.5"`, redondeado. Uso: `<svg class="icon" aria-hidden="true"><use href="./assets/icons.svg#icon-nombre"/></svg>` dentro de `[data-icon="nombre"]`. Puedes rediseñar cada `<symbol>` pero **mantén todos los ids**.

**Interfaz y estados:** `tab-today`, `tab-calendar`, `tab-radar`, `tab-settings`, `add`, `close`, `check`, `chevron-left`, `chevron-right`, `chevron-up`, `chevron-down`, `external-link`, `download`, `upload`, `edit`, `trash`, `refresh`, `filter`, `link`, `gym`, `rest`, `type-theory`, `type-practice`, `type-lab`, `class`, `subject`, `status-pending`, `status-progress`, `status-done`, `clock`, `room`, `alert`, `holiday`, `cancelled`, `moved`, `subtasks`, `grade`, `weight`, `target`, `info`, `teacher`, `sample-data`, `theme`, `empty-today`, `empty-calendar`, `empty-radar`, `sync`, `cloud`, `cloud-off`, `key`.

**Nuevos de la ronda 1:** `category` (fila de Categorías), `activity` (actividad recurrente). **Nuevo de la ronda 2:** `search` (lupa; botón `#btn-search` y campo de la búsqueda). Reutilizados sin icono propio: `download` (archivo, copia, calendario), `exam` (periodos de examen), `edit` (plantillas), `refresh` (repetición y restaurar).

**Categorías (24, `icon-cat-*`)**: `cat-examen`, `cat-entrega`, `cat-trabajo`, `cat-defensa`, `cat-coche`, `cat-medico`, `cat-salud`, `cat-maletin`, `cat-casa`, `cat-compra`, `cat-viaje`, `cat-libro`, `cat-estrella`, `cat-bandera`, `cat-personas`, `cat-telefono`, `cat-musica`, `cat-codigo`, `cat-cafe`, `cat-calendario`, `cat-dinero`, `cat-llave`, `cat-corazon`, `cat-otro`. El usuario elige uno por categoría; el JS pone `data-icon` con ese nombre.

Retirados (ya no los pide el JS): `exam`, `delivery`, `work`, `defense` (sustituidos por `cat-*`). Pueden permanecer en el sprite.

Iconos **dinámicos** (el JS cambia `data-icon`): estado de sincronización (`cloud-off|cloud|sync|alert`), clase (`type-*`), categoría (`cat-*`, en timeline, filas, chips y `#next-card`), estado (`status-*`), excepción (`cancelled|moved|holiday`).
**Ilustraciones de la ronda 3 (`illu-*`, 96×96, trazo `currentColor`; en el sprite hay placeholders sencillos que agy sustituye):** `illu-empty-today`, `illu-empty-calendar`, `illu-empty-radar`, `illu-empty-subjects`, `illu-empty-exceptions`, `illu-empty-categories`, `illu-empty-periods`, `illu-empty-templates`, `illu-empty-archive`, `illu-empty-trash`, `illu-onboarding-welcome`, `illu-onboarding-term`, `illu-onboarding-start`. Se usan por `[data-illustration]` (§2.11). Único icono nuevo de la ronda 3: `icon-bolt` (botón de añadir rápido).

PNG de la PWA: `assets/icons/icon-180.png`, `icon-192.png`, `icon-512.png` (mismo tamaño y nombre; sin transparencia el de 180).

---

## 5. Matriz de estados vacío / lleno

| Vista | Elemento | Vacío | Lleno |
|---|---|---|---|
| Global | `#app[data-dataset]` | `empty` | `filled` |
| Hoy · agenda | `#timeline[data-state]`, `#today-empty` | `empty`, visible | `filled`, `hidden` |
| Hoy · siguiente | `#next-card[data-state]`, `data-kind` | `empty` / `none` | `filled` / class, activity, gym, event |
| Hoy · alerta / festivo | `#alert-banner`, `#today-holiday` | `hidden` | visible |
| Calendario · día | `#cal-detail[data-state]` | `empty` | `filled` |
| Calendario · celdas | `data-density` | `0` | `1`–`3` |
| Próximos · lista | `#radar-list[data-state]`, `#radar-empty` | `empty` | `filled` |
| Próximos · notas | `#grades-section[hidden]` | `hidden` (ningún evento con nota y asignatura) | visible |
| Ajustes · asignaturas | `#subjects-empty` | visible | `hidden` |
| Ajustes · horario | `tpl-schedule-day[data-state]` | `empty` («Libre») | `filled` |
| Ajustes · excepciones | `#exceptions-empty` | visible | `hidden` |
| Ajustes · categorías | `#categories-empty` | visible (solo si se borran todas) | `hidden` |
| Ajustes · gym | `tpl-gym-day[data-state]`, `#gym-url-hint[data-state]` | `rest` / `unset` | `training` / `set` |
| Gym (bloque) | `open-app[data-state]` | `unset` | `set` |
| Ajustes · papelera / plantillas / exámenes / archivo | `#trash-empty`, `#templates-empty`, `#periods-empty`, `#archive-empty` | visible | `hidden` |
| Ajustes · gimnasio | `#gym-summary[data-state]` | `empty` (ningún día de entreno) | `filled` |
| Próximos · bandeja | `#radar-scope` valor `inbox`, `#radar-list[data-state]` | `empty` | `filled`; `inbox-count` visible si > 0 |
| Hoy · aviso de copia | `#backup-banner[hidden]` | `hidden` | visible |
| Hoy · periodo | `#today-period[hidden]` | `hidden` | visible |
| Clase · asistencia | `[data-role=attend][data-attendance]` | `none` (o `hidden`) | `yes` / `no` |
| Búsqueda | `#sheet-search[data-result]` | `idle` (consulta corta) · `empty` | `results` |
| Importar .ics | `#sheet-ics[data-result]` | `empty` | `ready` |
| Sync | ver §2.8 | `off` | `idle`… |
| Hoy · KPIs | `#kpi-strip [data-kpi][data-state]` | `empty` | `filled` |
| Hoy · semana de gimnasio | `#gym-week[data-state]` | `empty` (`hidden` sin rutina) | `filled` |
| Notas · resumen | `#grades-summary[data-state]` | `empty` (`hidden`) | `filled` |
| Notas · asistencia | `#attendance-title`, `#attendance-list` | `hidden` | visible |
| Carga | `#panel-today\|calendar\|radar[data-state]` | `loading` (`aria-busy`, esqueleto) | `ready` |
| Tirar para sincronizar | `#pull-sync[data-state]` | `idle` (`hidden`) | `pulling` · `ready` · `syncing` |
| Sync (ronda 3) | `html[data-sync]`, `#sync-status` | — | además `conflict` |
| Onboarding | `#sheet-onboarding[data-step]` | `1` | `2` · `3` |
| Añadir rápido | `#sheet-natural[data-result]` | `idle` (vista previa oculta) | `ready` |
| Calendario · vista | `#cal-view` `data-value` | `month` | `week` |

| Situación | `html[data-sync]` | `#sync-status` | `data-connection` | Botones | `#btn-seed` |
|---|---|---|---|---|---|
| Sin vincular | `off` | `off` | `off` | Conectar | `available` |
| Al día | `idle` | `idle` | `on` | Sincronizar, Desconectar | `locked` |
| Sincronizando | `syncing` | `syncing` | `on` | ídem | `locked` |
| Cambios sin subir | `pending` | `pending` | `on` | ídem | `locked` |
| Sin red | `offline` | `offline` | `on` | ídem | `locked` |
| Error (incl. «Actualiza la app.») | `error` | `error` | `on` (u `off` si falló al conectar) | ídem | `locked` si vinculado |

Estados de un sheet: `closed` → `open` ⇄ `keyboard` → `closed`.

---

## 6. Números y custom properties dinámicas

### 6.1 Elementos con `data-numeric` (`font-variant-numeric: tabular-nums`)

`#today-date`, `#sim-clock [data-role="value"]`, `#next-card` (`meta`, `countdown`), `#cal-detail` `title`, valores de filas agrupadas con números, inputs `weight`, `grade`, `#target-a/b`, `tpl-debug-row` `val`, y en plantillas: `start`, `end`, `time`, `original`, `number`, `date`, `countdown`, `weight`, `grade`, `progress`, `accumulated`, `graded`, `remaining`, `value`.

### 6.2 Custom properties que fija el JS (`style.setProperty`)

Son lo **único** que el JS escribe en `style`.

| Propiedad | Elemento | Rango | Significado |
|---|---|---|---|
| `--progress` | `[data-role="progress"]` de timeline y `tpl-event-row` | `0`–`100` | % de la checklist |
| `--grade-pct` | `[data-role="bar"]` de `tpl-grade-card` | `0`–`100` | nota acumulada × 10 |
| `--cal-weeks` | `#cal-grid` | `4`–`6` | filas del mes |
| `--pct` | `<svg data-chart>` | `0`–`100` | valor del anillo (con `pathLength="100"`) |
| `--pull` | `#pull-sync` | px | recorrido del gesto de tirar |
| `--swipe-x` | filas con `[data-swipe]` | px (±) | desplazamiento del deslizamiento |
| `--drag-y` | `.sheet` | px (≥ 0) | desplazamiento al arrastrar el sheet |
| `--start`, `--span`, `--lane`, `--lanes` | `tpl-week-block` | minutos / índices | posición del bloque en la semana |
| `--grid-minutes` | `#week-days` | minutos | alto de la rejilla horaria |
| `--vv-height` | `<html>` | px | alto del `visualViewport` |
| `--vv-offset` | `<html>` | px | desplazamiento del `visualViewport` (teclado) |

---

## 7. Cómo previsualizar

```bash
python3 -m http.server 8000
```

- **Datos de ejemplo:** Ajustes → Datos → «Datos de ejemplo». Incluye 8 asignaturas, las 8 categorías por defecto, actividades recurrentes, excepciones de clases y actividades, gym y eventos de todas las categorías y estados.
- **Estados vacíos:** Ajustes → Datos → «Vaciar» (deja las categorías por defecto).
- **Reloj simulado:** `?now=YYYY-MM-DDTHH:mm` (congelado). **Sync simulada:** `?sync=idle|syncing|pending|offline|error|off` (sin red).
- **Service Worker:** stale-while-revalidate con revalidación sin caché HTTP: tus cambios en `styles/*` y `assets/*` se ven en la siguiente recarga. En desarrollo, DevTools → Application → «Update on reload».
- **Tema:** Ajustes → Apariencia.

Previsualiza a 390×844 y 375×667 y respeta `env(safe-area-inset-*)`.

---

## 8. Comprobación de integridad tras el relevo

```bash
git diff --stat pre-agy-3 -- js sw.js manifest.json index.html tests styles/debug.css
```

Debe salir **vacío**. Además, `node --test` debe seguir pasando (`tests/dom-contract.test.js` verifica el contrato DOM, shell, subvistas, zonas de los sheets, plantillas y slots, `--cat-*` en los 5 temas, ausencia de emojis y rutas relativas).

---

## 9. Textos de la interfaz (lista final)

Reglas: etiquetas de 1–3 palabras; estados vacíos = icono + 2–4 palabras; confirmaciones destructivas = una frase; sin textos de ayuda en formularios.

| Zona | Texto |
|---|---|
| Pestañas | Hoy · Calendario · Próximos · Ajustes |
| Hoy | Siguiente · Nada próximo · Agenda · Sin eventos · Ver |
| Próximos | Sin eventos · Sin resultados · Notas · Acumulada · Evaluado · Restante · Sin peso restante |
| Ajustes (inicio) | Asignaturas · Horario · Excepciones · Notas · Categorías · Exámenes · Plantillas · Gimnasio · Apariencia · Sincronización · Archivo · Papelera · Datos · Diagnóstico · (grupos: Estudio, Agenda, App) |
| Vacíos de Ajustes | Sin asignaturas · Libre · Sin excepciones · Sin categorías · Sin URL |
| Botones | Añadir · Clase · Actividad · Crear · Guardar · Eliminar · Cancelar · Aceptar · Conectar · Sincronizar · Desconectar · Configurar · Medir · Mover y eliminar |
| Datos | Exportar .ics · Importar .ics · Añadir festivos · Alarma .ics (No · A la hora · 15 min · 1 h · 1 d · 2 d) · Avisar a los (No · 7 d · 14 d · 30 d · 60 d · 90 d) · Exportar backup · Importar backup · Copia previa · Datos de ejemplo · Vaciar |
| Sheets (títulos) | Nuevo evento · Evento · Asignatura · Clase · Actividad · Excepción · Categoría · Categoría en uso · Sincronización |
| Campos | Título · Categoría · Fecha · Hora · Fin · Lugar · Notas · Estado · Más · Subtareas · Nombre · Siglas · Color · Cuatrimestre · Profesor · Asignatura · Día · Días · Inicio · Tipo · Aula · Afecta a · Icono · Prioridad · Con nota · Peso % · Nota · Mover a · Usuario · Repositorio · Token · Entreno |
| Atajos de fecha | Hoy · Mañana · Próx. lunes · +1 sem · Otra |
| Estados | Pendiente · En curso · Hecho · Marcar hecho · Cancelada · Cambiada · Festivo |
| Tipos | Teoría · Prácticas · Lab (en listas: Laboratorio) · Cancelar · Mover · Festivo · Normal · Alta |
| Toasts | Guardado. · Evento creado. · Evento eliminado. · Asignatura eliminada. · Clase eliminada. · Actividad eliminada. · Excepción eliminada. · Categoría eliminada. · Compartido. · Descargado. · Importado. · Cargados. · Vaciado. · Conectada. · Desconectada. · Sin eventos. · Crea una asignatura. · No con sincronización. |
| Confirmaciones | «¿Eliminar este evento? No se puede deshacer.» · «¿Eliminar la asignatura y lo que depende de ella?» · «¿Eliminar la clase y sus excepciones?» · «¿Eliminar la actividad y sus excepciones?» · «¿Eliminar la excepción? Vuelve el horario normal.» · «¿Reemplazar todo por datos de ejemplo?» · «¿Reemplazar todos los datos por los del archivo?» · «¿Vaciar todos los datos? No se puede deshacer.» · «¿Vaciar todo, también en la nube y en tus otros dispositivos?» · «¿Borrar el token de este dispositivo? Los datos se conservan.» · «Hay datos en ambos lados. Se fusionan; gana lo más reciente.» |
| Categoría en uso | ««Nombre»: N eventos.» + chips de destino |
| Sync (texto de estado) | Desconectada · Sincronizada · Sincronizando · Pendiente · Sin conexión · Error · Estado · Última · Comprobando… · Simulación: sin peticiones. · Actualiza la app. |
| Validación | «Crea una categoría.» · «Nada ese día.» · y los mensajes de `js/lib/model.js` (cortos, en segunda persona) |
