import { renderHook } from '@testing-library/react-native';

import '@/core/i18n';

import { statusCount, type SyncStatus, type SyncStatusKind } from '../../domain/sync-status';
import { STATUS_MARKS, useStatusTexts } from '../status-texts';

async function textsOf(status: SyncStatus) {
  const { result } = await renderHook(() => useStatusTexts());
  return result.current(status);
}

describe('STATUS_MARKS', () => {
  it('cada estado lleva su signo (el estado nunca va solo por color)', () => {
    expect(STATUS_MARKS).toEqual({
      synced: '✓',
      syncing: '↻',
      pending: '…',
      waiting: '…',
      paused: '!',
      failed: '!',
    });
  });
});

describe('useStatusTexts', () => {
  it('al día', async () => {
    expect(await textsOf({ kind: 'synced', unsent: 0, failed: 0 })).toEqual({
      badge: 'Sincronizado',
      title: 'Todo está sincronizado',
      description: 'No hay registros pendientes de enviar.',
    });
  });

  it('enviando', async () => {
    expect(await textsOf({ kind: 'syncing', unsent: 2, failed: 0 })).toEqual({
      badge: 'Sincronizando',
      title: 'Sincronizando…',
      description: 'Se están enviando tus registros al servidor.',
    });
  });

  it('pendientes: cuenta lo que falta por enviar, con su plural', async () => {
    expect(await textsOf({ kind: 'pending', unsent: 1, failed: 0 })).toEqual({
      badge: '1 pendiente',
      title: '1 registro por enviar',
      description: 'Están guardados en este dispositivo y se enviarán solos.',
    });
    expect(await textsOf({ kind: 'pending', unsent: 3, failed: 5 })).toMatchObject({
      badge: '3 pendientes',
      title: '3 registros por enviar',
    });
  });

  it('sin conexión: cuenta lo que falta por enviar, con su plural', async () => {
    const description =
      'Ahora no se puede llegar al servidor. Tus registros están a salvo en este dispositivo y se enviarán solos cuando vuelva la conexión.';
    expect(await textsOf({ kind: 'waiting', unsent: 1, failed: 0 })).toEqual({
      badge: '1 en espera',
      title: '1 registro esperando conexión',
      description,
    });
    expect(await textsOf({ kind: 'waiting', unsent: 4, failed: 2 })).toEqual({
      badge: '4 en espera',
      title: '4 registros esperando conexión',
      description,
    });
  });

  it('sesión caducada: sin número', async () => {
    expect(await textsOf({ kind: 'paused', unsent: 3, failed: 1 })).toEqual({
      badge: 'Sesión caducada',
      title: 'Tu sesión ha caducado',
      description:
        'Tus registros siguen guardados en este dispositivo. Inicia sesión de nuevo para enviarlos.',
    });
  });

  it('con error: cuenta las rechazadas, no las pendientes, y concuerda el plural', async () => {
    expect(await textsOf({ kind: 'failed', unsent: 7, failed: 1 })).toEqual({
      badge: '1 con error',
      title: '1 registro no se ha podido guardar',
      description: 'El servidor lo ha rechazado: puedes reintentar o descartarlo.',
    });
    expect(await textsOf({ kind: 'failed', unsent: 0, failed: 2 })).toEqual({
      badge: '2 con error',
      title: '2 registros no se han podido guardar',
      description: 'El servidor los ha rechazado: puedes reintentar o descartarlos.',
    });
  });

  it('los estados sin número en su texto no lo inventan', async () => {
    const kinds: SyncStatusKind[] = ['synced', 'syncing', 'paused'];
    for (const kind of kinds) {
      const { badge, title } = await textsOf({ kind, unsent: 9, failed: 9 });
      expect(`${badge} ${title}`).not.toMatch(/\d/);
    }
    expect(statusCount({ kind: 'synced', unsent: 9, failed: 9 })).toBeNull();
    expect(statusCount({ kind: 'syncing', unsent: 9, failed: 9 })).toBeNull();
  });
});
