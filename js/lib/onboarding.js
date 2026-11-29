// Primer uso (CC-052): cuándo se muestra y cómo se navega por sus pasos. Lógica pura.

export const ONBOARDING_STEPS = 3;
export const ONBOARDING_FLAG = 'onboarded';

/** Sin asignaturas, eventos ni actividades (la misma noción de «vacío» que usa la app para sus estados vacíos). */
export const isEmptyData = (state) => ['subjects', 'events', 'activities'].every((key) => (state[key]?.length ?? 0) === 0);

/**
 * Se muestra solo en el primer uso: nunca visto, sin datos y sin sincronización conectada (con ella los datos pueden estar
 * a punto de llegar de la nube). Quien ya tiene datos no necesita presentación: se marca como visto sin mostrarla.
 */
export function onboardingDecision({ seen, empty, connected }) {
  if (seen) return 'skip';
  if (!empty || connected) return 'mark';
  return 'show';
}

/** Paso resultante de moverse `delta` pasos (acotado a 1…ONBOARDING_STEPS). */
export const stepAfter = (step, delta) => Math.min(ONBOARDING_STEPS, Math.max(1, step + delta));
