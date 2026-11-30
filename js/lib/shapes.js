// Forma por categoría (AG-013): la categoría no se distingue solo por color. La forma sale del índice de color (1–12).
// Lógica pura; CSS dibuja cada forma por `data-shape` (clip-path) y el color por `--cat-color`.

export const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'plus', 'hexagon'];

/** Forma de un color de categoría (1–12) o null si no es válido. 12 colores → 6 formas, cada forma sirve a dos colores. */
export function shapeOf(color) {
  const n = Number(color);
  if (!Number.isInteger(n) || n < 1) return null;
  return SHAPES[(n - 1) % SHAPES.length];
}
