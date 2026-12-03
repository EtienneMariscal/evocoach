/**
 * La preferencia de tema de la persona: `system` sigue el ajuste del móvil; `light` y `dark` lo fuerzan. Es la misma lista que
 * `ThemePreference` del sistema de diseño, repetida aquí porque `domain/` es TypeScript puro y no puede importar `src/ui`.
 */
export const THEME_CHOICES = ['system', 'light', 'dark'] as const;

export type ThemeChoice = (typeof THEME_CHOICES)[number];

/** Lo que se usa si no hay nada guardado o lo guardado no vale. */
export const DEFAULT_THEME_CHOICE: ThemeChoice = 'system';

/** Un valor leído del almacén (no es de fiar) a una opción, o `null` si no es una de las tres. */
export function parseThemeChoice(raw: unknown): ThemeChoice | null {
  return THEME_CHOICES.find((choice) => choice === raw) ?? null;
}
