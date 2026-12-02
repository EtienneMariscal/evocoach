import { screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { hideAsync } from 'expo-splash-screen';
import { Text } from 'react-native';

import {
  AUTH_STORAGE_KEY,
  createSupabaseClient,
  getSupabase,
  secureSessionStorage,
} from '@/core/supabase';
import type * as SupabaseModule from '@/core/supabase';
import type { FakeSecureStore } from '@/core/supabase/testing/fake-secure-store';
import '@/core/i18n';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { LOADING_SESSION } from '../domain/session-state';
import { useSessionStore } from '../hooks/session-store';
import { SessionGate } from '../ui/SessionGate';

/**
 * Criterio de aceptación de T2.5: «el arranque en frío restaura la sesión sin parpadeo». Se usa un cliente REAL de supabase-js
 * con su almacenamiento cifrado (SecureStore simulado) y sin red, como al abrir la app de nuevo tras cerrarla.
 */
jest.mock('expo-secure-store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock se eleva sobre los import
  const { createFakeSecureStore } = require('@/core/supabase/testing/fake-secure-store');
  return createFakeSecureStore();
});
jest.mock('expo-splash-screen', () => ({
  hideAsync: jest.fn(() => Promise.resolve(true)),
  preventAutoHideAsync: jest.fn(() => Promise.resolve(true)),
}));
jest.mock('@/core/supabase', () => ({
  ...jest.requireActual<typeof SupabaseModule>('@/core/supabase'),
  getSupabase: jest.fn(),
}));

const fake = SecureStore as unknown as FakeSecureStore;
const mockGetSupabase = jest.mocked(getSupabase);
const mockHide = jest.mocked(hideAsync);

const ENV = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_AbCdEfGhIjKlMnOpQrStUv',
};
const STORAGE_KEY = AUTH_STORAGE_KEY;
const USER_ID = '2f0c1a64-0000-4000-8000-000000000001';

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const nowSeconds = () => Math.floor(Date.now() / 1000);

function storedSession(expiresAt: number) {
  return JSON.stringify({
    access_token: `${encode({ alg: 'HS256' })}.${encode({ sub: USER_ID, role: 'authenticated', exp: expiresAt })}.firma`,
    token_type: 'bearer',
    expires_in: expiresAt - nowSeconds(),
    expires_at: expiresAt,
    refresh_token: 'refresh-guardado',
    user: {
      id: USER_ID,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'ana@example.com',
      app_metadata: {},
      user_metadata: { relleno: 'x'.repeat(2500) },
      created_at: '2026-12-01T10:00:00.000Z',
    },
  });
}

let client: SupabaseModule.AppSupabaseClient;
let fetchImpl: jest.Mock;
let statuses: string[];
let stopWatching: () => void;

beforeEach(() => {
  mockNativeSettings();
  fake.reset();
  useSessionStore.setState(LOADING_SESSION);
  mockHide.mockClear();

  fetchImpl = jest.fn(() => Promise.reject(new TypeError('Network request failed')));
  client = createSupabaseClient(ENV, {
    fetch: fetchImpl as unknown as typeof fetch,
    autoRefreshToken: false,
  });
  mockGetSupabase.mockReset().mockReturnValue(client);

  // Cada estado que ve la app, en orden: lo que se pintaría. Empieza en «cargando» (el estado inicial).
  statuses = [useSessionStore.getState().status];
  stopWatching = useSessionStore.subscribe((state) => {
    statuses.push(state.status);
  });
});

afterEach(async () => {
  stopWatching();
  await client.auth.stopAutoRefresh();
  jest.restoreAllMocks();
});

const renderApp = () =>
  renderThemed(
    <SessionGate>
      <Text>contenido de la app</Text>
    </SessionGate>,
  );

describe('arranque en frío', () => {
  it('con una sesión guardada la restaura, sin red y sin pasar por «sin sesión»', async () => {
    await secureSessionStorage.setItem(STORAGE_KEY, storedSession(nowSeconds() + 3600));

    await renderApp();

    await waitFor(() => {
      expect(screen.getByText('contenido de la app')).toBeTruthy();
    });

    expect(useSessionStore.getState()).toMatchObject({
      status: 'signed-in',
      user: { id: USER_ID, email: 'ana@example.com' },
    });
    // «cargando» → «con sesión»: nunca un «sin sesión» intermedio (eso sería el parpadeo del login).
    expect(statuses).toEqual(['loading', 'signed-in']);
    expect(mockHide).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('con la sesión caducada y la red colgada abre al instante: no espera a la renovación', async () => {
    // La renovación del token nunca termina (sin red o con red muy mala): antes de este diseño, el arranque esperaba hasta ~30 s.
    fetchImpl.mockImplementation(() => new Promise(() => undefined));
    await secureSessionStorage.setItem(STORAGE_KEY, storedSession(nowSeconds() - 3600));

    await renderApp();

    await waitFor(() => {
      expect(screen.getByText('contenido de la app')).toBeTruthy();
    });
    expect(statuses).toEqual(['loading', 'signed-in']);
    expect(mockHide).toHaveBeenCalledTimes(1);
    // Lo guardado se conserva para renovarlo cuando haya red.
    await expect(secureSessionStorage.getItem(STORAGE_KEY)).resolves.toContain('refresh-guardado');
  });

  it('si la renovación se rechaza (token revocado), la app abre y luego pasa a «sin sesión»', async () => {
    fetchImpl.mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            code: 400,
            error_code: 'refresh_token_not_found',
            msg: 'Invalid Refresh Token',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await secureSessionStorage.setItem(STORAGE_KEY, storedSession(nowSeconds() - 3600));

    await renderApp();

    await waitFor(() => {
      expect(useSessionStore.getState().status).toBe('signed-out');
    });
    expect(statuses).toEqual(['loading', 'signed-in', 'signed-out']);
    await expect(secureSessionStorage.getItem(STORAGE_KEY)).resolves.toBeNull();
  });

  it('sin sesión guardada pasa directamente a «sin sesión»', async () => {
    await renderApp();

    await waitFor(() => {
      expect(screen.getByText('contenido de la app')).toBeTruthy();
    });

    expect(statuses).toEqual(['loading', 'signed-out']);
    expect(mockHide).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('una sesión corrupta en el almacenamiento se trata como «sin sesión», no rompe el arranque', async () => {
    await secureSessionStorage.setItem(STORAGE_KEY, '{esto no es json');

    await renderApp();

    await waitFor(() => {
      expect(screen.getByText('contenido de la app')).toBeTruthy();
    });
    expect(statuses).toEqual(['loading', 'signed-out']);
  });

  it('el almacenamiento seguro estropeado (Keystore) acaba en «sin sesión», no en una app colgada', async () => {
    await secureSessionStorage.setItem(STORAGE_KEY, storedSession(nowSeconds() + 3600));
    fake.getItemAsync.mockRejectedValueOnce(new Error('Could not decrypt'));

    await renderApp();

    await waitFor(() => {
      expect(screen.getByText('contenido de la app')).toBeTruthy();
    });
    expect(statuses).toEqual(['loading', 'signed-out']);
    expect(mockHide).toHaveBeenCalledTimes(1);
  });
});
