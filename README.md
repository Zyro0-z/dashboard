# Panel personal

PWA para iPhone (también funciona en escritorio) que reúne en un solo sitio el calendario universitario
(asignaturas por cuatrimestre, horario semanal, excepciones por fecha, eventos con categoría, checklist y calculadora
de notas) y una rutina de gimnasio. Es JavaScript vanilla con módulos ES, sin dependencias ni paso de build, y funciona
sin conexión: los datos viven en el propio dispositivo (IndexedDB).

Este repositorio es **público y solo contiene código**. Tus datos nunca se guardan aquí.

## Instalar en el iPhone

1. Abre la URL de GitHub Pages del repositorio en **Safari**.
2. Pulsa Compartir y elige **Añadir a pantalla de inicio**.
3. Abre la app desde el icono. Tras la primera carga funciona sin conexión.

Cuando haya una versión nueva aparece un aviso para recargar. Si la app no arranca, aparece una pantalla con
«Recargar» (borra la caché de la app, no tus datos).

## Tus datos

- **Dónde viven:** IndexedDB del dispositivo (esquema v3). Las preferencias rápidas (tema, cuatrimestre, URL del
  gimnasio, objetivos) están en `localStorage`.
- **Copias:** Ajustes → Datos → *Exportar backup* guarda un `.json` completo; *Importar backup* reemplaza todos los
  datos por los del archivo, tras confirmar. Ahí mismo se ve si iOS ha concedido almacenamiento «Protegido» y la fecha
  de la última copia. Exporta de vez en cuando: sin sincronización, el respaldo real son tus copias.
- **Calendario:** *Exportar .ics* genera un archivo para tu app de calendario (hora local, sin zona).
- **Borrados:** casi todos se pueden deshacer desde el aviso que aparece abajo durante unos segundos.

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
