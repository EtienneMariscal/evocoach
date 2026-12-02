import {
  WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  deleteItemAsync,
  getItemAsync,
  setItemAsync,
  type SecureStoreOptions,
} from 'expo-secure-store';

/**
 * Almacenamiento de la sesión de Supabase (el JSON con los tokens), cifrado por el Keystore de Android a través de
 * `expo-secure-store`. Lo recibe `createClient` en `auth.storage`.
 *
 * Una sesión ocupa 3–4 KB y SecureStore no está pensado para valores grandes (algunas versiones de iOS rechazan más de
 * 2048 bytes), así que el valor se parte en trozos de `CHUNK_SIZE` caracteres: `<clave>.0`, `<clave>.1`… y una entrada de
 * control `<clave>.n` con el número de trozos y la longitud total. Es la alternativa al patrón `LargeSecureStore` de la
 * documentación de Supabase (AES con la clave en SecureStore y el valor en AsyncStorage): evita dos dependencias, una de
 * ellas nativa, y deja el cifrado en el sistema.
 *
 * Fallar cerrado: si falta un trozo o la longitud no coincide (una escritura interrumpida), no se devuelve un valor a medias:
 * se borra todo y se devuelve `null`, es decir, «no hay sesión». Los errores de SecureStore al escribir se propagan.
 */
const CHUNK_SIZE = 1000;

const OPTIONS: SecureStoreOptions = {
  // Solo con el móvil desbloqueado y sin copia a otros dispositivos.
  keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Tope de trozos (64 KB): un control con más es corrupto y no se obedece. */
const MAX_CHUNKS = 64;

type Control = { chunks: number; length: number; checksum: string };

/** FNV-1a de 32 bits: no es criptográfico, solo detecta trozos de escrituras distintas mezclados. */
function checksum(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const controlKey = (key: string) => `${key}.n`;
const chunkKey = (key: string, index: number) => `${key}.${index}`;

function parseControl(raw: string | null): Control | null {
  if (raw === null) {
    return null;
  }
  const match = /^(\d+):(\d+):([0-9a-f]{8})$/.exec(raw);
  if (match?.[1] === undefined || match[2] === undefined || match[3] === undefined) {
    return null;
  }
  const chunks = Number(match[1]);
  return chunks > MAX_CHUNKS ? null : { chunks, length: Number(match[2]), checksum: match[3] };
}

async function removeAll(key: string, chunks: number): Promise<void> {
  await Promise.all([
    deleteItemAsync(controlKey(key), OPTIONS),
    ...Array.from({ length: chunks }, (_, index) => deleteItemAsync(chunkKey(key, index), OPTIONS)),
  ]);
}

async function readValue(key: string): Promise<string | null> {
  const control = parseControl(await getItemAsync(controlKey(key), OPTIONS));
  if (control === null) {
    return null;
  }
  const parts = await Promise.all(
    Array.from({ length: control.chunks }, (_, index) =>
      getItemAsync(chunkKey(key, index), OPTIONS),
    ),
  );
  const value = parts.every((part): part is string => part !== null) ? parts.join('') : null;
  if (value === null || value.length !== control.length || checksum(value) !== control.checksum) {
    await removeAll(key, control.chunks);
    return null;
  }
  return value;
}

export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    try {
      return await readValue(key);
    } catch {
      // El Keystore no puede descifrar (copia restaurada, clave invalidada): no hay sesión utilizable. Se limpia lo que se
      // pueda y se vuelve al login en vez de impedir el arranque.
      await removeAll(key, MAX_CHUNKS).catch(() => undefined);
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    const previous = parseControl(await getItemAsync(controlKey(key), OPTIONS));
    const chunks: string[] = [];
    for (let start = 0; start < value.length; start += CHUNK_SIZE) {
      chunks.push(value.slice(start, start + CHUNK_SIZE));
    }
    // Primero los trozos y al final el control: una escritura cortada deja un control antiguo que ya no cuadra y se descarta.
    await Promise.all(
      chunks.map((chunk, index) => setItemAsync(chunkKey(key, index), chunk, OPTIONS)),
    );
    await setItemAsync(
      controlKey(key),
      `${chunks.length}:${value.length}:${checksum(value)}`,
      OPTIONS,
    );
    // Los trozos que sobran de un valor anterior más largo.
    if (previous !== null && previous.chunks > chunks.length) {
      await Promise.all(
        Array.from({ length: previous.chunks - chunks.length }, (_, index) =>
          deleteItemAsync(chunkKey(key, chunks.length + index), OPTIONS),
        ),
      );
    }
  },

  async removeItem(key: string): Promise<void> {
    const control = parseControl(await getItemAsync(controlKey(key), OPTIONS));
    await removeAll(key, control?.chunks ?? 0);
  },
};

/** La forma que `createClient` espera en `auth.storage` (la sesión como cadena). */
export type SessionStorage = typeof secureSessionStorage;
