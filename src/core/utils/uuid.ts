import { getRandomBytes } from 'expo-crypto';

const UUID_BYTES = 16;
const TIMESTAMP_BYTES = 6;
const RANDOM_BYTES = UUID_BYTES - TIMESTAMP_BYTES;
const BYTE_VALUES = 256;
const MAX_TIMESTAMP = 2 ** (8 * TIMESTAMP_BYTES) - 1;
/** El byte 6 lleva la versión (7) en sus 4 bits altos, y el 8 la variante (10) en sus 2 altos. */
const VERSION_BYTE = 6;
const VARIANT_BYTE = 8;
const VERSION_7 = 0x70;
const VARIANT_RFC_9562 = 0x80;
const LOW_NIBBLE = 0x0f;
const LOW_SIX_BITS = 0x3f;

const toHex = (byte: number) => byte.toString(16).padStart(2, '0');

/**
 * Un UUID versión 7 (RFC 9562): 48 bits de milisegundos Unix (el más significativo primero, así los UUID se ordenan por
 * hora de creación y los índices de la base crecen por el final) y 74 bits aleatorios. Es el `id` que genera el DISPOSITIVO en
 * los registros del cliente (`meal_completions`, `workout_logs`…): la clave que hace idempotente reenviar la misma escritura.
 *
 * Los bytes aleatorios salen de `expo-crypto` (nativo, criptográfico): `crypto.getRandomValues` no existe en Hermes. Sin
 * contador monótono dentro del mismo milisegundo: el orden entre dos ids del mismo milisegundo es el azar, y nada lo necesita.
 * `now` y `randomBytes` se pueden inyectar para probarlo.
 */
export function uuidv7(
  now: number = Date.now(),
  randomBytes: (count: number) => Uint8Array = getRandomBytes,
): string {
  if (!Number.isInteger(now) || now < 0 || now > MAX_TIMESTAMP) {
    throw new RangeError('uuidv7: the timestamp is out of range');
  }
  const random = randomBytes(RANDOM_BYTES);
  if (random.length !== RANDOM_BYTES) {
    throw new RangeError('uuidv7: the random source returned the wrong number of bytes');
  }

  const bytes = new Uint8Array(UUID_BYTES);
  const view = new DataView(bytes.buffer);
  let rest = now;
  for (let index = TIMESTAMP_BYTES - 1; index >= 0; index -= 1) {
    view.setUint8(index, rest % BYTE_VALUES);
    rest = Math.floor(rest / BYTE_VALUES);
  }
  bytes.set(random, TIMESTAMP_BYTES);
  view.setUint8(VERSION_BYTE, VERSION_7 | (view.getUint8(VERSION_BYTE) & LOW_NIBBLE));
  view.setUint8(VARIANT_BYTE, VARIANT_RFC_9562 | (view.getUint8(VARIANT_BYTE) & LOW_SIX_BITS));

  const hex = Array.from(bytes, toHex).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
