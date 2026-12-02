import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { renderThemed } from '@/ui/test-utils';

import { LOADING_SESSION } from '../../domain/session-state';
import { useRecoveryStore } from '../../hooks/recovery-store';
import { useSessionStore } from '../../hooks/session-store';
import { fakeAuthSession } from '../../testing/fake-auth-client';
import { AuthGate, RESET_PASSWORD_PATH } from '../AuthGate';

const mockRedirect = jest.fn();
let mockPathname = '/login';

jest.mock('expo-router', () => ({
  usePathname: () => mockPathname,
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));

const renderGate = () =>
  renderThemed(
    <AuthGate>
      <Text>pantalla de acceso</Text>
    </AuthGate>,
  );

beforeEach(() => {
  mockRedirect.mockReset();
  mockPathname = '/login';
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
});

describe('AuthGate', () => {
  it('sin sesión deja ver las pantallas de acceso', async () => {
    useSessionStore.getState().applySession(null);

    await renderGate();

    expect(screen.getByText('pantalla de acceso')).toBeTruthy();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it('con sesión manda a la pantalla de inicio', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));

    await renderGate();

    expect(mockRedirect).toHaveBeenCalledWith('/');
    expect(screen.queryByText('pantalla de acceso')).toBeNull();
  });

  it('con sesión de recuperación deja ver la pantalla de la contraseña nueva', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    useRecoveryStore.getState().begin();
    mockPathname = RESET_PASSWORD_PATH;

    await renderGate();

    expect(screen.getByText('pantalla de acceso')).toBeTruthy();
  });

  it('esa excepción es solo para esa pantalla: en otra ruta manda a inicio', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    useRecoveryStore.getState().begin();
    mockPathname = '/login';

    await renderGate();

    expect(mockRedirect).toHaveBeenCalledWith('/');
  });

  it('y solo mientras dura la recuperación: ya terminada, también manda a inicio', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    mockPathname = RESET_PASSWORD_PATH;

    await renderGate();

    expect(mockRedirect).toHaveBeenCalledWith('/');
  });
});
