import { statusCount, syncStatus, type QueueCounts, type SyncPhaseName } from '../sync-status';

const counts = (pending = 0, sending = 0, failed = 0): QueueCounts => ({
  pending,
  sending,
  failed,
});

describe('syncStatus', () => {
  it('sin nada en la cola está al día, sea cual sea la fase', () => {
    for (const phase of ['idle', 'syncing', 'held', 'paused'] as const) {
      const status = syncStatus(phase, counts());
      expect(status.unsent).toBe(0);
      expect(status.failed).toBe(0);
    }
    expect(syncStatus('idle', counts()).kind).toBe('synced');
    expect(syncStatus('held', counts()).kind).toBe('synced');
    expect(syncStatus('paused', counts()).kind).toBe('synced');
  });

  it('enviando se dice «sincronizando», haya o no ya filas por enviar', () => {
    expect(syncStatus('syncing', counts(0, 1)).kind).toBe('syncing');
    expect(syncStatus('syncing', counts(2, 1)).kind).toBe('syncing');
    expect(syncStatus('syncing', counts()).kind).toBe('syncing');
  });

  it('con filas que esperan su turno y el motor quieto, quedan «pendientes»', () => {
    expect(syncStatus('idle', counts(3))).toEqual({ kind: 'pending', unsent: 3, failed: 0 });
    expect(syncStatus('idle', counts(0, 1))).toEqual({ kind: 'pending', unsent: 1, failed: 0 });
  });

  it('con el motor esperando la conexión y filas guardadas, «en espera»', () => {
    expect(syncStatus('held', counts(2, 1))).toEqual({ kind: 'waiting', unsent: 3, failed: 0 });
  });

  it('con la sesión caducada y filas guardadas, «pausada»', () => {
    expect(syncStatus('paused', counts(1))).toEqual({ kind: 'paused', unsent: 1, failed: 0 });
  });

  it('las rechazadas mandan sobre todo lo demás salvo la sesión caducada', () => {
    for (const phase of ['idle', 'syncing', 'held'] as const) {
      expect(syncStatus(phase, counts(2, 0, 1))).toEqual({ kind: 'failed', unsent: 2, failed: 1 });
    }
    expect(syncStatus('idle', counts(0, 0, 4)).kind).toBe('failed');
    expect(syncStatus('paused', counts(1, 0, 1)).kind).toBe('paused');
  });

  it('con la sesión caducada pero sin nada por enviar, una rechazada se sigue enseñando', () => {
    expect(syncStatus('paused', counts(0, 0, 2))).toEqual({ kind: 'failed', unsent: 0, failed: 2 });
  });

  it('el número de filas por enviar suma las que esperan y las que van de camino', () => {
    expect(syncStatus('idle', counts(5, 2)).unsent).toBe(7);
  });
});

describe('statusCount', () => {
  const phases: SyncPhaseName[] = ['idle', 'syncing', 'held', 'paused'];

  it('al día y sincronizando no llevan número', () => {
    expect(statusCount(syncStatus('idle', counts()))).toBeNull();
    expect(statusCount(syncStatus('syncing', counts(2)))).toBeNull();
  });

  it('pendientes, en espera y pausada dicen cuántas faltan por enviar', () => {
    expect(statusCount(syncStatus('idle', counts(2, 1)))).toBe(3);
    expect(statusCount(syncStatus('held', counts(2)))).toBe(2);
    expect(statusCount(syncStatus('paused', counts(4)))).toBe(4);
  });

  it('con rechazadas dice cuántas son, no las que faltan por enviar', () => {
    expect(statusCount(syncStatus('idle', counts(7, 0, 2)))).toBe(2);
  });

  it('nunca da un número para un estado sin filas por contar', () => {
    for (const phase of phases) {
      const status = syncStatus(phase, counts());
      expect(statusCount(status)).toBeNull();
    }
  });
});
