import { render, screen } from '@testing-library/react-native';
import type * as ExpoRouter from 'expo-router';

import Index from '@/app/index';
import '@/core/i18n';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { ThemeProvider } from '@/ui/theme';

const mockRedirect = jest.fn();

jest.mock('expo-router', () => ({
  ...jest.requireActual<typeof ExpoRouter>('expo-router'),
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));

const renderIndex = () =>
  render(
    <ThemeProvider>
      <Index />
    </ThemeProvider>,
  );

beforeEach(() => {
  mockRedirect.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('smoke', () => {
  it('resuelve el alias @/ y renderiza la pantalla provisional con sesión', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));

    await renderIndex();

    expect(screen.getByText('evocoach')).toBeTruthy();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it('sin sesión manda a la pantalla de acceso', async () => {
    useSessionStore.getState().applySession(null);

    await renderIndex();

    expect(mockRedirect).toHaveBeenCalledWith('/login');
    expect(screen.queryByText('evocoach')).toBeNull();
  });
});
