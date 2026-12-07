import { getRandomBytes } from 'expo-crypto';

import { uuidv7 } from '../uuid';

jest.mock('expo-crypto', () => ({ getRandomBytes: jest.fn() }));

const mockRandomBytes = jest.mocked(getRandomBytes);

const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const filled = (value: number) => () => new Uint8Array(10).fill(value);

describe('uuidv7', () => {
  it('pone los 48 bits de milisegundos primero, el más significativo delante', () => {
    expect(uuidv7(0x0123456789ab, filled(0))).toBe('01234567-89ab-7000-8000-000000000000');
  });

  it('pone la versión 7 y la variante 10 y deja pasar los demás bits aleatorios', () => {
    expect(uuidv7(0x0123456789ab, filled(0xff))).toBe('01234567-89ab-7fff-bfff-ffffffffffff');
    // Versión y variante pisan los 4 bits altos del byte 6 (0xfa → 7a) y los 2 altos del byte 8 (0xe5 → a5).
    const random = Uint8Array.from([0xfa, 0xbc, 0xe5, 0xde, 0xf0, 0x12, 0x34, 0x56, 0x78, 0x9a]);
    expect(uuidv7(0x0123456789ab, () => random)).toBe('01234567-89ab-7abc-a5de-f0123456789a');
  });

  it('acepta los extremos del reloj de 48 bits y rechaza lo que no cabe', () => {
    expect(uuidv7(0, filled(0))).toBe('00000000-0000-7000-8000-000000000000');
    expect(uuidv7(2 ** 48 - 1, filled(0))).toBe('ffffffff-ffff-7000-8000-000000000000');
    for (const bad of [-1, 2 ** 48, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => uuidv7(bad, filled(0))).toThrow(RangeError);
    }
  });

  it('pide exactamente 10 bytes y rechaza una fuente que da otros', () => {
    const source = jest.fn(filled(1));
    uuidv7(1, source);
    expect(source).toHaveBeenCalledTimes(1);
    expect(source).toHaveBeenCalledWith(10);

    expect(() => uuidv7(1, () => new Uint8Array(9))).toThrow(RangeError);
    expect(() => uuidv7(1, () => new Uint8Array(11))).toThrow(RangeError);
  });

  it('un id posterior se ordena después como texto (por eso los índices crecen por el final)', () => {
    const earlier = uuidv7(1_700_000_000_000, filled(0xff));
    const later = uuidv7(1_700_000_000_001, filled(0));
    expect(earlier < later).toBe(true);
  });

  it('por defecto usa el reloj y la fuente aleatoria de expo-crypto', () => {
    const instant = Date.parse('2026-12-07T10:00:00.000Z');
    jest.useFakeTimers().setSystemTime(instant);
    mockRandomBytes.mockReturnValueOnce(new Uint8Array(10).fill(0xab));

    const id = uuidv7();

    jest.useRealTimers();
    const hex = instant.toString(16).padStart(12, '0');
    expect(mockRandomBytes).toHaveBeenCalledWith(10);
    expect(id).toMatch(UUID_FORMAT);
    expect(id).toBe(`${hex.slice(0, 8)}-${hex.slice(8)}-7bab-abab-abababababab`);
  });
});
