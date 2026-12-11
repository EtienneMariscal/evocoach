import type { ClientSnapshot } from '@contracts/sync';

import {
  SNAPSHOT_MIN_INTERVAL_MS,
  SNAPSHOT_WINDOW_DAYS,
  changedPlans,
  daysOfWindow,
  parseSnapshotMeta,
  planStamps,
  shouldFetchSnapshot,
  snapshotWindow,
  type PlanStamps,
} from '../snapshot';

type SnapshotPlan = ClientSnapshot['plans'][number];

const plan = (kind: 'diet' | 'routine', id: string, version: number): SnapshotPlan => ({
  id,
  kind,
  name: 'Plan',
  description: null,
  status: 'active',
  starts_on: null,
  ends_on: null,
  version,
  published_at: '2026-12-01T10:00:00Z',
  kcal_target: null,
  protein_target_g: null,
  carbs_target_g: null,
  fat_target_g: null,
  days: [],
});

describe('snapshotWindow', () => {
  it('pide hoy ± 7 días: 15 días con los dos extremos', () => {
    expect(SNAPSHOT_WINDOW_DAYS).toBe(7);
    expect(snapshotWindow('2026-12-11')).toEqual({ from: '2026-12-04', to: '2026-12-18' });
  });

  it('cruza el mes y el año', () => {
    expect(snapshotWindow('2027-01-03')).toEqual({ from: '2026-12-27', to: '2027-01-10' });
  });

  it('admite otro número de días', () => {
    expect(snapshotWindow('2026-12-11', 2)).toEqual({ from: '2026-12-09', to: '2026-12-13' });
  });

  it('es null si un extremo se sale del calendario aunque el otro exista', () => {
    expect(snapshotWindow('9999-12-30')).toBeNull();
    expect(snapshotWindow('0000-01-03')).toBeNull();
  });

  it('es null si hoy no es una fecha válida', () => {
    expect(snapshotWindow('mañana')).toBeNull();
    expect(snapshotWindow('2026-02-30')).toBeNull();
  });
});

describe('daysOfWindow', () => {
  it('da cada día, del primero al último y sin saltarse ninguno', () => {
    const window = snapshotWindow('2026-12-11');
    const days = daysOfWindow(window ?? { from: '', to: '' });
    expect(days).toHaveLength(15);
    expect(days[0]).toBe('2026-12-04');
    expect(days[7]).toBe('2026-12-11');
    expect(days[14]).toBe('2026-12-18');
    expect(new Set(days).size).toBe(15);
  });

  it('no da nada si solo uno de los extremos es una fecha', () => {
    expect(daysOfWindow({ from: '2026-12-11', to: 'x' })).toEqual([]);
    expect(daysOfWindow({ from: 'x', to: '2026-12-11' })).toEqual([]);
  });

  it('acepta como mucho el rango que el servidor deja pedir (62 días de diferencia) y nada más', () => {
    expect(daysOfWindow({ from: '2026-01-01', to: '2026-03-04' })).toHaveLength(63);
    expect(daysOfWindow({ from: '2026-01-01', to: '2026-03-05' })).toEqual([]);
    expect(daysOfWindow({ from: '0001-01-01', to: '9999-12-31' })).toEqual([]);
  });

  it('con un solo día da ese día', () => {
    expect(daysOfWindow({ from: '2026-12-11', to: '2026-12-11' })).toEqual(['2026-12-11']);
  });

  it('no da nada si la ventana está al revés o no son fechas', () => {
    expect(daysOfWindow({ from: '2026-12-12', to: '2026-12-11' })).toEqual([]);
    expect(daysOfWindow({ from: 'a', to: 'b' })).toEqual([]);
  });
});

describe('shouldFetchSnapshot', () => {
  const NOW = 1_000_000;

  it('siempre la primera vez (el arranque), sin intento anterior', () => {
    expect(shouldFetchSnapshot(null, NOW)).toBe(true);
    // Aunque el reloj dé un valor pequeño: «nunca se pidió» no depende de cuánto tiempo haya pasado.
    expect(shouldFetchSnapshot(null, 100)).toBe(true);
  });

  it('no antes de que pase el intervalo mínimo', () => {
    expect(shouldFetchSnapshot(NOW - 1, NOW)).toBe(false);
    expect(shouldFetchSnapshot(NOW - (SNAPSHOT_MIN_INTERVAL_MS - 1), NOW)).toBe(false);
  });

  it('sí cuando pasa justo el intervalo mínimo', () => {
    expect(shouldFetchSnapshot(NOW - SNAPSHOT_MIN_INTERVAL_MS, NOW)).toBe(true);
    expect(shouldFetchSnapshot(NOW - SNAPSHOT_MIN_INTERVAL_MS * 10, NOW)).toBe(true);
  });

  it('un reloj que fue hacia atrás no bloquea para siempre', () => {
    expect(shouldFetchSnapshot(NOW + 5, NOW)).toBe(true);
  });
});

describe('planStamps', () => {
  it('saca el id y la versión de la dieta y de la rutina activas', () => {
    expect(planStamps({ plans: [plan('diet', 'd-1', 3), plan('routine', 'r-1', 2)] })).toEqual({
      diet: { id: 'd-1', version: 3 },
      routine: { id: 'r-1', version: 2 },
    });
  });

  it('no importa el orden', () => {
    expect(planStamps({ plans: [plan('routine', 'r-1', 2), plan('diet', 'd-1', 3)] })).toEqual({
      diet: { id: 'd-1', version: 3 },
      routine: { id: 'r-1', version: 2 },
    });
  });

  it('un tipo que no existe es null', () => {
    expect(planStamps({ plans: [plan('diet', 'd-1', 1)] })).toEqual({
      diet: { id: 'd-1', version: 1 },
      routine: null,
    });
    expect(planStamps({ plans: [] })).toEqual({ diet: null, routine: null });
  });
});

describe('changedPlans', () => {
  const stamps = (diet: [string, number] | null, routine: [string, number] | null): PlanStamps => ({
    diet: diet === null ? null : { id: diet[0], version: diet[1] },
    routine: routine === null ? null : { id: routine[0], version: routine[1] },
  });

  it('sin sellos guardados cambia todo (se lee todo la primera vez)', () => {
    expect(changedPlans(null, stamps(['d', 1], null))).toEqual({ diet: true, routine: true });
  });

  it('sin sellos guardados cambia cada plan aunque no exista (también la dieta ausente y la rutina)', () => {
    expect(changedPlans(null, stamps(null, ['r', 1]))).toEqual({ diet: true, routine: true });
    expect(changedPlans(null, stamps(null, null))).toEqual({ diet: true, routine: true });
  });

  it('con los mismos sellos no cambia nada', () => {
    const same = stamps(['d', 1], ['r', 4]);
    expect(changedPlans(same, stamps(['d', 1], ['r', 4]))).toEqual({
      diet: false,
      routine: false,
    });
  });

  it('dos tipos que no existen siguen sin cambiar', () => {
    expect(changedPlans(stamps(null, null), stamps(null, null))).toEqual({
      diet: false,
      routine: false,
    });
  });

  it('una versión nueva cambia solo ese plan', () => {
    expect(changedPlans(stamps(['d', 1], ['r', 4]), stamps(['d', 2], ['r', 4]))).toEqual({
      diet: true,
      routine: false,
    });
    expect(changedPlans(stamps(['d', 1], ['r', 4]), stamps(['d', 1], ['r', 5]))).toEqual({
      diet: false,
      routine: true,
    });
  });

  it('un plan con otro id cambia aunque la versión sea la misma (se publicó uno nuevo)', () => {
    expect(changedPlans(stamps(['d', 1], null), stamps(['d-nuevo', 1], null))).toEqual({
      diet: true,
      routine: false,
    });
  });

  it('un plan que aparece o desaparece cambia', () => {
    expect(changedPlans(stamps(null, null), stamps(['d', 1], null)).diet).toBe(true);
    expect(changedPlans(stamps(['d', 1], null), stamps(null, null)).diet).toBe(true);
  });
});

describe('parseSnapshotMeta', () => {
  const meta = {
    fetchedAt: '2026-12-11T10:00:00.000Z',
    from: '2026-12-04',
    to: '2026-12-18',
    plans: { diet: { id: 'd', version: 2 }, routine: null },
  };

  it('lee lo que se guardó', () => {
    expect(parseSnapshotMeta(meta)).toEqual(meta);
  });

  it('un apunte sin ningún plan (el cliente aún no tiene) también vale', () => {
    const empty = { ...meta, plans: { diet: null, routine: null } };
    expect(parseSnapshotMeta(empty)).toEqual(empty);
  });

  it('es null si no hay nada o no tiene esa forma', () => {
    expect(parseSnapshotMeta(undefined)).toBeNull();
    expect(parseSnapshotMeta(null)).toBeNull();
    expect(parseSnapshotMeta('texto')).toBeNull();
    expect(parseSnapshotMeta({ ...meta, plans: undefined })).toBeNull();
    expect(parseSnapshotMeta({ ...meta, plans: { diet: null } })).toBeNull();
    expect(parseSnapshotMeta({ ...meta, fetchedAt: 5 })).toBeNull();
    expect(
      parseSnapshotMeta({ ...meta, plans: { diet: { id: 'd', version: 0 }, routine: null } }),
    ).toBeNull();
    expect(
      parseSnapshotMeta({ ...meta, plans: { diet: { id: 'd', version: 1.5 }, routine: null } }),
    ).toBeNull();
  });
});
