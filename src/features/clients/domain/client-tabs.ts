/**
 * Las pestañas de la ficha de un cliente (plan §5.1, T4.6), en el orden en que se enseñan. TypeScript puro.
 *   - `summary`: cómo va (su semana, su peso, sus medidas y su último check-in) y sus planes vigentes.
 *   - `plans`: sus dietas y rutinas (T4.7 en adelante).
 *   - `tracking` («Progreso»): su peso, medidas, entrenos y fotos, con detalle (T5.10).
 *   - `checkins`: lo que responde cada semana (T7.10).
 */
export const CLIENT_TABS = ['summary', 'plans', 'tracking', 'checkins'] as const;

export type ClientTab = (typeof CLIENT_TABS)[number];

/** La pestaña con la que se abre la ficha. */
export const DEFAULT_CLIENT_TAB: ClientTab = 'summary';
