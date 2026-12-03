import { logger } from '@/core/logging';
import { readDevicePreference, writeDevicePreference } from '@/core/storage/device-preferences';

import { parseThemeChoice, type ThemeChoice } from '../domain/theme-choice';

/**
 * Cola de escrituras: cada una espera a la anterior, así que la ÚLTIMA elección es la que queda en el disco aunque la persona
 * cambie de opción dos veces seguidas (las llamadas al módulo nativo no garantizan terminar en el orden en que salen).
 * Nunca se rechaza: cada escritura recoge su propio fallo.
 */
let writeQueue: Promise<void> = Promise.resolve();

/**
 * Los ajustes guardados en este dispositivo. Ninguna operación lanza ni enseña un error a la persona: si el almacén falla, la
 * app sigue con el valor por defecto (al leer) o con el valor elegido solo durante esta sesión (al guardar), y el fallo queda en
 * el registro sin datos.
 */
export const settingsRepository = {
  /** El tema guardado, o `null` si no hay, no vale o el almacén falla. */
  async readTheme(): Promise<ThemeChoice | null> {
    try {
      return parseThemeChoice(await readDevicePreference('theme'));
    } catch (error) {
      logger.warn('settings.theme_read_failed', error);
      return null;
    }
  },

  writeTheme(choice: ThemeChoice): Promise<void> {
    const write = async (): Promise<void> => {
      try {
        await writeDevicePreference('theme', choice);
      } catch (error) {
        logger.warn('settings.theme_write_failed', error);
      }
    };
    writeQueue = writeQueue.then(write);
    return writeQueue;
  },
};
