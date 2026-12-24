import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';
import { useEffect } from 'react';

import { logger } from '@/core/logging';

/**
 * Lo que tarda en levantarse el bloqueo al dejar de hacer falta. Cubre la animación de salida (la foto aún se ve mientras se va) y evita
 * quitarlo y ponerlo al pasar de una foto a otra, que en algunos móviles hace parpadear la pantalla.
 */
export const RELEASE_DELAY_MS = 500;

let activations = 0;

/**
 * Impide las capturas y las grabaciones de pantalla mientras `active` sea cierto, y deja en blanco la miniatura de «apps recientes» (en Android,
 * `FLAG_SECURE`; T9.12, ADR 0087). Vale para TODA la ventana, no solo para quien lo pide. Es el único fichero que importa `expo-screen-capture`.
 *
 * Cada activación lleva su propia clave: el bloqueo sigue mientras quede una viva, y la que se levanta tarde no quita el de quien acaba de
 * pedirlo. Si el móvil no puede bloquear, se registra y la pantalla sigue: la foto es de quien la mira o de alguien que le dio permiso.
 */
export function usePreventScreenCapture(active: boolean): void {
  useEffect(() => {
    if (!active) {
      return;
    }
    activations += 1;
    const key = `evocoach-${activations}`;
    preventScreenCaptureAsync(key).catch((error: unknown) => {
      logger.error('media.capture_block_failed', error);
    });
    return () => {
      setTimeout(() => {
        allowScreenCaptureAsync(key).catch((error: unknown) => {
          logger.warn('media.capture_release_failed', error);
        });
      }, RELEASE_DELAY_MS);
    };
  }, [active]);
}
