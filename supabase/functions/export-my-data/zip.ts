// Un .zip en memoria, sin comprimir: las fotos ya son JPEG y los datos ocupan poco. Sin zip64: cada archivo no llega a 50 MB ni a 65 535 entradas.

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const LOCAL_HEADER = 30;
const CENTRAL_HEADER = 46;
const END = 22;
const VERSION = 20;
const UTF8_NAMES = 0x0800;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Hora y fecha en el formato de MS-DOS, el del .zip: segundos de dos en dos y años desde 1980. Va en UTC. */
function dosTime(at: Date): { time: number; date: number } {
  return {
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
    date: ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
  };
}

export function zip(entries: readonly ZipEntry[], at: Date): Uint8Array {
  const files = entries.map(({ name, data }) => ({
    name: new TextEncoder().encode(name),
    data,
    crc: crc32(data),
  }));
  const size = files.reduce(
    (total, { name, data }) =>
      total + LOCAL_HEADER + CENTRAL_HEADER + 2 * name.length + data.length,
    END,
  );
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  const { time, date } = dosTime(at);
  let offset = 0;

  // Lo que comparten la cabecera de cada archivo y su entrada del índice.
  const common = (start: number, file: (typeof files)[number]): void => {
    view.setUint16(start, VERSION, true);
    view.setUint16(start + 2, UTF8_NAMES, true);
    view.setUint16(start + 6, time, true);
    view.setUint16(start + 8, date, true);
    view.setUint32(start + 10, file.crc, true);
    view.setUint32(start + 14, file.data.length, true);
    view.setUint32(start + 18, file.data.length, true);
    view.setUint16(start + 22, file.name.length, true);
  };

  const starts = files.map((file) => {
    const start = offset;
    view.setUint32(start, 0x04034b50, true);
    common(start + 4, file);
    out.set(file.name, start + LOCAL_HEADER);
    out.set(file.data, start + LOCAL_HEADER + file.name.length);
    offset += LOCAL_HEADER + file.name.length + file.data.length;
    return start;
  });
  const index = offset;
  files.forEach((file, position) => {
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, VERSION, true);
    common(offset + 6, file);
    view.setUint32(offset + 42, starts[position] ?? 0, true);
    out.set(file.name, offset + CENTRAL_HEADER);
    offset += CENTRAL_HEADER + file.name.length;
  });
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 8, files.length, true);
  view.setUint16(offset + 10, files.length, true);
  view.setUint32(offset + 12, offset - index, true);
  view.setUint32(offset + 16, index, true);
  return out;
}
