import {
  DASHBOARD_FILTERS,
  DASHBOARD_FLAGS,
  DASHBOARD_LIMIT,
  activityStatus,
  countByFilter,
  filterRows,
  isDashboardFlag,
  matchesFilter,
  summarize,
  type DashboardFlag,
  type DashboardRow,
} from '../dashboard';

function row(id: string, overrides: Partial<DashboardRow> = {}): DashboardRow {
  return {
    clientId: id,
    fullName: `Cliente ${id}`,
    linkStartedAt: '2026-11-01T10:00:00Z',
    lastActivityAt: '2026-12-16T09:00:00Z',
    daysInactive: 0,
    adherence7d: 80,
    adherenceComputedAt: '2026-12-17T08:00:00Z',
    lastCheckinAt: null,
    checkinsToReview: 0,
    checkinsOverdue: 0,
    flags: [],
    ...overrides,
  };
}

const withFlags = (id: string, ...flags: DashboardFlag[]) => row(id, { flags });

describe('vocabulario', () => {
  it('el tope es el del servidor (limit de get_dashboard)', () => {
    expect(DASHBOARD_LIMIT).toBe(500);
  });

  it('las banderas son las cuatro de la RPC, en su orden', () => {
    expect(DASHBOARD_FLAGS).toEqual([
      'inactive',
      'low_adherence',
      'checkin_overdue',
      'checkin_to_review',
    ]);
  });

  it('reconoce cada bandera y rechaza lo demás', () => {
    for (const flag of DASHBOARD_FLAGS) {
      expect(isDashboardFlag(flag)).toBe(true);
    }
    expect(isDashboardFlag('vip')).toBe(false);
    expect(isDashboardFlag('')).toBe(false);
    expect(isDashboardFlag('INACTIVE')).toBe(false);
  });

  it('los filtros son todos, inactivos, adherencia baja y check-ins', () => {
    expect(DASHBOARD_FILTERS).toEqual(['all', 'inactive', 'low_adherence', 'checkins']);
  });
});

describe('matchesFilter', () => {
  const none = row('none');
  const inactive = withFlags('i', 'inactive');
  const low = withFlags('l', 'low_adherence');
  const overdue = withFlags('o', 'checkin_overdue');
  const review = withFlags('r', 'checkin_to_review');
  const everything = withFlags('e', ...DASHBOARD_FLAGS);

  it('«todos» deja pasar a cualquiera, con o sin banderas', () => {
    expect(matchesFilter(none, 'all')).toBe(true);
    expect(matchesFilter(everything, 'all')).toBe(true);
  });

  it('«inactivos» solo mira la bandera inactive', () => {
    expect(matchesFilter(inactive, 'inactive')).toBe(true);
    expect(matchesFilter(everything, 'inactive')).toBe(true);
    for (const other of [none, low, overdue, review]) {
      expect(matchesFilter(other, 'inactive')).toBe(false);
    }
  });

  it('«adherencia baja» solo mira la bandera low_adherence', () => {
    expect(matchesFilter(low, 'low_adherence')).toBe(true);
    expect(matchesFilter(everything, 'low_adherence')).toBe(true);
    for (const other of [none, inactive, overdue, review]) {
      expect(matchesFilter(other, 'low_adherence')).toBe(false);
    }
  });

  it('«check-ins» junta el sin contestar y el por revisar, y nada más', () => {
    expect(matchesFilter(overdue, 'checkins')).toBe(true);
    expect(matchesFilter(review, 'checkins')).toBe(true);
    expect(matchesFilter(everything, 'checkins')).toBe(true);
    for (const other of [none, inactive, low]) {
      expect(matchesFilter(other, 'checkins')).toBe(false);
    }
  });

  it('se decide por la bandera, no por los contadores', () => {
    // Un contador a cero con la bandera puesta (o al revés) no lo decide el cliente: manda lo que dice el servidor.
    expect(matchesFilter(row('c', { checkinsToReview: 3 }), 'checkins')).toBe(false);
    expect(matchesFilter(row('c', { adherence7d: 10 }), 'low_adherence')).toBe(false);
    expect(matchesFilter(row('c', { daysInactive: 9 }), 'inactive')).toBe(false);
  });
});

describe('filterRows y countByFilter', () => {
  const rows = [
    withFlags('a', 'inactive', 'low_adherence'),
    withFlags('b', 'checkin_overdue'),
    row('c'),
    withFlags('d', 'inactive', 'checkin_to_review'),
    withFlags('e', 'low_adherence'),
    withFlags('f', 'low_adherence'),
    withFlags('g', 'checkin_overdue', 'checkin_to_review'),
    withFlags('h', 'checkin_overdue'),
  ];

  it('conserva el orden del servidor', () => {
    expect(filterRows(rows, 'inactive').map((r) => r.clientId)).toEqual(['a', 'd']);
    expect(filterRows(rows, 'low_adherence').map((r) => r.clientId)).toEqual(['a', 'e', 'f']);
    expect(filterRows(rows, 'checkins').map((r) => r.clientId)).toEqual(['b', 'd', 'g', 'h']);
  });

  it('«todos» devuelve la misma lista, sin copiarla', () => {
    expect(filterRows(rows, 'all')).toBe(rows);
  });

  it('un filtro sin coincidencias devuelve una lista vacía', () => {
    expect(filterRows([row('x'), row('y')], 'inactive')).toEqual([]);
    expect(filterRows([], 'checkins')).toEqual([]);
  });

  it('no modifica la lista de entrada', () => {
    const copy = [...rows];
    filterRows(rows, 'inactive');
    expect(rows).toEqual(copy);
  });

  it('cuenta los clientes de cada filtro (uno con varias banderas cuenta en cada una, una vez)', () => {
    // Los cuatro números son distintos a propósito: así una cuenta cruzada con otro filtro no pasa desapercibida.
    expect(countByFilter(rows)).toEqual({ all: 8, inactive: 2, low_adherence: 3, checkins: 4 });
    expect(countByFilter([])).toEqual({ all: 0, inactive: 0, low_adherence: 0, checkins: 0 });
  });

  it('un cliente con los dos avisos de check-in cuenta una sola vez en «check-ins»', () => {
    const both = withFlags('z', 'checkin_overdue', 'checkin_to_review');
    expect(countByFilter([both]).checkins).toBe(1);
  });
});

describe('summarize', () => {
  it('sin clientes: todo a cero y sin media', () => {
    expect(summarize([])).toEqual({
      clients: 0,
      inactive: 0,
      checkinsToReview: 0,
      adherenceAverage: null,
      adherenceSample: 0,
    });
  });

  it('cuenta clientes, inactivos y suma los check-ins por revisar', () => {
    const rows = [
      row('a', { flags: ['inactive'], checkinsToReview: 2 }),
      row('b', { checkinsToReview: 1, flags: ['checkin_to_review'] }),
      row('c', { flags: ['inactive', 'low_adherence'] }),
      row('d', { checkinsOverdue: 4, flags: ['checkin_overdue'] }),
    ];
    const summary = summarize(rows);
    expect(summary.clients).toBe(4);
    expect(summary.inactive).toBe(2);
    // Los sin contestar no son «por revisar»: solo se suman los enviados.
    expect(summary.checkinsToReview).toBe(3);
  });

  it('los inactivos salen de la bandera, no de los días sin actividad', () => {
    expect(summarize([row('a', { daysInactive: 30 })]).inactive).toBe(0);
    expect(summarize([row('a', { flags: ['inactive'], daysInactive: 0 })]).inactive).toBe(1);
  });

  it('la media es la de quien tiene adherencia: un cliente sin dato no cuenta como 0 %', () => {
    const summary = summarize([
      row('a', { adherence7d: 90 }),
      row('b', { adherence7d: 60 }),
      row('c', { adherence7d: null }),
    ]);
    expect(summary.adherenceAverage).toBe(75);
    expect(summary.adherenceSample).toBe(2);
    expect(summary.clients).toBe(3);
  });

  it('un 0 % real sí cuenta', () => {
    const summary = summarize([row('a', { adherence7d: 0 }), row('b', { adherence7d: 100 })]);
    expect(summary.adherenceAverage).toBe(50);
    expect(summary.adherenceSample).toBe(2);
  });

  it('todos sin adherencia: sin media y muestra cero', () => {
    const summary = summarize([row('a', { adherence7d: null }), row('b', { adherence7d: null })]);
    expect(summary.adherenceAverage).toBeNull();
    expect(summary.adherenceSample).toBe(0);
  });

  it('la media se redondea al entero más cercano y el .5 sube', () => {
    expect(
      summarize([row('a', { adherence7d: 50 }), row('b', { adherence7d: 51 })]).adherenceAverage,
    ).toBe(51);
    expect(
      summarize([
        row('a', { adherence7d: 50 }),
        row('b', { adherence7d: 50 }),
        row('c', { adherence7d: 51 }),
      ]).adherenceAverage,
    ).toBe(50);
    expect(
      summarize([
        row('a', { adherence7d: 49 }),
        row('b', { adherence7d: 49 }),
        row('c', { adherence7d: 51 }),
      ]).adherenceAverage,
    ).toBe(50);
  });

  it('un solo cliente: su propia adherencia', () => {
    expect(summarize([row('a', { adherence7d: 37 })]).adherenceAverage).toBe(37);
  });
});

describe('activityStatus', () => {
  it('con actividad hoy', () => {
    expect(activityStatus(row('a', { daysInactive: 0 }))).toEqual({ kind: 'today' });
  });

  it('con actividad ayer', () => {
    expect(activityStatus(row('a', { daysInactive: 1 }))).toEqual({ kind: 'yesterday' });
  });

  it('con actividad hace dos días o más enseña los días', () => {
    expect(activityStatus(row('a', { daysInactive: 2 }))).toEqual({ kind: 'days', days: 2 });
    expect(activityStatus(row('a', { daysInactive: 17 }))).toEqual({ kind: 'days', days: 17 });
  });

  it('un valor negativo (no debería llegar) se trata como hoy', () => {
    expect(activityStatus(row('a', { daysInactive: -1 }))).toEqual({ kind: 'today' });
  });

  it('sin actividad: vinculado hoy', () => {
    expect(activityStatus(row('a', { lastActivityAt: null, daysInactive: 0 }))).toEqual({
      kind: 'neverToday',
    });
  });

  it('sin actividad: los días que lleva vinculado, desde el primero', () => {
    expect(activityStatus(row('a', { lastActivityAt: null, daysInactive: 1 }))).toEqual({
      kind: 'never',
      days: 1,
    });
    expect(activityStatus(row('a', { lastActivityAt: null, daysInactive: 12 }))).toEqual({
      kind: 'never',
      days: 12,
    });
  });
});
