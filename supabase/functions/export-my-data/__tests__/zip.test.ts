import { crc32 } from 'node:zlib';

import { zip, type ZipEntry } from '../zip';

const AT = new Date('2026-12-27T18:45:31Z');
const text = (value: string) => new TextEncoder().encode(value);

/** Lee un .zip como lo haría un programa: por el índice del final. La suma de cada archivo la calcula Node. */
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const total = view.getUint16(end + 10, true);
  expect(view.getUint16(end + 8, true)).toBe(total);
  const indexStart = view.getUint32(end + 16, true);
  let at = indexStart;
  const files = Array.from({ length: total }, () => {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    // La cabecera de delante del archivo dice lo mismo que su entrada del índice.
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(bytes.slice(local + 4, local + 30)).toEqual(bytes.slice(at + 6, at + 32));
    const start = local + 30 + nameLength;
    expect(new TextDecoder().decode(bytes.subarray(local + 30, start))).toBe(name);
    const data = bytes.slice(start, start + size);
    expect(view.getUint32(at + 16, true)).toBe(crc32(data));
    expect(view.getUint32(at + 20, true)).toBe(size);
    const file = {
      name,
      data,
      version: view.getUint16(at + 6, true),
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      time: view.getUint16(at + 12, true),
      date: view.getUint16(at + 14, true),
    };
    at += 46 + nameLength;
    return file;
  });
  expect(view.getUint32(end + 12, true)).toBe(at - indexStart);
  expect(at).toBe(end);
  return files;
}

describe('zip', () => {
  it('guarda cada archivo entero, en su orden, con su nombre y su suma', () => {
    const entries: ZipEntry[] = [
      { name: 'LEEME.txt', data: text('Hola, José') },
      { name: 'csv/vacío.csv', data: new Uint8Array(0) },
      { name: 'foto.jpg', data: Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256) },
    ];
    expect(unzip(zip(entries, AT)).map(({ name, data }) => ({ name, data }))).toEqual(entries);
  });

  it('dice que los nombres van en UTF-8, que no comprime y cuándo se hizo', () => {
    expect(unzip(zip([{ name: 'ñ', data: text('x') }], AT))[0]).toMatchObject({
      version: 20,
      flags: 0x0800,
      method: 0,
      // 18:45:30 (de dos en dos segundos) y 27 de diciembre de 2026, contando desde 1980.
      time: 18 * 2048 + 45 * 32 + 15,
      date: 46 * 512 + 12 * 32 + 27,
    });
  });

  it('sin archivos sigue siendo un .zip', () => {
    expect(unzip(zip([], AT))).toEqual([]);
  });
});
