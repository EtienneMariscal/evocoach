import { act, screen } from '@testing-library/react-native';
import { hideAsync, preventAutoHideAsync } from 'expo-splash-screen';
import { Text } from 'react-native';

import { getSupabase, registerAuthAutoRefresh } from '@/core/supabase';
import '@/core/i18n';
import { ThemeProvider } from '@/ui/theme';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { readPersistedSession } from '../../data/persisted-session';
import { LOADING_SESSION } from '../../domain/session-state';
import { useSessionStore } from '../../hooks/session-store';
import {
  createFakeAuthClient,
  fakeAuthSession,
  type FakeAuthClient,
} from '../../testing/fake-auth-client';
import { SessionGate } from '../SessionGate';
import { holdSplash, releaseSplash } from '../splash';

jest.mock('@/core/supabase', () => ({
  getSupabase: jest.fn(),
  registerAuthAutoRefresh: jest.fn(() => jest.fn()),
}));
jest.mock('../../data/persisted-session', () => ({ readPersistedSession: jest.fn() }));
jest.mock('expo-splash-screen', () => ({
  hideAsync: jest.fn(() => Promise.resolve(true)),
  preventAutoHideAsync: jest.fn(() => Promise.resolve(true)),
}));

const mockGetSupabase = jest.mocked(getSupabase);
const mockRead = jest.mocked(readPersistedSession);
const mockHide = jest.mocked(hideAsync);
const mockPrevent = jest.mocked(preventAutoHideAsync);

let fake: FakeAuthClient;

beforeEach(() => {
  mockNativeSettings();
  useSessionStore.setState(LOADING_SESSION);
  fake = createFakeAuthClient();
  mockGetSupabase.mockReset().mockReturnValue(fake.client);
  mockRead.mockReset().mockResolvedValue(null);
  jest.mocked(registerAuthAutoRefresh).mockClear();
  mockHide.mockClear();
  mockPrevent.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
});

const renderGate = () =>
  renderThemed(
    <SessionGate>
      <Text>contenido de la app</Text>
    </SessionGate>,
  );

describe('SessionGate', () => {
  it('mientras no sabe si hay sesión no pinta nada y no quita la pantalla de carga', async () => {
    mockRead.mockReturnValue(new Promise(() => undefined));

    await renderGate();

    expect(screen.queryByText('contenido de la app')).toBeNull();
    expect(mockHide).not.toHaveBeenCalled();
  });

  it('con sesión guardada pinta la app y quita la pantalla de carga', async () => {
    mockRead.mockResolvedValue(fakeAuthSession('u-1'));

    await renderGate();

    expect(screen.getByText('contenido de la app')).toBeTruthy();
    expect(mockHide).toHaveBeenCalledTimes(1);
  });

  it('sin sesión también pinta la app (el login lo decide la navegación) y quita la pantalla de carga', async () => {
    await renderGate();

    expect(screen.getByText('contenido de la app')).toBeTruthy();
    expect(mockHide).toHaveBeenCalledTimes(1);
  });

  it('una renovación del token no repinta ni vuelve a tocar la pantalla de carga', async () => {
    mockRead.mockResolvedValue(fakeAuthSession('u-1'));
    await renderGate();

    await act(async () => {
      fake.emit('TOKEN_REFRESHED', fakeAuthSession('u-1'));
    });

    expect(mockHide).toHaveBeenCalledTimes(1);
    expect(screen.getByText('contenido de la app')).toBeTruthy();
  });

  it('si la app no puede arrancar enseña el aviso en vez de la app y quita la pantalla de carga', async () => {
    mockGetSupabase.mockImplementation(() => {
      throw new Error('Configuración de entorno no válida: EXPO_PUBLIC_SUPABASE_URL: falta');
    });

    await renderGate();

    expect(screen.queryByText('contenido de la app')).toBeNull();
    expect(screen.getByRole('header', { name: 'No se pudo iniciar la app' })).toBeTruthy();
    expect(screen.getByText(/Cierra la app y vuelve a abrirla/u)).toBeTruthy();
    expect(mockHide).toHaveBeenCalledTimes(1);
  });

  it('en desarrollo el aviso incluye el motivo', async () => {
    mockGetSupabase.mockImplementation(() => {
      throw new Error('Configuración de entorno no válida: EXPO_PUBLIC_SUPABASE_URL: falta');
    });

    await renderGate();

    expect(screen.getByText(/EXPO_PUBLIC_SUPABASE_URL: falta/u)).toBeTruthy();
  });

  it('con las fuentes sin cargar no pinta la app ni quita la pantalla de carga, aunque ya se sepa la sesión', async () => {
    const view = await renderThemed(
      <SessionGate assetsReady={false}>
        <Text>contenido de la app</Text>
      </SessionGate>,
    );

    expect(screen.queryByText('contenido de la app')).toBeNull();
    expect(mockHide).not.toHaveBeenCalled();
    // La sesión se lee igualmente, en paralelo a las fuentes.
    expect(mockRead).toHaveBeenCalledTimes(1);

    await view.rerender(
      <ThemeProvider initialPreference="light">
        <SessionGate assetsReady>
          <Text>contenido de la app</Text>
        </SessionGate>
      </ThemeProvider>,
    );

    expect(screen.getByText('contenido de la app')).toBeTruthy();
    expect(mockHide).toHaveBeenCalledTimes(1);
    expect(mockRead).toHaveBeenCalledTimes(1);
  });

  it('inicia la sesión una sola vez', async () => {
    await renderGate();

    expect(mockGetSupabase).toHaveBeenCalledTimes(1);
    expect(registerAuthAutoRefresh).toHaveBeenCalledTimes(1);
    expect(mockRead).toHaveBeenCalledTimes(1);
  });
});

describe('splash', () => {
  it('holdSplash mantiene la pantalla de carga nativa', () => {
    holdSplash();
    expect(mockPrevent).toHaveBeenCalledTimes(1);
  });

  it('releaseSplash la quita', () => {
    releaseSplash();
    expect(mockHide).toHaveBeenCalledTimes(1);
  });

  it('si el módulo nativo falla (p. ej. no hay pantalla de carga) no rompe', async () => {
    mockPrevent.mockRejectedValueOnce(new Error('sin splash'));
    mockHide.mockRejectedValueOnce(new Error('sin splash'));

    expect(() => {
      holdSplash();
      releaseSplash();
    }).not.toThrow();
    await Promise.resolve();
  });
});
