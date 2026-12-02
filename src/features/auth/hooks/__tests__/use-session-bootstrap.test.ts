import { act, renderHook } from '@testing-library/react-native';
import { StrictMode } from 'react';

import { getSupabase, registerAuthAutoRefresh } from '@/core/supabase';

import { readPersistedSession } from '../../data/persisted-session';
import { LOADING_SESSION, type AuthSessionLike } from '../../domain/session-state';
import {
  createFakeAuthClient,
  fakeAuthSession,
  type FakeAuthClient,
} from '../../testing/fake-auth-client';
import { useSessionStore } from '../session-store';
import { useSessionBootstrap } from '../use-session-bootstrap';

jest.mock('@/core/supabase', () => ({
  getSupabase: jest.fn(),
  registerAuthAutoRefresh: jest.fn(),
}));
jest.mock('../../data/persisted-session', () => ({ readPersistedSession: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);
const mockRegisterAutoRefresh = jest.mocked(registerAuthAutoRefresh);
const mockRead = jest.mocked(readPersistedSession);

let fake: FakeAuthClient;
let stopRefresh: jest.Mock;

/** Una lectura de la sesión guardada que se resuelve cuando la prueba quiere. */
function deferredRead() {
  let resolve: (session: AuthSessionLike | null) => void = () => undefined;
  mockRead.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  return (session: AuthSessionLike | null) => resolve(session);
}

const mountBootstrap = () =>
  renderHook(() => {
    useSessionBootstrap();
  });

beforeEach(() => {
  useSessionStore.setState(LOADING_SESSION);
  fake = createFakeAuthClient();
  stopRefresh = jest.fn();
  mockGetSupabase.mockReset().mockReturnValue(fake.client);
  mockRegisterAutoRefresh.mockReset().mockReturnValue(stopRefresh);
  mockRead.mockReset().mockResolvedValue(null);
});

describe('useSessionBootstrap', () => {
  it('activa la renovación del token una vez y se suscribe a los cambios de la sesión', async () => {
    await mountBootstrap();

    expect(mockRegisterAutoRefresh).toHaveBeenCalledTimes(1);
    expect(mockRegisterAutoRefresh).toHaveBeenCalledWith(fake.client);
    expect(fake.subscribers()).toBe(1);
  });

  it('sigue cargando hasta que se lee la sesión guardada', async () => {
    deferredRead();

    await mountBootstrap();

    expect(useSessionStore.getState().status).toBe('loading');
  });

  it('la sesión guardada saca a la app de «cargando»', async () => {
    mockRead.mockResolvedValue(fakeAuthSession('u-1'));

    await mountBootstrap();

    expect(useSessionStore.getState()).toMatchObject({
      status: 'signed-in',
      user: { id: 'u-1', email: 'ana@example.com' },
    });
  });

  it('sin sesión guardada, pasa a «sin sesión»', async () => {
    await mountBootstrap();

    expect(useSessionStore.getState().status).toBe('signed-out');
  });

  it('el INITIAL_SESSION de Supabase no cambia nada (puede llegar como «sin sesión» si no hay red)', async () => {
    mockRead.mockResolvedValue(fakeAuthSession('u-1'));
    await mountBootstrap();

    await act(async () => {
      fake.emit('INITIAL_SESSION', null);
    });

    expect(useSessionStore.getState().status).toBe('signed-in');
  });

  it('sigue después los cierres y los inicios de sesión', async () => {
    mockRead.mockResolvedValue(fakeAuthSession('u-1'));
    await mountBootstrap();

    await act(async () => {
      fake.emit('SIGNED_OUT', null);
    });
    expect(useSessionStore.getState().status).toBe('signed-out');

    await act(async () => {
      fake.emit('SIGNED_IN', fakeAuthSession('u-2'));
    });
    expect(useSessionStore.getState()).toMatchObject({ status: 'signed-in', user: { id: 'u-2' } });
  });

  it('un cierre de sesión que llega antes de terminar la lectura manda sobre ella', async () => {
    const finishRead = deferredRead();
    await mountBootstrap();

    await act(async () => {
      fake.emit('SIGNED_OUT', null);
    });
    await act(async () => {
      finishRead(fakeAuthSession('u-1'));
    });

    expect(useSessionStore.getState().status).toBe('signed-out');
  });

  it('al desmontar cancela la suscripción y la renovación', async () => {
    const { unmount } = await mountBootstrap();

    await unmount();

    expect(fake.subscribers()).toBe(0);
    expect(stopRefresh).toHaveBeenCalledTimes(1);
  });

  it('con el montaje doble de StrictMode queda una sola suscripción y se lee la sesión guardada', async () => {
    mockRead.mockResolvedValue(fakeAuthSession('u-1'));

    const { unmount } = await renderHook(
      () => {
        useSessionBootstrap();
      },
      { wrapper: StrictMode },
    );

    expect(fake.subscribers()).toBe(1);
    expect(mockRegisterAutoRefresh).toHaveBeenCalledTimes(2);
    expect(stopRefresh).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().status).toBe('signed-in');

    await unmount();
    expect(fake.subscribers()).toBe(0);
    expect(stopRefresh).toHaveBeenCalledTimes(2);
  });

  it('si se desmonta antes de terminar la lectura, no toca el estado después', async () => {
    const finishRead = deferredRead();
    const { unmount } = await mountBootstrap();
    await unmount();

    await act(async () => {
      finishRead(fakeAuthSession('u-1'));
    });

    expect(useSessionStore.getState().status).toBe('loading');
  });

  it('el estado guardado nunca contiene los tokens', async () => {
    mockRead.mockResolvedValue(fakeAuthSession('u-1'));
    await mountBootstrap();
    await act(async () => {
      fake.emit('TOKEN_REFRESHED', fakeAuthSession('u-1'));
    });

    const state = JSON.stringify(useSessionStore.getState());
    expect(state).not.toContain('access-u-1');
    expect(state).not.toContain('refresh-u-1');
  });

  it('si el cliente no se puede crear, la sesión pasa a «fallida» con el motivo', async () => {
    mockGetSupabase.mockImplementation(() => {
      throw new Error('Configuración de entorno no válida: EXPO_PUBLIC_SUPABASE_URL: falta');
    });

    await mountBootstrap();

    expect(useSessionStore.getState()).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('EXPO_PUBLIC_SUPABASE_URL'),
    });
    expect(mockRegisterAutoRefresh).not.toHaveBeenCalled();
    expect(mockRead).not.toHaveBeenCalled();
    expect(fake.subscribers()).toBe(0);
  });

  it('un error que no es un Error también acaba en «fallida»', async () => {
    mockGetSupabase.mockImplementation(() => {
      throw 'texto suelto';
    });

    await mountBootstrap();

    expect(useSessionStore.getState().status).toBe('failed');
  });
});
