import { ERROR_CATALOG, ERROR_KINDS, mapSupabaseError, type AppErrorCode } from '@/core/errors';

import { classifyFailure, isGlobalFailure, type FailureClass } from '../failure';
import { failureOf } from '@/testing/outbox-fixtures';

describe('classifyFailure: por tipo de error', () => {
  const byKind: [AppErrorCode, FailureClass][] = [
    ['network', 'retry'],
    ['server', 'retry'],
    ['rate_limited', 'retry'],
    ['auth', 'auth'],
    ['unknown', 'uncertain'],
    ['forbidden', 'permanent'],
    ['not_found', 'permanent'],
    ['conflict', 'permanent'],
    ['validation', 'permanent'],
  ];

  it.each(byKind)('%s → %s', (code, expected) => {
    expect(classifyFailure(failureOf(code))).toBe(expected);
  });

  it('cubre todos los tipos del catálogo (uno nuevo obliga a decidir qué se hace con él)', () => {
    expect(byKind.map(([code]) => ERROR_CATALOG[code].kind).sort()).toEqual(
      [...ERROR_KINDS].sort(),
    );
  });

  it('los códigos de negocio se tratan por su tipo', () => {
    expect(classifyFailure(failureOf('plan_archived'))).toBe('permanent');
    expect(classifyFailure(failureOf('not_linked'))).toBe('permanent');
    expect(classifyFailure(failureOf('consent_missing'))).toBe('permanent');
    expect(classifyFailure(failureOf('plan_empty'))).toBe('permanent');
    expect(classifyFailure(failureOf('limit_reached'))).toBe('permanent');
  });
});

describe('la API cerrada a mano en un incidente (docs/runbooks/incidente.md)', () => {
  // Lo que contesta PostgREST con la función de la guía: si la app no lo tomara por pasajero, los móviles darían lo pendiente por rechazado.
  it('se reintenta: lo registrado espera en el móvil', () => {
    const closed = { code: 'PT503', message: 'server', details: null, hint: null };
    const error = mapSupabaseError(closed);
    expect(error.code).toBe('server');
    expect(classifyFailure(error)).toBe('retry');
  });
});

describe('classifyFailure: el código de la base de datos manda sobre el tipo', () => {
  it('23505 (clave única) es éxito: la fila ya estaba', () => {
    expect(classifyFailure(failureOf('conflict', { code: '23505', status: 409 }))).toBe(
      'duplicate',
    );
  });

  it('un 409 sin código también', () => {
    expect(classifyFailure(failureOf('conflict', { status: 409 }))).toBe('duplicate');
  });

  it('un 409 con otro código NO es éxito (23503: clave foránea, p. ej. un plan archivado)', () => {
    expect(classifyFailure(failureOf('conflict', { code: '23503', status: 409 }))).toBe(
      'permanent',
    );
    expect(classifyFailure(failureOf('conflict', { code: 'PGRST116', status: 409 }))).toBe(
      'permanent',
    );
  });

  it('«ya enviado» (submit_checkin sobre un check-in enviado) es éxito', () => {
    expect(classifyFailure(failureOf('already_submitted'))).toBe('duplicate');
  });

  it('42501 es definitivo aunque `mapSupabaseError` lo llame `auth` (un trigger propio)', () => {
    // Sin el texto «row-level security» el mapa dice `auth`: tratarlo así haría repetir para siempre una fila que nunca entrará.
    const trigger = mapSupabaseError({ code: '42501', message: 'meal not available' });
    expect(trigger.kind).toBe('auth');
    expect(classifyFailure(trigger)).toBe('permanent');
    expect(classifyFailure(failureOf('forbidden', { code: '42501', status: 403 }))).toBe(
      'permanent',
    );
  });

  it('42501 con un 401 sí es sesión (rol anon)', () => {
    expect(classifyFailure(failureOf('auth', { code: '42501', status: 401 }))).toBe('auth');
  });

  it('un 401 sin código SQL es sesión', () => {
    expect(classifyFailure(failureOf('auth', { status: 401 }))).toBe('auth');
  });
});

describe('classifyFailure: con lo que devuelve `mapSupabaseError` de errores de Supabase', () => {
  const classified = (error: unknown) => classifyFailure(mapSupabaseError(error));

  it('un fetch sin respuesta es pasajero', () => {
    expect(classified(new TypeError('Network request failed'))).toBe('retry');
    expect(classified({ code: '', message: 'FetchError: x' })).toBe('retry');
  });

  it('un 5xx y los códigos de servidor son pasajeros', () => {
    expect(classified({ status: 503 })).toBe('retry');
    expect(classified({ code: '57014', message: 'canceling statement' })).toBe('retry');
    expect(classified({ code: 'PGRST000', message: 'x' })).toBe('retry');
  });

  it('un 429 espera', () => {
    expect(classified({ status: 429 })).toBe('retry');
  });

  it('un JWT caducado pide renovar la sesión', () => {
    expect(classified({ code: 'PGRST301', message: 'JWT expired' })).toBe('auth');
    expect(classified({ code: 'bad_jwt', status: 401 })).toBe('auth');
  });

  it('la RLS, un dato fuera de rango y una clave foránea son definitivos', () => {
    expect(
      classified({ code: '42501', message: 'new row violates row-level security policy' }),
    ).toBe('permanent');
    expect(classified({ code: '23514', message: 'check constraint' })).toBe('permanent');
    expect(classified({ code: '22003', message: 'out of range' })).toBe('permanent');
    expect(classified({ code: '23503', message: 'foreign key', status: 409 })).toBe('permanent');
    expect(classified({ status: 400 })).toBe('permanent');
  });

  it('una clave duplicada es éxito', () => {
    expect(classified({ code: '23505', message: 'duplicate key', status: 409 })).toBe('duplicate');
  });

  it('un error que se lanza con un código del catálogo (las RPC) se trata por su código', () => {
    expect(classified({ message: 'plan_archived' })).toBe('permanent');
    expect(classified({ message: 'already_submitted' })).toBe('duplicate');
  });

  it('lo que no se reconoce es incierto', () => {
    expect(classified({ code: 'P0001', message: 'algo raro' })).toBe('uncertain');
    expect(classified(undefined)).toBe('uncertain');
  });
});

describe('isGlobalFailure: un fallo que dice algo de TODOS los envíos', () => {
  it('sin red y con el límite de peticiones alcanzado: sí', () => {
    expect(isGlobalFailure(failureOf('network'))).toBe(true);
    expect(isGlobalFailure(failureOf('rate_limited', { status: 429 }))).toBe(true);
  });

  it('un 5xx puede ser de una sola fila: no corta la tanda', () => {
    expect(isGlobalFailure(failureOf('server', { status: 500 }))).toBe(false);
  });

  it('lo definitivo, la sesión y lo desconocido son de la fila, no de la red', () => {
    for (const code of ['forbidden', 'validation', 'auth', 'unknown', 'plan_archived'] as const) {
      expect(isGlobalFailure(failureOf(code))).toBe(false);
    }
  });

  it('un éxito idempotente nunca cuenta, aunque lo diga un 409 con código de red', () => {
    expect(isGlobalFailure(failureOf('network', { code: '23505' }))).toBe(false);
  });
});
