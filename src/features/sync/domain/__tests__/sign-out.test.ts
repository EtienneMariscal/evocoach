import { planSignOut, type QueueCounts } from '../sign-out';

const counts = (pending = 0, sending = 0, failed = 0): QueueCounts => ({
  pending,
  sending,
  failed,
});

describe('planSignOut', () => {
  it('sin filas se cierra sin preguntar, con la fase que sea', () => {
    for (const phase of ['idle', 'syncing', 'held', 'paused'] as const) {
      expect(planSignOut(phase, counts())).toEqual({ kind: 'clean' });
    }
  });

  it('con filas por enviar y la sesión en pie se ofrece enviar', () => {
    expect(planSignOut('idle', counts(2))).toEqual({ kind: 'ask', count: 2, offer: 'sync' });
    expect(planSignOut('held', counts(1))).toEqual({ kind: 'ask', count: 1, offer: 'sync' });
    expect(planSignOut('syncing', counts(0, 1))).toEqual({ kind: 'ask', count: 1, offer: 'sync' });
  });

  it('cuenta todas las filas: por enviar, enviándose y rechazadas', () => {
    expect(planSignOut('idle', counts(2, 1, 3))).toEqual({ kind: 'ask', count: 6, offer: 'sync' });
  });

  it('con la sesión caducada no se ofrece enviar sino conservar, tenga las filas que tenga', () => {
    expect(planSignOut('paused', counts(2))).toEqual({ kind: 'ask', count: 2, offer: 'keep' });
    expect(planSignOut('paused', counts(0, 0, 1))).toEqual({
      kind: 'ask',
      count: 1,
      offer: 'keep',
    });
  });

  it('con la sesión caducada y sin filas no hay nada que conservar: se cierra sin preguntar', () => {
    expect(planSignOut('paused', counts())).toEqual({ kind: 'clean' });
  });

  it('solo con filas rechazadas no hay nada que enviar: solo queda descartar o cancelar', () => {
    expect(planSignOut('idle', counts(0, 0, 2))).toEqual({ kind: 'ask', count: 2, offer: null });
  });

  it('si ya se intentó enviar y quedan filas, no se vuelve a ofrecer enviar', () => {
    expect(planSignOut('idle', counts(1), { syncTried: true })).toEqual({
      kind: 'ask',
      count: 1,
      offer: null,
    });
    expect(planSignOut('idle', counts(1), { syncTried: false })).toEqual({
      kind: 'ask',
      count: 1,
      offer: 'sync',
    });
  });

  it('haber intentado enviar no quita la oferta de conservar con la sesión caducada', () => {
    expect(planSignOut('paused', counts(1), { syncTried: true })).toEqual({
      kind: 'ask',
      count: 1,
      offer: 'keep',
    });
  });
});
