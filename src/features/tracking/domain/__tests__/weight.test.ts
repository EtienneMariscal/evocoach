import {
  CHART_MAX_POINTS,
  WEIGHT_DECIMALS,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  buildWeightChart,
  sortWeightEntries,
  summarizeWeight,
  weightOn,
  withWeight,
  withoutWeight,
  type ChartBox,
  type WeightEntry,
  weekAverage,
  weightBefore,
} from '../weight';

const entry = (localDate: string, valueKg: number, id = `id-${localDate}`): WeightEntry => ({
  id,
  localDate,
  valueKg,
});

const BOX: ChartBox = { width: 300, height: 100, padding: 10 };

describe('límites del peso', () => {
  it('repiten la restricción de la base de datos (20–500 kg, dos decimales)', () => {
    expect(WEIGHT_MIN_KG).toBe(20);
    expect(WEIGHT_MAX_KG).toBe(500);
    expect(WEIGHT_DECIMALS).toBe(2);
  });
});

describe('sortWeightEntries', () => {
  it('ordena del día más reciente al más antiguo, sea cual sea el orden de entrada', () => {
    const sorted = sortWeightEntries([
      entry('2026-12-02', 71),
      entry('2026-12-09', 70),
      entry('2026-11-30', 72),
    ]);
    expect(sorted.map((item) => item.localDate)).toEqual([
      '2026-12-09',
      '2026-12-02',
      '2026-11-30',
    ]);
  });

  it('ordena por calendario, no por el tamaño del texto (un año antes va después)', () => {
    const sorted = sortWeightEntries([entry('2025-12-31', 80), entry('2026-01-01', 79)]);
    expect(sorted.map((item) => item.localDate)).toEqual(['2026-01-01', '2025-12-31']);
  });

  it('no modifica la lista que recibe', () => {
    const input = [entry('2026-12-01', 71), entry('2026-12-02', 70)];
    const copy = [...input];
    sortWeightEntries(input);
    expect(input).toEqual(copy);
  });

  it('con una lista vacía devuelve una vacía', () => {
    expect(sortWeightEntries([])).toEqual([]);
  });
});

describe('weightOn', () => {
  const entries = [entry('2026-12-09', 70), entry('2026-12-01', 72)];

  it('da el registro de ese día', () => {
    expect(weightOn(entries, '2026-12-01')).toEqual(entry('2026-12-01', 72));
  });

  it('da undefined si ese día no tiene peso', () => {
    expect(weightOn(entries, '2026-12-05')).toBeUndefined();
    expect(weightOn([], '2026-12-05')).toBeUndefined();
  });
});

describe('summarizeWeight', () => {
  it('sin registros no hay nada que resumir', () => {
    expect(summarizeWeight([])).toEqual({ latest: null, previous: null, changeKg: null });
  });

  it('con un solo registro hay último pero ni anterior ni cambio', () => {
    const only = entry('2026-12-09', 70);
    expect(summarizeWeight([only])).toEqual({ latest: only, previous: null, changeKg: null });
  });

  it('compara el último con el anterior, sea cual sea el orden de la lista', () => {
    const summary = summarizeWeight([
      entry('2026-11-01', 75),
      entry('2026-12-09', 72),
      entry('2026-12-02', 73),
    ]);
    expect(summary.latest).toEqual(entry('2026-12-09', 72));
    expect(summary.previous).toEqual(entry('2026-12-02', 73));
    expect(summary.changeKg).toBe(-1);
  });

  it('un aumento sale positivo y no cambiar sale 0', () => {
    expect(summarizeWeight([entry('2026-12-02', 70), entry('2026-12-09', 71.5)]).changeKg).toBe(
      1.5,
    );
    expect(summarizeWeight([entry('2026-12-02', 70), entry('2026-12-09', 70)]).changeKg).toBe(0);
  });

  it('resta en centésimas enteras: 72,4 − 72,1 es 0,3 exacto', () => {
    expect(summarizeWeight([entry('2026-12-02', 72.1), entry('2026-12-09', 72.4)]).changeKg).toBe(
      0.3,
    );
    expect(summarizeWeight([entry('2026-12-02', 72.4), entry('2026-12-09', 72.1)]).changeKg).toBe(
      -0.3,
    );
    expect(summarizeWeight([entry('2026-12-02', 0.1), entry('2026-12-09', 0.3)]).changeKg).toBe(
      0.2,
    );
  });

  it('la resta es en centésimas, no en décimas: 72,45 − 72,11 es 0,34', () => {
    const up = summarizeWeight([entry('2026-12-02', 72.11), entry('2026-12-09', 72.45)]);
    const down = summarizeWeight([entry('2026-12-02', 72.45), entry('2026-12-09', 72.11)]);
    expect(up.changeKg).toBe(0.34);
    expect(down.changeKg).toBe(-0.34);
  });
});

describe('buildWeightChart', () => {
  it('con menos de dos registros no hay línea', () => {
    expect(buildWeightChart([], BOX)).toBeNull();
    expect(buildWeightChart([entry('2026-12-09', 70)], BOX)).toBeNull();
  });

  it('con dos registros el más antiguo va a la izquierda y el más reciente a la derecha, dentro del margen', () => {
    const chart = buildWeightChart([entry('2026-12-11', 72), entry('2026-12-01', 70)], BOX);
    expect(chart?.points.map(({ x, y }) => [x, y])).toEqual([
      [10, 90],
      [290, 10],
    ]);
  });

  it('el eje vertical crece al revés: el más pesado va arriba (y menor)', () => {
    const chart = buildWeightChart([entry('2026-12-01', 72), entry('2026-12-02', 70)], BOX);
    expect(chart?.points[0]?.y).toBe(10);
    expect(chart?.points[1]?.y).toBe(90);
  });

  it('el eje horizontal es el calendario: un hueco de días se ve como hueco', () => {
    const chart = buildWeightChart(
      [entry('2026-12-01', 70), entry('2026-12-02', 71), entry('2026-12-11', 72)],
      BOX,
    );
    expect(chart?.points.map(({ x, y }) => [x, y])).toEqual([
      [10, 90],
      [38, 50],
      [290, 10],
    ]);
  });

  it('cuenta los días entre cambios de mes y de año', () => {
    const chart = buildWeightChart([entry('2026-12-30', 70), entry('2027-01-02', 71)], BOX);
    expect(chart?.points.map(({ x }) => x)).toEqual([10, 290]);
    const middle = buildWeightChart(
      [entry('2026-12-30', 70), entry('2026-12-31', 71), entry('2027-01-02', 72)],
      BOX,
    );
    // 4 días en total: el 31 está a 1/3 del recorrido (10 + 280/3 = 103,3).
    expect(middle?.points.map(({ x }) => x)).toEqual([10, 103.3, 290]);
  });

  it('redondea las coordenadas a una décima', () => {
    const chart = buildWeightChart(
      [entry('2026-12-01', 70), entry('2026-12-02', 71), entry('2026-12-04', 73)],
      BOX,
    );
    expect(chart?.points.map(({ x, y }) => [x, y])).toEqual([
      [10, 90],
      [103.3, 63.3],
      [290, 10],
    ]);
  });

  it('con todos los pesos iguales la línea va por el medio', () => {
    const chart = buildWeightChart([entry('2026-12-01', 70), entry('2026-12-05', 70)], BOX);
    expect(chart?.points.map(({ y }) => y)).toEqual([50, 50]);
    expect(chart?.minKg).toBe(70);
    expect(chart?.maxKg).toBe(70);
  });

  it('dice el mínimo, el máximo y los extremos de lo que dibuja', () => {
    const chart = buildWeightChart(
      [entry('2026-12-05', 69), entry('2026-12-01', 72), entry('2026-12-09', 70.5)],
      BOX,
    );
    expect(chart?.minKg).toBe(69);
    expect(chart?.maxKg).toBe(72);
    expect(chart?.first.localDate).toBe('2026-12-01');
    expect(chart?.last.localDate).toBe('2026-12-09');
  });

  it('da la polilínea como lista de x,y separadas por espacios, del más antiguo al más reciente', () => {
    const chart = buildWeightChart([entry('2026-12-11', 72), entry('2026-12-01', 70)], BOX);
    expect(chart?.polyline).toBe('10,90 290,10');
  });

  it('cada punto lleva el registro que representa', () => {
    const a = entry('2026-12-01', 70, 'a');
    const b = entry('2026-12-02', 71, 'b');
    const chart = buildWeightChart([b, a], BOX);
    expect(chart?.points.map((point) => point.entry.id)).toEqual(['a', 'b']);
  });

  it('solo dibuja los últimos registros cuando hay muchos', () => {
    const many = Array.from({ length: CHART_MAX_POINTS + 10 }, (_, index) => {
      const day = new Date(Date.UTC(2026, 0, 1 + index));
      return entry(day.toISOString().slice(0, 10), 70 + (index % 5));
    });
    const chart = buildWeightChart(many, BOX);
    expect(chart?.points).toHaveLength(CHART_MAX_POINTS);
    expect(chart?.first.localDate).toBe(many[10]?.localDate);
    expect(chart?.last.localDate).toBe(many[many.length - 1]?.localDate);
  });

  it('con justo el máximo de registros los dibuja todos', () => {
    const exact = Array.from({ length: CHART_MAX_POINTS }, (_, index) => {
      const day = new Date(Date.UTC(2026, 0, 1 + index));
      return entry(day.toISOString().slice(0, 10), 70);
    });
    expect(buildWeightChart(exact, BOX)?.points).toHaveLength(CHART_MAX_POINTS);
  });

  it('respeta el tamaño y el margen que se le dan', () => {
    const chart = buildWeightChart([entry('2026-12-01', 70), entry('2026-12-02', 71)], {
      width: 100,
      height: 40,
      padding: 5,
    });
    expect(chart?.points.map(({ x, y }) => [x, y])).toEqual([
      [5, 35],
      [95, 5],
    ]);
  });
});

describe('buildWeightChart · casos límite', () => {
  it('muestra como máximo los últimos 90 registros (el tope de la gráfica)', () => {
    expect(CHART_MAX_POINTS).toBe(90);
  });

  it('dos registros del mismo día (no debería ocurrir) no dan coordenadas inválidas', () => {
    const chart = buildWeightChart(
      [entry('2026-12-01', 70, 'a'), entry('2026-12-01', 72, 'b')],
      BOX,
    );
    expect(chart?.points.map(({ x }) => x)).toEqual([10, 10]);
    expect(chart?.polyline).not.toContain('NaN');
  });

  it('con fechas que no existen no se rompe: todos los puntos quedan a la izquierda', () => {
    const chart = buildWeightChart([entry('x', 70), entry('y', 71)], BOX);
    expect(chart?.points.map(({ x }) => x)).toEqual([10, 10]);
    expect(chart?.polyline).not.toContain('NaN');
  });
});

describe('withWeight / withoutWeight', () => {
  it('withWeight añade el peso de un día que no tenía y deja el historial del más reciente al más antiguo', () => {
    const input = [entry('2026-12-08', 72), entry('2026-12-01', 73)];

    expect(withWeight(input, entry('2026-12-05', 72.5)).map((e) => e.localDate)).toEqual([
      '2026-12-08',
      '2026-12-05',
      '2026-12-01',
    ]);
    expect(input).toHaveLength(2);
  });

  it('withWeight sustituye el peso de ese día (no deja dos del mismo día)', () => {
    const input = [entry('2026-12-08', 72), entry('2026-12-01', 73)];

    expect(withWeight(input, entry('2026-12-01', 74, 'otro'))).toEqual([
      entry('2026-12-08', 72),
      entry('2026-12-01', 74, 'otro'),
    ]);
  });

  it('withoutWeight quita solo el de ese día, y no modifica la entrada', () => {
    const input = [entry('2026-12-08', 72), entry('2026-12-01', 73)];

    expect(withoutWeight(input, '2026-12-08')).toEqual([entry('2026-12-01', 73)]);
    expect(withoutWeight(input, '2026-12-02')).toEqual(input);
    expect(input).toHaveLength(2);
  });
});

describe('weightBefore', () => {
  const entries = [entry('2026-12-05', 72), entry('2026-12-09', 71), entry('2026-12-01', 73)];

  it('da el último anterior a ese día, nunca el de ese día', () => {
    expect(weightBefore(entries, '2026-12-10')?.valueKg).toBe(71);
    expect(weightBefore(entries, '2026-12-09')?.valueKg).toBe(72);
    expect(weightBefore(entries, '2026-12-01')).toBeUndefined();
  });
});

describe('la media de 7 días (ADR 0111)', () => {
  it('cuenta el último registro y los seis días anteriores, sin errores de decimales', () => {
    const entries = [entry('2026-12-09', 70.1), entry('2026-12-03', 70.2), entry('2026-12-02', 90)];
    expect(weekAverage(entries)).toBe(70.15);
    expect(
      weekAverage([entry('2026-12-09', 70), ...entries.slice(1, 2), entry('2026-12-08', 70)]),
    ).toBe(70.07);
  });

  it('con un solo registro en esos días no hay media que decir', () => {
    expect(weekAverage([])).toBeNull();
    expect(weekAverage([entry('2026-12-09', 70), entry('2026-12-02', 72)])).toBeNull();
  });

  it('la línea es la media en cada registro, en el mismo dibujo que los puntos', () => {
    const chart = buildWeightChart(
      [entry('2026-12-01', 72), entry('2026-12-02', 70), entry('2026-12-11', 71)],
      BOX,
    );
    // 72; (72 + 70) / 2 = 71; 71 (los otros dos quedan a más de seis días).
    expect(chart?.trend).toEqual({
      polyline: '10,10 38,50 290,50',
      firstKg: 72,
      lastKg: 71,
      end: { x: 290, y: 50 },
    });
    expect(chart?.polyline).toBe('10,10 38,90 290,50');
  });

  it('sin dos registros en una misma semana no hay tendencia: sería la misma línea', () => {
    const chart = buildWeightChart([entry('2026-12-01', 72), entry('2026-12-08', 70)], BOX);
    expect(chart?.trend).toBeNull();
  });

  it('el primer punto cuenta también los días que ya no entran en la gráfica', () => {
    const days = Array.from({ length: CHART_MAX_POINTS + 1 }, (_unused, index) =>
      entry(
        new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10),
        index === 0 ? 80 : 70,
      ),
    );
    const chart = buildWeightChart(days, BOX);
    expect(chart?.points).toHaveLength(CHART_MAX_POINTS);
    expect(chart?.trend?.firstKg).toBe(75);
  });
});
