import type { QueryClient } from '@tanstack/react-query';

import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';

import {
  QUERY_CACHE_MAX_AGE_MS,
  QUERY_CACHE_MAX_CHARS,
  QUERY_CACHE_SAVE_INTERVAL_MS,
  QUERY_CACHE_VERSION,
  loadQueryCache,
  queryCacheBuster,
  restoreQueryCache,
  serializeQueryCache,
  startQueryCachePersistence,
  type QueryCacheScope,
  type QueryCacheStore,
} from '../query-cache-persistence';
import { createTestQueryClient } from '../test-utils';

const USER = 'user-1';
const OTHER = 'user-2';
const SCOPE: QueryCacheScope = { userId: USER, buster: '1.0.0/1' };
const NOW = 1_800_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const records: LogRecord[] = [];
let client: QueryClient;

beforeEach(() => {
  client = createTestQueryClient();
  records.length = 0;
  resetLogSinks();
  addLogSink((record) => records.push(record));
});

afterEach(() => {
  client.clear();
  resetLogSinks();
  jest.useRealTimers();
});

const key = (...rest: string[]) => ['today', USER, ...rest] as const;

/** Pone un dato en la caché con su hora de lectura. */
function seed(queryKey: readonly unknown[], data: unknown, updatedAt: number): void {
  client.setQueryData(queryKey, data, { updatedAt });
}

type Dump = {
  v: number;
  userId: string;
  buster: string;
  savedAt: number;
  queries: { key: unknown[]; data: unknown; updatedAt: number }[];
};

const parse = (payload: string): Dump => JSON.parse(payload) as Dump;

/** Un volcado escrito a mano (lo que habría guardado otra versión, o lo que alguien manipuló). */
const dumpOf = (overrides: Omit<Partial<Dump>, 'queries'> & { queries?: unknown[] } = {}): string =>
  JSON.stringify({
    v: 1,
    userId: USER,
    buster: SCOPE.buster,
    savedAt: NOW,
    queries: [],
    ...overrides,
  });

function store(
  overrides: Partial<jest.Mocked<QueryCacheStore>> = {},
): jest.Mocked<QueryCacheStore> {
  return {
    load: jest.fn(() => Promise.resolve(null)),
    save: jest.fn(() => Promise.resolve()),
    ...overrides,
  } as jest.Mocked<QueryCacheStore>;
}

describe('queryCacheBuster', () => {
  it('une la versión de la app y la de las formas de datos', () => {
    expect(queryCacheBuster('1.2.3')).toBe(`1.2.3/${String(QUERY_CACHE_VERSION)}`);
    expect(queryCacheBuster('1.2.3')).not.toBe(queryCacheBuster('1.2.4'));
  });
});

describe('constantes', () => {
  it('el tope es de unos 2 MB, se escribe como mucho una vez por segundo y la antigüedad cabe en un setTimeout', () => {
    expect(QUERY_CACHE_MAX_CHARS).toBe(2_000_000);
    expect(QUERY_CACHE_SAVE_INTERVAL_MS).toBe(1000);
    expect(QUERY_CACHE_MAX_AGE_MS).toBe(14 * DAY_MS);
    expect(QUERY_CACHE_MAX_AGE_MS).toBeLessThan(2 ** 31 - 1);
  });
});

describe('serializeQueryCache', () => {
  it('escribe la cabecera (formato, cuenta, buster, hora) y las consultas de la cuenta con su dato y su hora de lectura', () => {
    seed(key('plan'), { name: 'Dieta', kcal: [1, 2.5, null] }, NOW - 10);

    const { payload, saved, dropped } = serializeQueryCache(client, SCOPE, NOW);

    expect(parse(payload)).toEqual({
      v: 1,
      userId: USER,
      buster: SCOPE.buster,
      savedAt: NOW,
      queries: [
        {
          key: ['today', USER, 'plan'],
          data: { name: 'Dieta', kcal: [1, 2.5, null] },
          updatedAt: NOW - 10,
        },
      ],
    });
    expect([saved, dropped]).toEqual([1, 0]);
  });

  it('sin consultas da un volcado válido y vacío', () => {
    const { payload, saved, dropped } = serializeQueryCache(client, SCOPE, NOW);
    expect(parse(payload).queries).toEqual([]);
    expect([saved, dropped]).toEqual([0, 0]);
  });

  it('no guarda las consultas de otra cuenta, aunque estén en la memoria', () => {
    seed(key('mia'), 'a', NOW);
    seed(['today', OTHER, 'suya'], 'b', NOW);
    seed(['sin-cuenta'], 'c', NOW);

    const { payload } = serializeQueryCache(client, SCOPE, NOW);
    expect(parse(payload).queries.map((query) => query.key)).toEqual([['today', USER, 'mia']]);
  });

  it('no guarda una consulta marcada con `meta.persist: false` (una URL firmada o una foto solo viven en memoria)', async () => {
    seed(key('plan'), 'ok', NOW);
    await client.fetchQuery({
      queryKey: ['photos', USER, 'url', 'p1'],
      queryFn: () => Promise.resolve('https://storage.example/firmada?token=secreto'),
      meta: { persist: false },
    });

    const { payload, saved, dropped } = serializeQueryCache(client, SCOPE, NOW);
    expect(parse(payload).queries.map((query) => query.key)).toEqual([key('plan')]);
    expect(payload).not.toContain('secreto');
    // No es una consulta «que no cupo»: no cuenta como descartada.
    expect({ saved, dropped }).toEqual({ saved: 1, dropped: 0 });
  });

  it('solo `persist: false` la deja fuera: `true`, otro valor o ninguna marca la guardan', async () => {
    await client.fetchQuery({
      queryKey: key('true'),
      queryFn: () => Promise.resolve(1),
      meta: { persist: true },
    });
    await client.fetchQuery({
      queryKey: key('texto'),
      queryFn: () => Promise.resolve(2),
      meta: { persist: 'false' },
    });
    await client.fetchQuery({
      queryKey: key('otra-marca'),
      queryFn: () => Promise.resolve(3),
      meta: { other: false },
    });
    await client.fetchQuery({ queryKey: key('sin-marca'), queryFn: () => Promise.resolve(4) });

    const keys = parse(serializeQueryCache(client, SCOPE, NOW).payload).queries.map(
      (query) => query.key[2],
    );
    expect([...keys].sort()).toEqual(['otra-marca', 'sin-marca', 'texto', 'true']);
  });

  it('no guarda las consultas que aún no tienen dato (cargando o fallidas desde el principio)', async () => {
    seed(key('con-dato'), 'ok', NOW);
    client.getQueryCache().build(client, { queryKey: key('sin-leer') });
    await client
      .fetchQuery({
        queryKey: key('fallida'),
        queryFn: () => Promise.reject(new Error('x')),
        retry: false,
      })
      .catch(() => undefined);

    const { payload } = serializeQueryCache(client, SCOPE, NOW);
    expect(parse(payload).queries.map((query) => query.key)).toEqual([['today', USER, 'con-dato']]);
  });

  it('guarda una consulta con dato aunque su última lectura haya fallado: lo último que se leyó bien sigue valiendo', async () => {
    // Con una hora de lectura real y pasada: una futura (como NOW) contaría como «recién leída» y no se volvería a pedir.
    const readAt = Date.now() - 60_000;
    seed(key('plan'), 'viejo', readAt);
    await client
      .fetchQuery({
        queryKey: key('plan'),
        queryFn: () => Promise.reject(new Error('sin red')),
        retry: false,
        staleTime: 0,
      })
      .catch(() => undefined);
    expect(client.getQueryState(key('plan'))?.status).toBe('error');

    const { payload } = serializeQueryCache(client, SCOPE, NOW);
    expect(parse(payload).queries).toEqual([
      { key: ['today', USER, 'plan'], data: 'viejo', updatedAt: readAt },
    ]);
  });

  it('pone primero lo más reciente', () => {
    seed(key('b'), 'b', NOW - 20);
    seed(key('c'), 'c', NOW - 5);
    seed(key('a'), 'a', NOW - 50);

    const { payload } = serializeQueryCache(client, SCOPE, NOW);
    expect(parse(payload).queries.map((query) => query.data)).toEqual(['c', 'b', 'a']);
  });

  describe('el tope de tamaño', () => {
    it('un volcado que cabe justo se guarda entero; con un carácter menos se deja fuera la más antigua', () => {
      seed(key('a'), 'x'.repeat(100), NOW - 2);
      seed(key('b'), 'y'.repeat(100), NOW - 1);
      const full = serializeQueryCache(client, SCOPE, NOW);
      expect(full.saved).toBe(2);

      const exact = serializeQueryCache(client, SCOPE, NOW, full.payload.length);
      expect(exact).toMatchObject({ saved: 2, dropped: 0, payload: full.payload });

      const tight = serializeQueryCache(client, SCOPE, NOW, full.payload.length - 1);
      expect(tight.saved).toBe(1);
      expect(tight.dropped).toBe(1);
      expect(parse(tight.payload).queries.map((query) => query.data)).toEqual(['y'.repeat(100)]);
      expect(tight.payload.length).toBeLessThanOrEqual(full.payload.length - 1);
    });

    it('una consulta grande que ya no cabe se descarta y se sigue con las pequeñas más antiguas', () => {
      seed(key('nueva-pequeña'), 'n', NOW - 1);
      seed(key('gorda'), 'g'.repeat(1000), NOW - 2);
      seed(key('vieja-pequeña'), 'v', NOW - 3);

      const { payload, saved, dropped } = serializeQueryCache(client, SCOPE, NOW, 400);

      expect(parse(payload).queries.map((query) => query.data)).toEqual(['n', 'v']);
      expect([saved, dropped]).toEqual([2, 1]);
      expect(payload.length).toBeLessThanOrEqual(400);
    });

    it('si ni la cabecera deja sitio a una consulta, el volcado queda vacío y sigue siendo válido', () => {
      seed(key('a'), 'x'.repeat(50), NOW);
      const { payload, saved, dropped } = serializeQueryCache(client, SCOPE, NOW, 10);
      expect(parse(payload).queries).toEqual([]);
      expect([saved, dropped]).toEqual([0, 1]);
    });

    it('por defecto el tope es de 2 millones de caracteres', () => {
      seed(key('a'), 'x'.repeat(1_500_000), NOW - 1);
      seed(key('b'), 'y'.repeat(1_500_000), NOW);
      const { payload, saved, dropped } = serializeQueryCache(client, SCOPE, NOW);
      expect([saved, dropped]).toEqual([1, 1]);
      expect(payload.length).toBeLessThanOrEqual(2_000_000);
    });
  });

  it('un dato que no se puede escribir como JSON se salta (y se cuenta), sin perder las demás consultas', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    seed(key('circular'), circular, NOW - 1);
    seed(key('bigint'), 10n, NOW - 2);
    seed(key('bien'), 'ok', NOW - 3);

    const { payload, saved, dropped } = serializeQueryCache(client, SCOPE, NOW);

    expect(parse(payload).queries.map((query) => query.data)).toEqual(['ok']);
    expect([saved, dropped]).toEqual([1, 2]);
  });
});

describe('restoreQueryCache', () => {
  it('sin volcado, no restaura nada', () => {
    expect(restoreQueryCache(client, null, SCOPE, NOW)).toEqual({
      kind: 'discarded',
      reason: 'missing',
    });
  });

  it.each([
    ['un texto que no es JSON', 'esto no es json'],
    ['JSON que no es un objeto', '[1, 2]'],
    ['JSON sin cabecera', '{"queries": []}'],
    ['una versión de formato desconocida', dumpOf({ v: 2 })],
    [
      'sin lista de consultas',
      JSON.stringify({ v: 1, userId: USER, buster: SCOPE.buster, savedAt: 1 }),
    ],
    ['una cuenta que no es texto', dumpOf({ userId: 5 as unknown as string })],
  ])('un volcado ilegible (%s) se descarta sin lanzar', (_name, payload) => {
    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toEqual({
      kind: 'discarded',
      reason: 'invalid',
    });
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('un volcado de otra cuenta se descarta entero', () => {
    const payload = dumpOf({
      userId: OTHER,
      queries: [{ key: ['today', OTHER, 'plan'], data: 'ajeno', updatedAt: NOW }],
    });
    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toEqual({
      kind: 'discarded',
      reason: 'other_user',
    });
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('un volcado hecho con otra versión de la app o de los datos se descarta entero', () => {
    const payload = dumpOf({
      buster: '0.9.0/1',
      queries: [{ key: ['today', USER, 'plan'], data: 'viejo', updatedAt: NOW }],
    });
    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toEqual({
      kind: 'discarded',
      reason: 'buster',
    });
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('restaura cada consulta con su dato y SU hora de lectura, y la deja marcada para volver a pedirla', () => {
    const payload = dumpOf({
      queries: [
        { key: ['today', USER, 'plan'], data: { a: [1, null] }, updatedAt: NOW - 1000 },
        { key: ['weight', USER, 'list'], data: [], updatedAt: NOW - 2000 },
      ],
    });

    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toEqual({
      kind: 'restored',
      restored: 2,
      skipped: 0,
    });

    const plan = client.getQueryState(['today', USER, 'plan']);
    expect(plan?.data).toEqual({ a: [1, null] });
    expect(plan?.dataUpdatedAt).toBe(NOW - 1000);
    expect(plan?.status).toBe('success');
    expect(plan?.isInvalidated).toBe(true);
    expect(client.getQueryState(['weight', USER, 'list'])?.data).toEqual([]);
  });

  it('una consulta restaurada con staleTime infinito igualmente se considera caducada: se vuelve a pedir al abrirla', () => {
    restoreQueryCache(
      client,
      dumpOf({
        queries: [
          { key: ['onboarding', USER, 'state'], data: { completed: true }, updatedAt: NOW },
        ],
      }),
      SCOPE,
      NOW,
    );
    const query = client.getQueryCache().find({ queryKey: ['onboarding', USER, 'state'] });
    expect(query?.isStaleByTime(Infinity)).toBe(true);
  });

  it('una consulta de más de 14 días no se restaura; la de justo 14 días sí', () => {
    const payload = dumpOf({
      queries: [
        { key: ['today', USER, 'justa'], data: 'a', updatedAt: NOW - QUERY_CACHE_MAX_AGE_MS },
        { key: ['today', USER, 'pasada'], data: 'b', updatedAt: NOW - QUERY_CACHE_MAX_AGE_MS - 1 },
      ],
    });
    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toEqual({
      kind: 'restored',
      restored: 1,
      skipped: 1,
    });
    expect(client.getQueryState(['today', USER, 'justa'])?.data).toBe('a');
    expect(client.getQueryState(['today', USER, 'pasada'])).toBeUndefined();
  });

  it('la antigüedad máxima se puede cambiar', () => {
    const payload = dumpOf({
      queries: [{ key: ['today', USER, 'a'], data: 'a', updatedAt: NOW - 1001 }],
    });
    expect(restoreQueryCache(client, payload, SCOPE, NOW, 1000)).toMatchObject({
      restored: 0,
      skipped: 1,
    });
  });

  it('salta las consultas mal formadas, sin la cuenta o de otra cuenta, y restaura las demás', () => {
    const payload = dumpOf({
      queries: [
        { key: ['today', USER, 'bien'], data: 'ok', updatedAt: NOW },
        'no soy una consulta',
        { key: ['today', USER, 'sin-hora'], data: 'x' },
        { key: ['today', USER, 'hora-negativa'], data: 'x', updatedAt: -1 },
        { key: ['today', USER, 'hora-decimal'], data: 'x', updatedAt: 1.5 },
        { key: 'no-es-lista', data: 'x', updatedAt: NOW },
        { key: ['today', USER, 'sin-dato'], updatedAt: NOW },
        { key: ['today', OTHER, 'ajena'], data: 'x', updatedAt: NOW },
        { key: ['sin-cuenta'], data: 'x', updatedAt: NOW },
      ],
    });

    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toEqual({
      kind: 'restored',
      restored: 1,
      skipped: 8,
    });
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((query) => query.queryKey),
    ).toEqual([['today', USER, 'bien']]);
  });

  it('un dato null es un dato: se restaura (solo `undefined` es «sin dato»)', () => {
    const payload = dumpOf({
      queries: [{ key: ['links', USER, 'mine'], data: null, updatedAt: NOW }],
    });
    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toMatchObject({ restored: 1 });
    expect(client.getQueryState(['links', USER, 'mine'])?.data).toBeNull();
  });

  it('no pisa un dato igual de reciente o más que el guardado (una lectura que llegó antes manda)', () => {
    seed(['today', USER, 'nuevo'], 'del servidor', NOW);
    seed(['today', USER, 'igual'], 'del servidor', NOW - 100);
    const payload = dumpOf({
      queries: [
        { key: ['today', USER, 'nuevo'], data: 'del disco', updatedAt: NOW - 1 },
        { key: ['today', USER, 'igual'], data: 'del disco', updatedAt: NOW - 100 },
      ],
    });

    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toEqual({
      kind: 'restored',
      restored: 0,
      skipped: 2,
    });
    expect(client.getQueryState(['today', USER, 'nuevo'])?.data).toBe('del servidor');
    expect(client.getQueryState(['today', USER, 'igual'])?.data).toBe('del servidor');
    expect(client.getQueryState(['today', USER, 'nuevo'])?.isInvalidated).toBe(false);
  });

  it('sí sustituye un dato más viejo que el guardado', () => {
    seed(['today', USER, 'plan'], 'muy viejo', NOW - 500);
    const payload = dumpOf({
      queries: [{ key: ['today', USER, 'plan'], data: 'del disco', updatedAt: NOW - 100 }],
    });
    expect(restoreQueryCache(client, payload, SCOPE, NOW)).toMatchObject({ restored: 1 });
    expect(client.getQueryState(['today', USER, 'plan'])?.data).toBe('del disco');
  });

  it('lo que se serializa se restaura igual en otro cliente (una vuelta completa)', () => {
    const plan = { id: 'p1', days: [{ meals: [{ kcal: 190.5, notes: null }] }], emoji: '🍎 ñ' };
    seed(key('plan'), plan, NOW - 300);
    seed(key('lista'), [], NOW - 200);
    seed(key('nulo'), null, NOW - 100);

    const { payload } = serializeQueryCache(client, SCOPE, NOW);
    const fresh = createTestQueryClient();
    const outcome = restoreQueryCache(fresh, payload, SCOPE, NOW);

    expect(outcome).toEqual({ kind: 'restored', restored: 3, skipped: 0 });
    expect(fresh.getQueryState(key('plan'))?.data).toEqual(plan);
    expect(fresh.getQueryState(key('plan'))?.dataUpdatedAt).toBe(NOW - 300);
    expect(fresh.getQueryState(key('lista'))?.data).toEqual([]);
    expect(fresh.getQueryState(key('nulo'))?.data).toBeNull();
    fresh.clear();
  });
});

describe('loadQueryCache', () => {
  it('lee el almacén, restaura y registra solo cuántas consultas (nunca su contenido)', async () => {
    const payload = dumpOf({
      queries: [{ key: ['today', USER, 'plan'], data: { secreto: 'peso 72,5' }, updatedAt: NOW }],
    });

    const outcome = await loadQueryCache(
      client,
      store({ load: jest.fn(() => Promise.resolve(payload)) }),
      SCOPE,
      { now: () => NOW },
    );

    expect(outcome).toEqual({ kind: 'restored', restored: 1, skipped: 0 });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: 'debug',
      event: 'query_cache.restored',
      fields: { count: 1 },
    });
    expect(JSON.stringify(records)).not.toMatch(/72,5|secreto/u);
  });

  it('un volcado descartado se registra con su motivo; sin volcado no se registra nada', async () => {
    await loadQueryCache(client, store(), SCOPE, { now: () => NOW });
    expect(records).toHaveLength(0);

    const other = dumpOf({ userId: OTHER });
    await loadQueryCache(client, store({ load: jest.fn(() => Promise.resolve(other)) }), SCOPE, {
      now: () => NOW,
    });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: 'info',
      event: 'query_cache.discarded',
      fields: { reason: 'other_user' },
    });
  });

  it('un almacén que falla no lanza: se avisa y la app sigue sin caché en disco', async () => {
    const failing = store({
      load: jest.fn(() => Promise.reject(new Error('file is not a database'))),
    });

    await expect(loadQueryCache(client, failing, SCOPE, { now: () => NOW })).resolves.toEqual({
      kind: 'discarded',
      reason: 'invalid',
    });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'warn', event: 'query_cache.load_failed' });
  });

  it('si la cuenta se fue mientras se leía, no vuelca lo leído en la memoria ni lo registra', async () => {
    const payload = dumpOf({
      queries: [{ key: ['today', USER, 'plan'], data: 'de la cuenta anterior', updatedAt: NOW }],
    });
    let cancelled = false;
    const reading = store({
      load: jest.fn(() => {
        cancelled = true;
        return Promise.resolve(payload);
      }),
    });

    const outcome = await loadQueryCache(client, reading, SCOPE, {
      now: () => NOW,
      isCancelled: () => cancelled,
    });

    expect(outcome).toEqual({ kind: 'discarded', reason: 'cancelled' });
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    expect(records).toHaveLength(0);
  });

  it('si no se canceló, restaura aunque se le pregunte', async () => {
    const payload = dumpOf({
      queries: [{ key: ['today', USER, 'plan'], data: 'a', updatedAt: NOW }],
    });
    const outcome = await loadQueryCache(
      client,
      store({ load: jest.fn(() => Promise.resolve(payload)) }),
      SCOPE,
      { now: () => NOW, isCancelled: () => false },
    );
    expect(outcome).toMatchObject({ kind: 'restored', restored: 1 });
  });

  it('usa la hora real si no se le da reloj', async () => {
    const payload = dumpOf({
      queries: [{ key: ['today', USER, 'plan'], data: 'a', updatedAt: Date.now() - 1000 }],
    });
    await expect(
      loadQueryCache(client, store({ load: jest.fn(() => Promise.resolve(payload)) }), SCOPE),
    ).resolves.toMatchObject({ kind: 'restored', restored: 1 });
  });
});

describe('startQueryCachePersistence', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  const saved = (s: jest.Mocked<QueryCacheStore>, call: number): Dump => {
    const payload = s.save.mock.calls[call]?.[0];
    return parse(payload ?? '{}');
  };

  /** Deja pasar el intervalo y las escrituras que arranque. */
  const tick = (ms = QUERY_CACHE_SAVE_INTERVAL_MS) => jest.advanceTimersByTimeAsync(ms);

  it('hace una primera escritura pasado el intervalo aunque nada cambie (lo leído mientras se restauraba aún no estaba en el disco)', async () => {
    seed(key('plan'), 'a', NOW);
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE);

    await tick(QUERY_CACHE_SAVE_INTERVAL_MS - 1);
    expect(s.save).not.toHaveBeenCalled();
    await tick(1);
    expect(s.save).toHaveBeenCalledTimes(1);
    expect(saved(s, 0).queries.map((query) => query.data)).toEqual(['a']);
    await persistence.stop();
  });

  it('una ráfaga de cambios es UNA escritura, al final del intervalo, con lo último', async () => {
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE);
    await tick();
    s.save.mockClear();

    seed(key('a'), 1, NOW);
    await tick(300);
    seed(key('a'), 2, NOW + 1);
    seed(key('b'), 'x', NOW + 1);
    await tick(600);
    expect(s.save).not.toHaveBeenCalled();
    await tick(100);

    expect(s.save).toHaveBeenCalledTimes(1);
    expect(
      saved(s, 0)
        .queries.map((query) => query.data)
        .sort(),
    ).toEqual([2, 'x'].sort());
    await persistence.stop();
  });

  it('el intervalo corre desde el primer cambio: no se alarga con los siguientes', async () => {
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE);
    await tick();
    s.save.mockClear();

    seed(key('a'), 1, NOW);
    await tick(900);
    seed(key('a'), 2, NOW);
    await tick(100);
    expect(s.save).toHaveBeenCalledTimes(1);

    // Y el siguiente cambio arranca SU intervalo: ningún aviso viejo (el del cambio de los 900 ms) lo adelanta.
    await tick(100);
    seed(key('a'), 3, NOW + 1);
    await tick(800);
    expect(s.save).toHaveBeenCalledTimes(1);
    await tick(200);
    expect(s.save).toHaveBeenCalledTimes(2);
    expect(saved(s, 1).queries.map((query) => query.data)).toEqual([3]);
    await persistence.stop();
  });

  it('sin cambios no vuelve a escribir', async () => {
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE);
    await tick();
    expect(s.save).toHaveBeenCalledTimes(1);
    await tick(10_000);
    expect(s.save).toHaveBeenCalledTimes(1);
    await persistence.stop();
  });

  it('una lectura que acaba bien, un dato puesto a mano y una consulta quitada se guardan', async () => {
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE);
    await tick();

    s.save.mockClear();
    await client.fetchQuery({
      queryKey: key('leida'),
      queryFn: () => Promise.resolve('del servidor'),
    });
    await tick();
    expect(saved(s, 0).queries.map((query) => query.data)).toEqual(['del servidor']);

    s.save.mockClear();
    client.removeQueries({ queryKey: key('leida') });
    await tick();
    expect(s.save).toHaveBeenCalledTimes(1);
    expect(saved(s, 0).queries).toEqual([]);
    await persistence.stop();
  });

  it('invalidar, empezar una lectura, un fallo o montar un observador no cambian lo guardado: no escriben', async () => {
    seed(key('plan'), 'a', NOW);
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE);
    await tick();
    s.save.mockClear();

    client
      .getQueryCache()
      .find({ queryKey: key('plan') })
      ?.invalidate();
    await client
      .fetchQuery({
        queryKey: key('plan'),
        queryFn: () => Promise.reject(new Error('x')),
        retry: false,
        staleTime: 0,
      })
      .catch(() => undefined);
    client.getQueryCache().build(client, { queryKey: key('nueva-sin-dato') });
    await tick(5000);

    expect(s.save).not.toHaveBeenCalled();
    await persistence.stop();
  });

  it('los cambios de otra cuenta no hacen escribir', async () => {
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE);
    await tick();
    s.save.mockClear();

    seed(['today', OTHER, 'plan'], 'ajeno', NOW);
    client.removeQueries({ queryKey: ['today', OTHER, 'plan'] });
    await tick(5000);

    expect(s.save).not.toHaveBeenCalled();
    await persistence.stop();
  });

  it('las escrituras no se solapan: la segunda espera a que acabe la primera', async () => {
    let finishFirst: () => void = () => undefined;
    const s = store({
      save: jest
        .fn<Promise<void>, [string]>()
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              finishFirst = resolve;
            }),
        )
        .mockResolvedValue(undefined),
    });
    const persistence = startQueryCachePersistence(client, s, SCOPE);
    await tick();
    expect(s.save).toHaveBeenCalledTimes(1);

    seed(key('a'), 'cambio', NOW);
    await tick();
    expect(s.save).toHaveBeenCalledTimes(1);

    finishFirst();
    await tick(0);
    expect(s.save).toHaveBeenCalledTimes(2);
    expect(saved(s, 1).queries.map((query) => query.data)).toEqual(['cambio']);
    await persistence.stop();
  });

  it('una escritura que falla se registra (sin datos) y no impide las siguientes', async () => {
    const s = store({
      save: jest
        .fn<Promise<void>, [string]>()
        .mockRejectedValueOnce(new Error('database or disk is full'))
        .mockResolvedValue(undefined),
    });
    const persistence = startQueryCachePersistence(client, s, SCOPE);
    seed(key('plan'), { peso: '72,5' }, NOW);
    await tick();

    expect(records.map((record) => [record.level, record.event])).toEqual([
      ['warn', 'query_cache.save_failed'],
    ]);
    expect(JSON.stringify(records)).not.toMatch(/72,5/u);

    seed(key('plan'), { peso: '73' }, NOW + 1);
    await tick();
    expect(s.save).toHaveBeenCalledTimes(2);
    await persistence.stop();
  });

  it('si el volcado tuvo que dejar consultas fuera por el tope, lo registra con cuántas', async () => {
    seed(key('a'), 'x'.repeat(200), NOW - 1);
    seed(key('b'), 'y'.repeat(200), NOW);
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE, { maxChars: 350 });
    await tick();

    expect(records.map((record) => [record.level, record.event, record.fields])).toEqual([
      ['info', 'query_cache.truncated', { count: 1 }],
    ]);
    expect(saved(s, 0).queries).toHaveLength(1);
    await persistence.stop();
  });

  it('el intervalo y el reloj se pueden cambiar', async () => {
    const s = store();
    const persistence = startQueryCachePersistence(client, s, SCOPE, {
      intervalMs: 50,
      now: () => 42,
    });
    await tick(50);
    expect(s.save).toHaveBeenCalledTimes(1);
    expect(saved(s, 0).savedAt).toBe(42);
    await persistence.stop();
  });

  describe('flush', () => {
    it('escribe ya lo pendiente y resuelve cuando acaba la escritura', async () => {
      const s = store();
      const persistence = startQueryCachePersistence(client, s, SCOPE);
      seed(key('a'), 'x', NOW);

      await persistence.flush();
      expect(s.save).toHaveBeenCalledTimes(1);
      expect(saved(s, 0).queries.map((query) => query.data)).toEqual(['x']);

      // Y el aviso del intervalo ya no escribe otra vez.
      await tick(5000);
      expect(s.save).toHaveBeenCalledTimes(1);
      await persistence.stop();
    });

    it('sin nada pendiente no escribe, pero espera a la escritura que estuviera en curso', async () => {
      let finish: () => void = () => undefined;
      const s = store({
        save: jest.fn(
          (_payload: string) =>
            new Promise<void>((resolve) => {
              finish = resolve;
            }),
        ),
      });
      const persistence = startQueryCachePersistence(client, s, SCOPE);
      await tick();
      expect(s.save).toHaveBeenCalledTimes(1);

      let flushed = false;
      const flushing = persistence.flush().then(() => {
        flushed = true;
      });
      await tick(0);
      expect(flushed).toBe(false);
      expect(s.save).toHaveBeenCalledTimes(1);

      finish();
      await flushing;
      expect(flushed).toBe(true);
      await persistence.stop();
    });

    it('tras un flush, un cambio nuevo vuelve a esperar su intervalo ENTERO (no el del aviso anterior)', async () => {
      const s = store();
      const persistence = startQueryCachePersistence(client, s, SCOPE);
      await persistence.flush();
      s.save.mockClear();

      // El aviso del arranque habría vencido en el segundo 1: el cambio de aquí (segundo 0,5) espera hasta el 1,5.
      await tick(500);
      seed(key('a'), 'x', NOW);
      await tick(999);
      expect(s.save).not.toHaveBeenCalled();
      await tick(1);
      expect(s.save).toHaveBeenCalledTimes(1);
      await persistence.stop();
    });
  });

  describe('stop', () => {
    it('deja de escuchar: lo pendiente se abandona y los cambios nuevos no se guardan', async () => {
      const s = store();
      const persistence = startQueryCachePersistence(client, s, SCOPE);
      seed(key('a'), 'x', NOW);

      await persistence.stop();
      // Ya no queda ningún aviso pendiente (ni el del cambio ni el del arranque).
      expect(jest.getTimerCount()).toBe(0);
      seed(key('b'), 'y', NOW);
      await tick(10_000);
      expect(s.save).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('espera a la escritura que ya estaba en curso, y una escritura que aún no había empezado se abandona', async () => {
      let finishFirst: () => void = () => undefined;
      const s = store({
        save: jest.fn(
          (_payload: string) =>
            new Promise<void>((resolve) => {
              finishFirst = resolve;
            }),
        ),
      });
      const persistence = startQueryCachePersistence(client, s, SCOPE);
      await tick();
      expect(s.save).toHaveBeenCalledTimes(1);
      seed(key('a'), 'x', NOW);
      await tick();
      // La segunda escritura espera a la primera (cola interna).

      let stopped = false;
      const stopping = persistence.stop().then(() => {
        stopped = true;
      });
      await tick(0);
      expect(stopped).toBe(false);

      finishFirst();
      await stopping;
      expect(stopped).toBe(true);
      await tick(5000);
      expect(s.save).toHaveBeenCalledTimes(1);
    });

    it('se puede llamar dos veces', async () => {
      const persistence = startQueryCachePersistence(client, store(), SCOPE);
      await persistence.stop();
      await expect(persistence.stop()).resolves.toBeUndefined();
    });

    it('un flush después de parar no escribe', async () => {
      const s = store();
      const persistence = startQueryCachePersistence(client, s, SCOPE);
      await persistence.stop();
      await persistence.flush();
      expect(s.save).not.toHaveBeenCalled();
    });
  });
});
