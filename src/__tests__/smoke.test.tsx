import { screen } from '@testing-library/react-native';

import '@/core/i18n';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

beforeEach(() => {
  mockNativeSettings();
  useSessionStore.setState(LOADING_SESSION);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('smoke', () => {
  it('resuelve el alias @/, carga las rutas reales y arranca en el acceso sin sesión', async () => {
    useSessionStore.getState().applySession(null);

    await renderApp('/');

    expect(await screen.findByText('Inicia sesión')).toBeTruthy();
    expect(screen).toHavePathname('/login');
  });
});
