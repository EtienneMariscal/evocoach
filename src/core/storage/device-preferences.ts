import { getItemAsync, setItemAsync } from 'expo-secure-store';

/**
 * Preferencias de ESTE dispositivo (no de la cuenta): el tema, mientras no haya más. Se guardan en `expo-secure-store`, que
 * ya está en la app para la sesión (ADR 0014), en vez de añadir un almacén nuevo con su módulo nativo; no son secretas, así que
 * que estén cifradas es indiferente. Cuando T6.2 traiga SQLite (con `expo-sqlite/kv-store`), solo cambia este fichero.
 *
 * Sin variante web: la web es la landing (ADR 0019) y no usa estas preferencias.
 *
 * Una clave nueva se añade a `DevicePreferenceKey`. Lo que se lee de aquí NO es de fiar (el almacén puede estar corrupto o
 * ser de otra versión): quien lo lee lo valida (`parseThemeChoice`).
 */
export type DevicePreferenceKey = 'theme';

const KEY_PREFIX = 'evocoach.pref.';

/** El valor guardado, o `null` si no hay. Lanza si el almacén falla: quien llama decide qué hacer. */
export function readDevicePreference(key: DevicePreferenceKey): Promise<string | null> {
  return getItemAsync(`${KEY_PREFIX}${key}`);
}

/** Guarda el valor. Lanza si el almacén falla. */
export function writeDevicePreference(key: DevicePreferenceKey, value: string): Promise<void> {
  return setItemAsync(`${KEY_PREFIX}${key}`, value);
}
