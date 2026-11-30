# Panel personal

PWA para iPhone (también funciona en escritorio) que reúne en un solo sitio el calendario universitario
(asignaturas por cuatrimestre, horario semanal, excepciones por fecha, eventos con categoría, checklist y calculadora
de notas) y una rutina de gimnasio. Los eventos pueden repetirse, durar varios días o no tener fecha. Es JavaScript vanilla con módulos ES, sin dependencias ni paso de build, y funciona
sin conexión: los datos viven en el propio dispositivo (IndexedDB).

Este repositorio es **público y solo contiene código**. Tus datos nunca se guardan aquí.

## Instalar en el iPhone

1. Abre la URL de GitHub Pages del repositorio en **Safari**.
2. Pulsa Compartir y elige **Añadir a pantalla de inicio**.
3. Abre la app desde el icono. Tras la primera carga funciona sin conexión.

Cuando haya una versión nueva aparece un aviso para recargar. Si la app no arranca, aparece una pantalla con
«Recargar» (borra la caché de la app, no tus datos).

## Uso en el día a día

- **Escritorio** (ancho ≥ 960 px): pestañas laterales y detalle del día a la derecha. Atajos de teclado: `?` los lista (`n` nuevo, `/` buscar, `t` hoy, `1`–`4` pestañas, `m`/`w` mes o semana, flechas para moverse por días).
- **Calendario**: vista Mes o Semana (en el móvil, la semana es una agenda vertical).
- **Gestos en el móvil**: deslizar una fila a la derecha la completa y a la izquierda la borra (con deshacer); arrastrar un panel hacia abajo lo cierra; tirar de la pantalla hacia abajo sincroniza si la sincronización está conectada. Con ratón están los botones de siempre.
- **Apariencia** (Ajustes → Apariencia): tema Auto (sigue al sistema, con un tema para oscuro y otro para claro), acento y densidad. Se guardan por dispositivo y no se sincronizan.
- **Primer uso**: una guía de tres pasos; permite crear el cuatrimestre o cargar datos de ejemplo.
- **Hoy**: resumen (eventos, siguiente importante, racha de gimnasio) y semana de gimnasio. **Notas**: anillo, barra ponderada, evolución y asistencia por asignatura.
- Cada categoría tiene también una forma (círculo, cuadrado, triángulo, rombo, cruz, hexágono), no solo un color.

## Tus datos

- **Dónde viven:** IndexedDB del dispositivo (esquema v4). Las preferencias rápidas (tema, cuatrimestre, URL del
  gimnasio, objetivos) están en `localStorage`.
- **Copias:** Ajustes → Datos → *Exportar backup* guarda un `.json` completo; *Importar backup* reemplaza todos los
  datos por los del archivo, tras confirmar. Ahí mismo se ve si iOS ha concedido almacenamiento «Protegido» y la fecha
  de la última copia. Exporta de vez en cuando: sin sincronización, el respaldo real son tus copias.
- **Calendario:** *Exportar .ics* genera un archivo para tu app de calendario (hora local, sin zona), con las repeticiones
  y sus excepciones y una alarma configurable (Ajustes → Datos → *Alarma .ics*; por defecto, un día antes). En cada evento,
  *Calendario* exporta solo ese evento con la misma alarma. *Importar .ics* lee un archivo de otra app (vista previa con
  recuentos y mapeo de categorías; los eventos que ya estaban no se duplican) y *Añadir festivos* crea los festivos
  oficiales como excepciones editables.
- **Borrados:** casi todos se pueden deshacer desde el aviso que aparece abajo durante unos segundos, y además van a la
  **Papelera** (Ajustes → Papelera) durante 90 días: se restauran uno a uno, con lo que dependía de ellos si se borró en
  cascada.
- **Aviso de copia:** si hay datos y hace más de 30 días de la última exportación (o nunca se exportó) aparece un aviso
  en Hoy. Los días son configurables en Ajustes → Datos (7, 14, 30, 60, 90 o sin aviso); «Luego» lo oculta ese día.
- **Antes de migrar:** al actualizar el esquema (v3 → v4) la app guarda en el dispositivo una copia del estado anterior.
  Si queda alguna, Ajustes → Datos → *Copia previa* la exporta como backup importable del formato antiguo. Se conserva
  hasta la siguiente sincronización correcta.

### Eventos, plantillas y archivo

- **Repetir:** semanal, mensual o anual (cada N, hasta una fecha). Las ocurrencias se calculan, no se guardan; saltar,
  marcar como hecha o mover **una** ocurrencia crea una excepción. Un evento mensual que cae en día 31 se ajusta al último
  día de cada mes sin desplazar los siguientes.
- **Varios días y nocturnos:** un evento con fecha de fin aparece cada día con «n/N»; si termina de madrugada, el día
  siguiente muestra la parte final.
- **Sin fecha:** una bandeja en Próximos («Sin fecha») para lo que aún no tiene día.
- **Duplicar y plantillas:** *Duplicar* copia el evento; *Plantilla* lo guarda para crear otros desde «+».
- **Exámenes:** los periodos de examen (Ajustes → Exámenes) se avisan en Hoy y en el detalle del Calendario.
- **Estadísticas (solo datos; la visualización llega en la ronda 3):** en Hoy cada clase que ya empezó tiene un botón de
  asistencia (asistí, falté, sin marcar). `js/lib/stats.js` calcula la asistencia por asignatura y la evolución de las
  notas (acumulada y media ponderada).
- **Gimnasio:** racha de sesiones seguidas (los descansos no la rompen; hoy sin hacer todavía no cuenta como fallo) y
  resumen de la semana, en Ajustes → Gimnasio.
- **Búsqueda:** la lupa de Hoy busca sin acentos ni mayúsculas en eventos, clases, actividades y asignaturas.

### Archivo de histórico (diseño)

`data.json` tiene un techo práctico de 1 MB en la API de contenido de GitHub, así que lo antiguo se puede **archivar**
(Ajustes → Archivo): un cuatrimestre completo, o lo anterior a una fecha (eventos hechos sin asignatura, registros de
gimnasio, festivos y periodos ya terminados).

- En `data.json` solo queda el **índice** (`archives`: etiqueta, ámbito, recuentos, tamaño). Es un registro más del merge,
  así que se sincroniza y se funde como el resto, con sus borrados.
- El **contenido** de cada archivo va en su propio fichero `archive/<id>.json` del repositorio de datos. Es inmutable (el
  id es único): nunca hay conflicto de fusión, se sube una vez y los demás dispositivos lo descargan.
- Lo archivado sale de los almacenes vivos como un **tombstone delgado** (solo la clave, los sellos y `archiveId`):
  propaga el borrado a los demás dispositivos sin dejar el contenido en `data.json`, y la papelera lo ignora. Caduca a
  los 90 días como cualquier otro borrado; el contenido sigue en el archivo.
- **Orden de subida:** primero se suben los `archive/<id>.json` pendientes y solo después `data.json`. Si falla la
  subida de un archivo, `data.json` no se escribe y nada queda apuntando a un contenido que no existe. Un fichero de
  archivo huérfano en la nube (subido pero sin índice porque el segundo paso falló) es inofensivo: no lo lee nadie y se
  reutiliza al reintentar, con el mismo id.
- **Versión:** cada contenido lleva `schemaVersion`; la guardia de versión de `data.json` (ahora v4) ya impide que un
  cliente antiguo llegue a los archivos. Un cliente v3 **no escribe** sobre datos v4: se le pide actualizar.
- **Restaurar** devuelve los registros a sus almacenes (comprobando que existen sus padres) y quita el archivo;
  **Eliminar** descarta el archivo. Un archivo de más de 900 kB se rechaza («Elige un periodo menor») para no pasarse del límite de 1 MB.
- El backup completo incluye el índice y el contenido de los archivos.

## Sincronizar entre dispositivos (opcional)

La sincronización está desactivada por defecto. Usa un repositorio **privado** aparte (por ejemplo `dashboard-data`)
que guarda un único archivo `data.json`; cada sincronización es un commit. La app rechaza repositorios públicos.

1. Crea el repositorio privado, vacío. La app crea `data.json` en la primera conexión.
2. Genera un token (ver «Token de acceso» más abajo).
3. En la app: Ajustes → Sincronización → Configurar. Introduce propietario, repositorio y token.
4. Repite en cada dispositivo. Si dos dispositivos ya tenían datos, la app pide confirmar y los fusiona.

Cómo se comporta:

- En cada registro prevalece la versión más reciente; los borrados se propagan y se purgan a los 90 días.
- Los cambios se suben agrupados: unos 30 segundos después de la última edición, como mucho una vez por minuto, y
  enseguida al salir de la app o con el botón de sincronizar.
- Un registro inválido en la nube no bloquea la sincronización: se aparta, se conserva en la nube y se indica
  «N registros ignorados».
- Si GitHub limita las peticiones, la app espera lo que indique y avisa; el botón manual puede saltarse la espera.
- Con la sincronización conectada, **Vaciar datos** e **Importar backup** también se propagan y **Cargar datos de
  ejemplo** queda bloqueado.
- Si la nube tiene una versión más nueva de la app, se pide actualizar antes de sincronizar.

El token se guarda solo en el `localStorage` del dispositivo; no entra en backups, en IndexedDB, en mensajes de commit
ni en el repositorio.

### Token de acceso

- Tipo **fine-grained personal access token** (Settings → Developer settings → Personal access tokens).
- **Repository access: Only select repositories** y elige solo el repositorio de datos (`dashboard-data`).
- Permiso **Contents: Read and write**; ningún otro.
- Caducidad de **6 a 12 meses**. Anota la fecha en tu calendario: al caducar, la app muestra el aviso de 401 y basta con
  generar otro token y pegarlo en Ajustes → Sincronización.
- Si sospechas que el token se ha expuesto, revócalo en GitHub y crea uno nuevo.

### Origen compartido en GitHub Pages

Todos los sitios de Pages de una misma cuenta se sirven desde el mismo origen (`usuario.github.io`) y comparten
`localStorage` e IndexedDB. Otro proyecto con Pages activo en la cuenta, o un script de terceros en él, podría leer el
token y los datos de esta app. Mitigaciones, de menor a mayor coste:

1. Comprueba que ningún otro repositorio de la cuenta publica Pages (Settings → Pages de cada repositorio) o que ninguno
   carga scripts de terceros.
2. Mantén el token fine-grained, limitado al repositorio de datos y con caducidad corta (arriba).
3. Para aislarlo del todo, sirve el panel desde un dominio propio o desde otra cuenta u organización. Cambia la URL y
   obliga a reinstalar la app y a traer los datos con la sincronización o con un backup.

## Fuentes y límites de la plataforma

**Festivos** (`js/lib/holidays.js`, 2026 y 2027; solo lo que figura en fuentes oficiales, ninguna fecha inventada):

- Nacionales 2026: BOE núm. 282, de 24-11-2025, Resolución de 18-11-2025 (días inhábiles AGE 2026), BOE-A-2025-23702,
  que remite a la Resolución de 17-10-2025 de la Dirección General de Trabajo (BOE de 28-10-2025).
- Nacionales 2027: BOE núm. 284, de 14-11-2026, Resolución de 5-11-2026 (días inhábiles 2027), BOE-A-2026-23826, que
  remite a la Resolución de 8-10-2026 de la Dirección General de Trabajo (BOE de 13-10-2026).
- Castilla y León 2027: Decreto 7/2026, de 26 de marzo (BOCYL nº 61, de 30-03-2026, BOCYL-D-30032026-61-1), para el
  1 de mayo y el 25 de diciembre.
- Locales de Palencia (2 de febrero, Virgen de la Calle, y 2 de septiembre, San Antolín): Ayuntamiento de Palencia,
  «Calendario Laboral»; 2026 según el Boletín Oficial de la Provincia nº 112 (17-09-2025) y 2027 según el nº 83
  (13-07-2026).
- **No verificado:** el número del decreto de Castilla y León de 2026 (no se pudo confirmar) y el 15 de agosto de 2026
  (sábado), que no figura como trasladado. Revisa la lista antes de fiarte de ella; los festivos añadidos son
  excepciones normales que puedes editar o borrar.

**iOS y archivos `.ics`.** Los botones de exportar usan la hoja de compartir (`navigator.share` con archivo) si
`navigator.canShare` lo permite y, si no, una descarga. La documentación de la API
([web.dev](https://web.dev/articles/web-share), [MDN](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Share_data_between_apps))
indica que Safari soporta `canShare` desde la versión 14 pero limita los tipos de archivo compartibles a una lista segura
en la que no figura `text/calendar` de forma expresa, y ninguna fuente confirma el comportamiento con `.ics` en una PWA
instalada. Por eso se hace la comprobación en tiempo de ejecución con descarga como alternativa, y está en la lista de
**cosas por verificar en el iPhone** (abajo). La Fase 2 de CC-036 (avisos con Web Push) **no** está hecha.

**Cosas por verificar en el iPhone** tras instalar esta versión: que *Calendario* y *Exportar .ics* abren o guardan el
archivo y el Calendario lo importa con su alarma; que *Importar .ics* acepta un archivo de Archivos; que el aviso de
copia aparece tras 30 días (o al instante si nunca exportaste) y que *Copia previa* aparece solo tras la actualización.

## Desarrollo

```bash
python3 -m http.server 8000
node --test
npm run coverage
```

Abre `http://localhost:8000/`. Parámetros de vista previa: `?now=YYYY-MM-DDTHH:mm` congela el reloj que se ve (los
sellos de sincronización siguen siendo tiempo real) y `?sync=idle|syncing|pending|offline|error` simula la interfaz de
sincronización sin tocar la red.

- Sin dependencias ni build; rutas relativas (la app vive en un subpath de GitHub Pages) y CSP estricta sin código en
  línea (`index.html`).
- `js/lib/` es lógica pura; `js/db/` IndexedDB; `js/state/` estado; `js/sync/` motor y cliente de GitHub; `js/ui/` y
  `js/views/` pintan solo con `data-*`, `aria-*` y `hidden`. Reloj único: `js/lib/clock.js`.
- Si añades o quitas un archivo del código, actualiza `PRECACHE` en `sw.js` (hay un test que lo comprueba).
- Los tests de navegador (`tests/browser/`) usan Playwright si está instalado y Chromium disponible; si no, se omiten.
  `npm run coverage` mide todos los archivos de `js/`, pero solo con los tests de Node: `ui/` y `views/` se ejercitan sobre
  todo en el navegador y ahí no cuentan en la cifra.
- Las reglas para la capa visual están en `DESIGN_CONTRACT.md`.
