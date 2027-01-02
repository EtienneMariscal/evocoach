/**
 * Las páginas de la web que la app enlaza (T9.8): Google Play exige la política de privacidad dentro de la app, no solo en la ficha.
 *
 * Es la dirección definitiva, con `www` (la otra redirige), y no una variable del entorno: sin ella la app saldría sin el enlace y
 * nadie lo notaría hasta la revisión. Las rutas son las de `web/src/legal/`: no se cambian sin dejar allí una redirección, porque las
 * versiones ya instaladas seguirán abriendo estas.
 */
const WEBSITE = 'https://www.evocoach.es';

export type LegalPage = 'terms' | 'privacy' | 'support';

export const LEGAL_PAGE_URL: Readonly<Record<LegalPage, string>> = {
  terms: `${WEBSITE}/terminos`,
  privacy: `${WEBSITE}/privacidad`,
  support: `${WEBSITE}/soporte`,
};
