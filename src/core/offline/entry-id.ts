import { uuidv7 } from '@/core/utils/uuid';

const HEX_BASE = 16;
const LAST_HEX_DIGIT = HEX_BASE - 1;
const UUID_GROUPS = [8, 4, 4, 4, 12] as const;

/** El UUID siguiente en orden de texto: suma 1 a sus dígitos hexadecimales (con acarreo) y conserva los guiones. */
function incrementUuid(id: string): string {
  const digits = id.replace(/-/g, '').split('');
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    const value = Number.parseInt(digits[index] ?? '0', HEX_BASE);
    if (value < LAST_HEX_DIGIT) {
      digits[index] = (value + 1).toString(HEX_BASE);
      break;
    }
    digits[index] = '0';
  }
  const hex = digits.join('');
  let start = 0;
  return UUID_GROUPS.map((length) => {
    const group = hex.slice(start, start + length);
    start += length;
    return group;
  }).join('-');
}

/**
 * Un generador de ids de fila de la cola que SIEMPRE da uno mayor (como texto) que el anterior, aunque se pida dentro del mismo
 * milisegundo o el reloj retroceda. El orden de la cola desempata por id cuando dos filas tienen la misma milésima de creación
 * (`compareEntries`: «UUIDv7: también por creación»), pero `uuidv7` rellena el resto con azar y dentro de un milisegundo no
 * ordena: tres escrituras seguidas de la misma comida (marcar, desmarcar, marcar) podían salir del dispositivo cambiadas de
 * sitio. Si el candidato no supera al último, se devuelve el último más uno (RFC 9562, contador monótono). `next` se inyecta
 * para probarlo.
 */
export function createEntryIdGenerator(next: () => string = uuidv7): () => string {
  let last = '';
  return () => {
    const candidate = next();
    const id = candidate > last ? candidate : incrementUuid(last);
    last = id;
    return id;
  };
}

/** El generador de los ids de fila de la cola de este proceso (compartido por todas las cuentas y sesiones). */
export const nextEntryId = createEntryIdGenerator(() => uuidv7());
