import { hideAsync, preventAutoHideAsync } from 'expo-splash-screen';

/**
 * La pantalla de carga nativa se mantiene puesta mientras no se sepa si hay sesión: así el primer fotograma que ve la persona
 * ya es el definitivo (la app o el login), sin pasar por una pantalla equivocada. Se llama una vez, al cargar el módulo del
 * layout raíz, ANTES del primer render. Si el módulo nativo no está disponible (p. ej. en pruebas) no pasa nada.
 *
 * El rechazo se ignora a propósito y SIN registrarlo: el caso esperado (la pantalla de carga ya estaba oculta, p. ej. tras un
 * Fast Refresh) es inocuo. Si fallara de verdad en un arranque en frío, la pantalla de carga se quitaría sola y se vería un
 * fotograma vacío hasta que se lea la sesión. TODO(T2.10): registrar el fallo con el `logger` cuando exista.
 */
export function holdSplash(): void {
  preventAutoHideAsync().catch(() => undefined);
}

/** La quita. Se llama cuando la sesión deja de estar en `loading`. */
export function releaseSplash(): void {
  hideAsync().catch(() => undefined);
}
