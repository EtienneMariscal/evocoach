import {
  DEFAULT_MEASUREMENT_TYPE,
  MEASUREMENT_DECIMALS,
  MEASUREMENT_RANGES,
  MEASUREMENT_TYPES,
  MEASUREMENT_UNITS,
  isMeasurementType,
  measurementOn,
  sortMeasurementEntries,
  summarizeMeasurement,
  withMeasurement,
  withoutMeasurement,
  type MeasurementEntry,
  type MeasurementType,
} from '../measurements';

const entry = (
  type: MeasurementType,
  localDate: string,
  value: number,
  id = `${type}-${localDate}`,
): MeasurementEntry => ({ id, type, localDate, value });

describe('los tipos de medida', () => {
  it('son los del enum menos el peso, en el orden en que se enseñan', () => {
    expect(MEASUREMENT_TYPES).toEqual(['waist', 'hip', 'chest', 'arm', 'thigh', 'body_fat_pct']);
  });

  it('isMeasurementType reconoce esos tipos y nada más (ni el peso)', () => {
    for (const type of MEASUREMENT_TYPES) {
      expect(isMeasurementType(type)).toBe(true);
    }
    for (const other of ['weight', 'Waist', '', 'cintura', undefined, null, 3]) {
      expect(isMeasurementType(other)).toBe(false);
    }
  });

  it('el tipo por defecto es uno de ellos', () => {
    expect(DEFAULT_MEASUREMENT_TYPE).toBe('waist');
    expect(isMeasurementType(DEFAULT_MEASUREMENT_TYPE)).toBe(true);
  });

  it('todos van en centímetros salvo la grasa, que es un porcentaje', () => {
    expect(MEASUREMENT_UNITS).toEqual({
      waist: 'cm',
      hip: 'cm',
      chest: 'cm',
      arm: 'cm',
      thigh: 'cm',
      body_fat_pct: 'percent',
    });
  });

  it('los rangos son los de body_measurements_value_range (migración 008)', () => {
    expect(MEASUREMENT_RANGES).toEqual({
      waist: { min: 20, max: 300 },
      hip: { min: 20, max: 300 },
      chest: { min: 20, max: 300 },
      arm: { min: 5, max: 100 },
      thigh: { min: 10, max: 150 },
      body_fat_pct: { min: 1, max: 75 },
    });
  });

  it('se guardan con dos decimales, como numeric(6, 2)', () => {
    expect(MEASUREMENT_DECIMALS).toBe(2);
  });
});

describe('sortMeasurementEntries', () => {
  it('ordena del día más reciente al más antiguo sin tocar la lista original', () => {
    const original = [
      entry('waist', '2026-11-20', 82),
      entry('waist', '2026-12-08', 80.4),
      entry('waist', '2026-12-02', 81),
    ];
    const sorted = sortMeasurementEntries(original);
    expect(sorted.map((item) => item.localDate)).toEqual([
      '2026-12-08',
      '2026-12-02',
      '2026-11-20',
    ]);
    expect(original.map((item) => item.localDate)).toEqual([
      '2026-11-20',
      '2026-12-08',
      '2026-12-02',
    ]);
  });

  it('con dos del mismo día no las mueve de sitio', () => {
    const a = entry('waist', '2026-12-02', 81, 'a');
    const b = entry('hip', '2026-12-02', 95, 'b');
    expect(sortMeasurementEntries([a, b]).map((item) => item.id)).toEqual(['a', 'b']);
    expect(sortMeasurementEntries([b, a]).map((item) => item.id)).toEqual(['b', 'a']);
  });
});

describe('measurementOn', () => {
  const entries = [entry('waist', '2026-12-02', 81), entry('hip', '2026-12-02', 95)];

  it('encuentra la medida de ESE tipo en ESE día', () => {
    expect(measurementOn(entries, 'hip', '2026-12-02')?.value).toBe(95);
    expect(measurementOn(entries, 'waist', '2026-12-02')?.value).toBe(81);
  });

  it('otro tipo o otro día no cuenta', () => {
    expect(measurementOn(entries, 'chest', '2026-12-02')).toBeUndefined();
    expect(measurementOn(entries, 'waist', '2026-12-03')).toBeUndefined();
    expect(measurementOn([], 'waist', '2026-12-02')).toBeUndefined();
  });
});

describe('summarizeMeasurement', () => {
  it('sin medidas del tipo no hay última, anterior ni cambio', () => {
    expect(summarizeMeasurement([], 'waist')).toEqual({
      latest: null,
      previous: null,
      change: null,
    });
    expect(summarizeMeasurement([entry('hip', '2026-12-02', 95)], 'waist')).toEqual({
      latest: null,
      previous: null,
      change: null,
    });
  });

  it('con una sola hay última pero ni anterior ni cambio', () => {
    const only = entry('waist', '2026-12-02', 81);
    expect(summarizeMeasurement([only], 'waist')).toEqual({
      latest: only,
      previous: null,
      change: null,
    });
  });

  it('la última y la anterior son las dos más recientes, aunque lleguen desordenadas', () => {
    const entries = [
      entry('waist', '2026-11-20', 84),
      entry('waist', '2026-12-08', 80.4),
      entry('waist', '2026-12-02', 81),
    ];
    const summary = summarizeMeasurement(entries, 'waist');
    expect(summary.latest?.localDate).toBe('2026-12-08');
    expect(summary.previous?.localDate).toBe('2026-12-02');
    expect(summary.change).toBe(-0.6);
  });

  it('resta en centésimas enteras: 81,3 − 81,1 es 0,2 y no 0,2000…1', () => {
    const entries = [entry('waist', '2026-12-01', 81.1), entry('waist', '2026-12-02', 81.3)];
    expect(summarizeMeasurement(entries, 'waist').change).toBe(0.2);
    const more = [entry('arm', '2026-12-01', 30.07), entry('arm', '2026-12-02', 30.14)];
    expect(summarizeMeasurement(more, 'arm').change).toBe(0.07);
  });

  it('un aumento es positivo y que no cambie es 0', () => {
    expect(
      summarizeMeasurement(
        [entry('thigh', '2026-12-01', 55), entry('thigh', '2026-12-02', 56.5)],
        'thigh',
      ).change,
    ).toBe(1.5);
    expect(
      summarizeMeasurement(
        [entry('thigh', '2026-12-01', 55), entry('thigh', '2026-12-02', 55)],
        'thigh',
      ).change,
    ).toBe(0);
  });

  it('ignora las medidas de otros tipos aunque estén mezcladas', () => {
    const entries = [
      entry('waist', '2026-12-01', 82),
      entry('hip', '2026-12-05', 99),
      entry('waist', '2026-12-02', 81),
      entry('hip', '2026-12-06', 100),
    ];
    const summary = summarizeMeasurement(entries, 'waist');
    expect(summary.latest?.id).toBe('waist-2026-12-02');
    expect(summary.previous?.id).toBe('waist-2026-12-01');
    expect(summary.change).toBe(-1);
  });
});

describe('withMeasurement / withoutMeasurement', () => {
  it('withMeasurement añade la medida de un tipo y día que no tenía y deja el historial del más reciente al más antiguo', () => {
    const input = [entry('waist', '2026-12-08', 80), entry('waist', '2026-12-01', 82)];

    expect(
      withMeasurement(input, entry('waist', '2026-12-05', 81)).map((e) => e.localDate),
    ).toEqual(['2026-12-08', '2026-12-05', '2026-12-01']);
    expect(input).toHaveLength(2);
  });

  it('withMeasurement sustituye SOLO la de ese tipo y día (otro tipo el mismo día no se toca)', () => {
    const input = [entry('waist', '2026-12-01', 82), entry('hip', '2026-12-01', 96)];

    const next = withMeasurement(input, entry('waist', '2026-12-01', 80, 'otro'));

    expect(next).toHaveLength(2);
    expect(next).toContainEqual(entry('waist', '2026-12-01', 80, 'otro'));
    expect(next).toContainEqual(entry('hip', '2026-12-01', 96));
  });

  it('withoutMeasurement quita solo la de ese tipo y día, y no modifica la entrada', () => {
    const input = [entry('waist', '2026-12-01', 82), entry('hip', '2026-12-01', 96)];

    expect(withoutMeasurement(input, 'waist', '2026-12-01')).toEqual([
      entry('hip', '2026-12-01', 96),
    ]);
    expect(withoutMeasurement(input, 'waist', '2026-12-02')).toEqual(input);
    expect(input).toHaveLength(2);
  });
});
