# Panel personal

PWA para iPhone (también funciona en escritorio) que reúne en un solo sitio el calendario universitario
(asignaturas por cuatrimestre, horario semanal, excepciones por fecha, hitos con calculadora de notas) y una rutina de gimnasio.
Es JavaScript vanilla con módulos ES, sin dependencias ni paso de build, y funciona sin conexión: los datos viven en
el propio dispositivo (IndexedDB).

Este repositorio es **público y solo contiene código**. Tus datos nunca se guardan aquí.

## Instalar en el iPhone

1. Abre la URL de GitHub Pages del repositorio en **Safari**.
2. Pulsa Compartir y elige **Añadir a pantalla de inicio**.
3. Abre la app desde el icono. Tras la primera carga funciona sin conexión.

## Sincronizar entre dispositivos (opcional)

La sincronización está desactivada por defecto. Usa un repositorio **privado** aparte (por ejemplo `dashboard-data`)
que guarda un único archivo `data.json`; cada sincronización es un commit. La app rechaza repositorios públicos.

1. Crea el repositorio privado con un `data.json` inicial con este contenido:

   ```json
   {"app":"dashboard-personal-sync","schemaVersion":2,"subjects":[],"blocks":[],"exceptions":[],"milestones":[],"gymRoutine":[],"gymLog":[],"prefs":{"gymUrl":{"value":"","updatedAt":0}}}
   ```

2. Genera un token (ver «Token de acceso» más abajo).
3. En la app: Ajustes → Sincronización → Configurar sincronización. Introduce propietario, repositorio y token.
4. Repite en cada dispositivo. Si dos dispositivos ya tenían datos, la app pide confirmar y los fusiona.

El token se guarda solo en el `localStorage` del dispositivo; no entra en backups, en IndexedDB ni en el repositorio.
En cada registro prevalece la versión más reciente y los borrados se propagan. Con la sincronización conectada,
**Vaciar datos** y **Importar backup** también se propagan, y **Cargar datos de ejemplo** queda bloqueado.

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
```

Abre `http://localhost:8000/`. Parámetros de vista previa: `?now=YYYY-MM-DDTHH:mm` congela el reloj y
`?sync=idle|syncing|pending|offline|error` simula la interfaz de sincronización sin tocar la red.
Las reglas para la capa visual están en `DESIGN_CONTRACT.md`.
