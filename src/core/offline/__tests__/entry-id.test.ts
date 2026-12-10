import { createEntryIdGenerator } from '../entry-id';

const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Un origen que da los ids tal cual, uno por llamada. */
const sequence = (...ids: string[]) => {
  const queue = [...ids];
  return () => queue.shift() ?? '';
};

describe('createEntryIdGenerator', () => {
  it('deja pasar un id que ya es mayor que el anterior, sin tocarlo', () => {
    const next = createEntryIdGenerator(
      sequence('0193c3a4-0000-7000-8000-000000000001', '0193c3a4-0001-7000-8000-000000000000'),
    );
    expect(next()).toBe('0193c3a4-0000-7000-8000-000000000001');
    expect(next()).toBe('0193c3a4-0001-7000-8000-000000000000');
  });

  it('dentro del mismo milisegundo, un id que el azar deja MENOR se sustituye por el anterior más uno', () => {
    const next = createEntryIdGenerator(
      sequence('0193c3a4-0000-7fff-bfff-000000000f05', '0193c3a4-0000-7000-8000-000000000000'),
    );
    const first = next();
    const second = next();
    expect(second).toBe('0193c3a4-0000-7fff-bfff-000000000f06');
    expect(second > first).toBe(true);
  });

  it('un id IGUAL al anterior también avanza (nunca repite)', () => {
    const same = '0193c3a4-0000-7123-8456-0000000000aa';
    const next = createEntryIdGenerator(sequence(same, same, same));
    expect([next(), next(), next()]).toEqual([
      same,
      '0193c3a4-0000-7123-8456-0000000000ab',
      '0193c3a4-0000-7123-8456-0000000000ac',
    ]);
  });

  it('suma uno a cada dígito hexadecimal, incluidos 9 → a y e → f', () => {
    for (const [from, to] of [
      ['0', '1'],
      ['8', '9'],
      ['9', 'a'],
      ['d', 'e'],
      ['e', 'f'],
    ] as const) {
      const id = `0193c3a4-0000-7000-8000-00000000000${from}`;
      const next = createEntryIdGenerator(sequence(id, id));
      next();
      expect(next()).toBe(`0193c3a4-0000-7000-8000-00000000000${to}`);
    }
  });

  it('si el reloj retrocede sigue creciendo (un id de un milisegundo anterior no gana)', () => {
    const next = createEntryIdGenerator(
      sequence('0193c3a4-0010-7000-8000-000000000000', '0193c3a4-0005-7fff-bfff-ffffffffffff'),
    );
    const first = next();
    const second = next();
    expect(second > first).toBe(true);
    expect(second).toBe('0193c3a4-0010-7000-8000-000000000001');
  });

  it('el acarreo pasa de un dígito al siguiente y de un grupo a otro, y conserva los guiones', () => {
    const next = createEntryIdGenerator(
      sequence('0193c3a4-0000-7000-8000-0000000000ff', '0193c3a4-0000-7000-8000-0000000000ff'),
    );
    next();
    expect(next()).toBe('0193c3a4-0000-7000-8000-000000000100');
    const crossing = createEntryIdGenerator(
      sequence('0193c3a4-0000-7000-8000-ffffffffffff', '0193c3a4-0000-7000-8000-ffffffffffff'),
    );
    crossing();
    expect(crossing()).toBe('0193c3a4-0000-7000-8001-000000000000');
  });

  it('una ráfaga de ids en el mismo milisegundo con azar decreciente sale estrictamente creciente', () => {
    let counter = 0xffff;
    const next = createEntryIdGenerator(() => {
      counter -= 1;
      return `0193c3a4-0000-7000-8000-${counter.toString(16).padStart(12, '0')}`;
    });
    const ids = Array.from({ length: 50 }, () => next());
    for (let index = 1; index < ids.length; index += 1) {
      expect((ids[index] ?? '') > (ids[index - 1] ?? '')).toBe(true);
    }
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(UUID_FORMAT);
    }
  });

  it('por defecto usa uuidv7 (da UUID versión 7 válidos y crecientes)', () => {
    const next = createEntryIdGenerator();
    const ids = Array.from({ length: 20 }, () => next());
    for (let index = 0; index < ids.length; index += 1) {
      expect(ids[index]).toMatch(UUID_FORMAT);
      if (index > 0) {
        expect((ids[index] ?? '') > (ids[index - 1] ?? '')).toBe(true);
      }
    }
  });
});
