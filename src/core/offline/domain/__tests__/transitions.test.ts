import { entry, failureOf, NOW } from '@/testing/outbox-fixtures';

import { BACKOFF_MAX_MS } from '../backoff';
import type { OutboxFailure } from '../failure';
import { OUTBOX_STATUSES, type OutboxEntry, type OutboxStatus } from '../outbox-entry';
import {
  MAX_UNKNOWN_ATTEMPTS,
  transition,
  type OutboxEvent,
  type OutboxEventType,
  type Transition,
} from '../transitions';

/** Sin azar: el «jitter» da siempre la mitad del tope (la espera mínima de cada intento). */
const NO_JITTER = (): number => 0;
const ctx = { now: NOW, random: NO_JITTER };

const NETWORK = failureOf('network');
const DUPLICATE = failureOf('conflict', { code: '23505', status: 409 });
const PERMANENT = failureOf('forbidden', { code: '42501', status: 403 });
const EXPIRED_SESSION = failureOf('auth', { status: 401 });
const UNKNOWN = failureOf('unknown');

const EVENTS: Record<OutboxEventType, OutboxEvent> = {
  claim: { type: 'claim' },
  succeed: { type: 'succeed' },
  fail: { type: 'fail', failure: NETWORK },
  recover: { type: 'recover' },
  wake: { type: 'wake' },
  retry: { type: 'retry' },
  discard: { type: 'discard' },
};

function updated(result: Transition): OutboxEntry {
  if (result.kind !== 'update') {
    throw new Error(`se esperaba una actualización y salió «${result.kind}»`);
  }
  return result.entry;
}

const IDENTITY_FIELDS = [
  'id',
  'userId',
  'entity',
  'entityKey',
  'op',
  'payload',
  'createdAt',
] as const;

function expectSameIdentity(after: OutboxEntry, before: OutboxEntry): void {
  for (const field of IDENTITY_FIELDS) {
    expect(after[field]).toBe(before[field]);
  }
}

const IN_STATE: Record<OutboxStatus, OutboxEntry> = {
  pending: entry({ status: 'pending' }),
  sending: entry({ status: 'sending' }),
  failed: entry({ status: 'failed', attempts: 2, lastError: 'forbidden', failedAt: NOW - 1_000 }),
};

describe('transition: qué hecho vale en cada estado', () => {
  const matrix: [OutboxStatus, OutboxEventType, Transition['kind']][] = [
    ['pending', 'claim', 'update'],
    ['pending', 'succeed', 'invalid'],
    ['pending', 'fail', 'invalid'],
    ['pending', 'recover', 'invalid'],
    ['pending', 'wake', 'update'],
    ['pending', 'retry', 'invalid'],
    ['pending', 'discard', 'remove'],
    ['sending', 'claim', 'invalid'],
    ['sending', 'succeed', 'remove'],
    ['sending', 'fail', 'update'],
    ['sending', 'recover', 'update'],
    ['sending', 'wake', 'invalid'],
    ['sending', 'retry', 'invalid'],
    ['sending', 'discard', 'invalid'],
    ['failed', 'claim', 'invalid'],
    ['failed', 'succeed', 'invalid'],
    ['failed', 'fail', 'invalid'],
    ['failed', 'recover', 'invalid'],
    ['failed', 'wake', 'invalid'],
    ['failed', 'retry', 'update'],
    ['failed', 'discard', 'remove'],
  ];

  it('la tabla cubre todas las combinaciones de estado y hecho', () => {
    expect(matrix).toHaveLength(OUTBOX_STATUSES.length * Object.keys(EVENTS).length);
    expect(new Set(matrix.map(([status, event]) => `${status}/${event}`)).size).toBe(matrix.length);
  });

  it.each(matrix)('%s + %s → %s', (status, eventType, expected) => {
    const result = transition(IN_STATE[status], EVENTS[eventType], ctx);
    expect(result.kind).toBe(expected);
    if (result.kind === 'invalid') {
      expect(result.reason).toBe('wrong_status');
    }
  });
});

describe('transition: claim', () => {
  it('pasa una pendiente que ya toca a «enviando» sin tocar nada más', () => {
    const before = entry({ attempts: 2, lastError: 'network', nextAttemptAt: NOW - 500 });
    const after = updated(transition(before, EVENTS.claim, ctx));
    expect(after).toEqual({ ...before, status: 'sending' });
  });

  it('una que justo toca ahora se puede coger', () => {
    expect(transition(entry({ nextAttemptAt: NOW }), EVENTS.claim, ctx).kind).toBe('update');
  });

  it('una que aún no toca no se coge (no_due), por poco que falte', () => {
    expect(transition(entry({ nextAttemptAt: NOW + 1 }), EVENTS.claim, ctx)).toEqual({
      kind: 'invalid',
      reason: 'not_due',
    });
  });
});

describe('transition: succeed, recover, wake, retry y discard', () => {
  it('succeed borra la fila: no hay estado «hecha»', () => {
    expect(transition(IN_STATE.sending, EVENTS.succeed, ctx)).toEqual({ kind: 'remove' });
  });

  it('recover devuelve a la cola la que se estaba enviando al cerrarse la app, ya enviable y sin gastar un intento', () => {
    const before = entry({
      status: 'sending',
      attempts: 2,
      lastError: 'network',
      nextAttemptAt: NOW + 60_000,
    });
    expect(updated(transition(before, EVENTS.recover, ctx))).toEqual({
      ...before,
      status: 'pending',
      nextAttemptAt: NOW,
    });
  });

  it('wake adelanta la espera de una pendiente hasta ahora', () => {
    const before = entry({ attempts: 3, lastError: 'network', nextAttemptAt: NOW + 120_000 });
    expect(updated(transition(before, EVENTS.wake, ctx))).toEqual({
      ...before,
      nextAttemptAt: NOW,
    });
  });

  it('wake no retrasa una que ya tocaba', () => {
    const before = entry({ nextAttemptAt: NOW - 5_000 });
    expect(updated(transition(before, EVENTS.wake, ctx)).nextAttemptAt).toBe(NOW - 5_000);
  });

  it('retry deja una definitiva como nueva: sin intentos, sin error, sin fecha de fallo y ya enviable', () => {
    const before = entry({
      status: 'failed',
      attempts: 4,
      nextAttemptAt: NOW - 90_000,
      lastError: 'forbidden',
      failedAt: NOW - 90_000,
    });
    expect(updated(transition(before, EVENTS.retry, ctx))).toEqual({
      ...before,
      status: 'pending',
      attempts: 0,
      nextAttemptAt: NOW,
      lastError: null,
      failedAt: null,
    });
  });

  it('discard borra una pendiente o una definitiva, pero nunca una que se está enviando', () => {
    expect(transition(IN_STATE.pending, EVENTS.discard, ctx)).toEqual({ kind: 'remove' });
    expect(transition(IN_STATE.failed, EVENTS.discard, ctx)).toEqual({ kind: 'remove' });
    expect(transition(IN_STATE.sending, EVENTS.discard, ctx)).toEqual({
      kind: 'invalid',
      reason: 'wrong_status',
    });
  });
});

describe('transition: fail según el fallo', () => {
  const sending = (attempts = 0): OutboxEntry => entry({ status: 'sending', attempts });
  const fail = (failure: OutboxFailure, attempts = 0): Transition =>
    transition(sending(attempts), { type: 'fail', failure }, ctx);

  it('un fallo pasajero vuelve a la cola, cuenta un intento y espera (con «jitter» mínimo, 1 s)', () => {
    expect(updated(fail(NETWORK))).toEqual({
      ...sending(),
      status: 'pending',
      attempts: 1,
      lastError: 'network',
      nextAttemptAt: NOW + 1_000,
    });
  });

  it('la espera crece con los intentos: 1 s, 2 s, 4 s…', () => {
    const waits = [0, 1, 2, 3].map(
      (attempts) => updated(fail(NETWORK, attempts)).nextAttemptAt - NOW,
    );
    expect(waits).toEqual([1_000, 2_000, 4_000, 8_000]);
  });

  it('la espera tiene tope: nunca pasa de 5 minutos', () => {
    const wait = updated(
      transition(sending(40), { type: 'fail', failure: NETWORK }, { now: NOW, random: () => 1 }),
    ).nextAttemptAt;
    expect(wait - NOW).toBe(BACKOFF_MAX_MS);
  });

  it('sin azar inyectado usa Math.random', () => {
    const random = jest.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const after = updated(
        transition(sending(), { type: 'fail', failure: NETWORK }, { now: NOW }),
      );
      expect(after.nextAttemptAt - NOW).toBe(1_000);
      expect(random).toHaveBeenCalledTimes(1);
    } finally {
      random.mockRestore();
    }
  });

  it('un servidor que da error 5xx o un límite de peticiones también se reintenta', () => {
    for (const code of ['server', 'rate_limited'] as const) {
      const after = updated(fail(failureOf(code)));
      expect(after.status).toBe('pending');
      expect(after.attempts).toBe(1);
      expect(after.lastError).toBe(code);
    }
  });

  it('un fallo repetido de la clave única es éxito: la fila se borra', () => {
    expect(fail(DUPLICATE)).toEqual({ kind: 'remove' });
  });

  it('un fallo definitivo (RLS, clave foránea, dato inválido) deja la fila en «failed» con su código y la hora', () => {
    expect(updated(fail(PERMANENT, 1))).toEqual({
      ...sending(),
      status: 'failed',
      attempts: 2,
      lastError: 'forbidden',
      failedAt: NOW,
    });
  });

  it('un fallo definitivo lo es al primer intento (no se reintenta)', () => {
    expect(updated(fail(failureOf('validation'))).status).toBe('failed');
    expect(updated(fail(failureOf('conflict', { code: '23503', status: 409 }))).status).toBe(
      'failed',
    );
  });

  it('una sesión caducada vuelve a la cola ya enviable y NO cuenta como intento', () => {
    expect(updated(fail(EXPIRED_SESSION, 2))).toEqual({
      ...sending(2),
      status: 'pending',
      attempts: 2,
      lastError: 'auth',
      nextAttemptAt: NOW,
    });
  });

  it('la sesión caducada nunca lleva a «failed», por muchas veces que pase', () => {
    let current = sending();
    for (let i = 0; i < 20; i += 1) {
      current = updated(transition(current, { type: 'fail', failure: EXPIRED_SESSION }, ctx));
      expect(current.status).toBe('pending');
      current = updated(transition(current, EVENTS.claim, ctx));
    }
    expect(current.attempts).toBe(0);
  });

  it('un fallo desconocido se reintenta pocas veces y a la tercera es definitivo', () => {
    expect(MAX_UNKNOWN_ATTEMPTS).toBe(3);
    const first = updated(fail(UNKNOWN, 0));
    const second = updated(fail(UNKNOWN, 1));
    const third = updated(fail(UNKNOWN, 2));
    expect([first.status, second.status, third.status]).toEqual(['pending', 'pending', 'failed']);
    expect(third).toMatchObject({ attempts: 3, lastError: 'unknown', failedAt: NOW });
    expect(second.nextAttemptAt - NOW).toBe(2_000);
  });

  it('un fallo pasajero NO se vuelve definitivo por acumular intentos', () => {
    expect(updated(fail(NETWORK, 50)).status).toBe('pending');
  });

  it('el motivo guardado es solo el código del catálogo, no un mensaje', () => {
    const after = updated(fail(PERMANENT));
    expect(after.lastError).toBe('forbidden');
    expect(JSON.stringify(after)).not.toMatch(/row-level|policy|violates/i);
  });
});

describe('transition: pureza', () => {
  it('no cambia la fila que recibe, aunque esté congelada, en ningún estado ni hecho', () => {
    const failures = [NETWORK, DUPLICATE, PERMANENT, EXPIRED_SESSION, UNKNOWN];
    for (const status of OUTBOX_STATUSES) {
      const before = Object.freeze({ ...IN_STATE[status] });
      const snapshot = { ...before };
      const events: OutboxEvent[] = [
        ...Object.values(EVENTS),
        ...failures.map((failure): OutboxEvent => ({ type: 'fail', failure })),
      ];
      for (const event of events) {
        expect(() => transition(before, event, ctx)).not.toThrow();
        expect(before).toEqual(snapshot);
      }
    }
  });

  it('la fila nueva es un objeto distinto y conserva la identidad de la original', () => {
    const before = IN_STATE.pending;
    const after = updated(transition(before, EVENTS.claim, ctx));
    expect(after).not.toBe(before);
    expectSameIdentity(after, before);
  });

  it('el mismo hecho con el mismo reloj y el mismo azar da el mismo resultado', () => {
    const run = (): Transition => transition(IN_STATE.sending, EVENTS.fail, ctx);
    expect(run()).toEqual(run());
  });
});

describe('transition: recorridos completos', () => {
  const claim = (current: OutboxEntry, now: number): Transition =>
    transition(current, EVENTS.claim, { now, random: NO_JITTER });

  it('lo normal: se coge, llega y se borra', () => {
    const sending = updated(claim(entry(), NOW));
    expect(transition(sending, EVENTS.succeed, ctx)).toEqual({ kind: 'remove' });
  });

  it('sin red: falla, espera, y al tocar de nuevo se envía', () => {
    const failed = updated(
      transition(updated(claim(entry(), NOW)), { type: 'fail', failure: NETWORK }, ctx),
    );
    expect(claim(failed, NOW + 999)).toEqual({ kind: 'invalid', reason: 'not_due' });
    const again = updated(claim(failed, NOW + 1_000));
    expect(again.status).toBe('sending');
    expect(transition(again, EVENTS.succeed, ctx)).toEqual({ kind: 'remove' });
  });

  it('sin red y vuelve la conexión: «wake» la adelanta aunque la espera sea larga', () => {
    let current = entry();
    for (let i = 0; i < 6; i += 1) {
      current = updated(claim(current, current.nextAttemptAt));
      current = updated(transition(current, { type: 'fail', failure: NETWORK }, ctx));
    }
    expect(current.nextAttemptAt).toBeGreaterThan(NOW + 30_000);
    const woken = updated(transition(current, EVENTS.wake, ctx));
    expect(woken.nextAttemptAt).toBe(NOW);
    expect(claim(woken, NOW).kind).toBe('update');
  });

  it('la app se cierra enviando: al volver se recupera y se reenvía', () => {
    const sending = updated(claim(entry(), NOW));
    const recovered = updated(transition(sending, EVENTS.recover, ctx));
    expect(recovered.status).toBe('pending');
    const resent = updated(claim(recovered, NOW));
    expect(transition(resent, EVENTS.succeed, ctx)).toEqual({ kind: 'remove' });
  });

  it('la sesión caduca: se reenvía de inmediato, sin gastar intentos', () => {
    const sending = updated(claim(entry(), NOW));
    const back = updated(transition(sending, { type: 'fail', failure: EXPIRED_SESSION }, ctx));
    expect(back).toMatchObject({ status: 'pending', attempts: 0, nextAttemptAt: NOW });
    expect(claim(back, NOW).kind).toBe('update');
  });

  it('un rechazo definitivo la deja a la vista; la persona la reintenta y, si llega, desaparece', () => {
    const sending = updated(claim(entry(), NOW));
    const failed = updated(transition(sending, { type: 'fail', failure: PERMANENT }, ctx));
    expect(failed.status).toBe('failed');
    const retried = updated(transition(failed, EVENTS.retry, { now: NOW + 5_000 }));
    expect(retried).toMatchObject({
      status: 'pending',
      attempts: 0,
      lastError: null,
      failedAt: null,
      nextAttemptAt: NOW + 5_000,
    });
    const resent = updated(claim(retried, NOW + 5_000));
    expect(transition(resent, EVENTS.succeed, ctx)).toEqual({ kind: 'remove' });
  });

  it('un fallo desconocido que se repite acaba definitivo y la persona puede descartarlo', () => {
    let current = entry();
    for (let i = 0; i < MAX_UNKNOWN_ATTEMPTS; i += 1) {
      current = updated(claim(current, current.nextAttemptAt));
      current = updated(
        transition(current, { type: 'fail', failure: UNKNOWN }, { now: current.nextAttemptAt }),
      );
    }
    expect(current.status).toBe('failed');
    expect(transition(current, EVENTS.discard, ctx)).toEqual({ kind: 'remove' });
  });
});

describe('transition: invariantes con secuencias al azar', () => {
  /** Un generador con semilla (mulberry32): la prueba es repetible y, si falla, se reproduce. */
  function seeded(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const FAILURES = [NETWORK, DUPLICATE, PERMANENT, EXPIRED_SESSION, UNKNOWN, failureOf('server')];
  const EVENT_LIST: OutboxEvent[] = [
    ...Object.values(EVENTS).filter((event) => event.type !== 'fail'),
    ...FAILURES.map((failure): OutboxEvent => ({ type: 'fail', failure })),
  ];

  it('en cualquier secuencia de hechos la fila se mantiene coherente', () => {
    let invalid = 0;
    let removed = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const random = seeded(seed);
      let current = entry({ id: `row-${seed}` });
      let now = NOW;
      for (let step = 0; step < 40; step += 1) {
        now += Math.floor(random() * 10 * 60 * 1000);
        const event = EVENT_LIST[Math.floor(random() * EVENT_LIST.length)] ?? EVENTS.claim;
        const result = transition(current, event, { now, random });
        if (result.kind === 'remove') {
          removed += 1;
          break;
        }
        if (result.kind === 'invalid') {
          invalid += 1;
          continue;
        }
        const next = result.entry;
        expectSameIdentity(next, current);
        expect(OUTBOX_STATUSES).toContain(next.status);
        expect(Number.isInteger(next.attempts)).toBe(true);
        expect(next.attempts).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(next.nextAttemptAt)).toBe(true);
        expect(next.failedAt !== null).toBe(next.status === 'failed');
        if (next.status === 'failed') {
          expect(next.lastError).not.toBeNull();
        }
        if (event.type === 'fail') {
          expect(next.attempts - current.attempts).toBeLessThanOrEqual(1);
        } else if (event.type !== 'retry') {
          expect(next.attempts).toBe(current.attempts);
        }
        if (next.status === 'pending' && event.type === 'fail') {
          expect(next.nextAttemptAt - now).toBeLessThanOrEqual(BACKOFF_MAX_MS);
        }
        current = next;
      }
    }
    // La prueba solo vale si recorre de verdad los tres resultados.
    expect(invalid).toBeGreaterThan(100);
    expect(removed).toBeGreaterThan(100);
  });
});
