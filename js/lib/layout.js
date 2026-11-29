// Diseño adaptable (lógica pura): ancho de escritorio y tipo de puntero.

/** A partir de este ancho (px) la interfaz pasa a dos columnas con navegación lateral. */
export const DESKTOP_MIN_WIDTH = 960;
export const LAYOUTS = ['compact', 'regular'];
export const POINTERS = ['fine', 'coarse'];

/** `regular` = escritorio (≥ 960 px); `compact` = móvil y tablet estrecha. */
export const layoutForWidth = (width) => (width >= DESKTOP_MIN_WIDTH ? 'regular' : 'compact');

/** `fine` solo con puntero preciso y con hover (ratón, trackpad); el resto se trata como táctil. */
export const pointerKind = ({ fine = false, hover = false } = {}) => (fine && hover ? 'fine' : 'coarse');
