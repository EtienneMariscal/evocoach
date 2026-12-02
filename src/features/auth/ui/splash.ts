import { hideAsync, preventAutoHideAsync } from 'expo-splash-screen';

import { logger } from '@/core/logging';

/**
 * La pantalla de carga nativa se mantiene puesta mientras no se sepa si hay sesión: así el primer fotograma que ve la persona
 * ya es el definitivo (la app o el login), sin pasar por una pantalla equivocada. Se llama una vez, al cargar el módulo del
 * layout raíz, ANTES del primer render. Si el módulo nativo no está disponible (p. ej. en pruebas) no pasa nada.
 *
 * El rechazo no tira nada: el caso esperado (la pantalla de carga ya estaba oculta, p. ej. tras un Fast Refresh) es inocuo. Se
 * deja constancia como aviso (miga de pan, no evento) porque si fallara de verdad en un arranque en frío se vería un fotograma
 * vacío hasta que se lea la sesión, y ese rastro explica el parpadeo.
 */
export function holdSplash(): void {
  preventAutoHideAsync().catch((error: unknown) => {
    logger.warn('boot.splash_hold_failed', error);
  });
}

/** La quita. Se llama cuando la sesión deja de estar en `loading`. */
export function releaseSplash(): void {
  hideAsync().catch((error: unknown) => {
    logger.warn('boot.splash_release_failed', error);
  });
}
