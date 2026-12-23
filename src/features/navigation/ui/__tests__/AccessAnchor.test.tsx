import { screen } from '@testing-library/react-native';
import { useRouter } from 'expo-router';

import '@/core/i18n';
import type { AppAccess } from '@/features/navigation/domain/access';
import { ThemeProvider } from '@/ui/theme';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { useAppAccess } from '../../hooks/use-app-access';
import { AccessAnchor } from '../AccessAnchor';

jest.mock('expo-router', () => ({ useRouter: jest.fn() }));
jest.mock('../../hooks/use-app-access', () => ({ useAppAccess: jest.fn() }));

const replace = jest.fn();
const retry = jest.fn();
const anchor = (
  <ThemeProvider initialPreference="light">
    <AccessAnchor />
  </ThemeProvider>
);
const useAccess = jest.mocked(useAppAccess);

function setAccess(access: AppAccess, errorCode: 'network' | null = null) {
  useAccess.mockReturnValue({ access, errorCode, retry });
}

beforeEach(() => {
  mockNativeSettings();
  replace.mockReset();
  retry.mockReset();
  // El mismo objeto en cada llamada, como el `useRouter()` real (está memorizado): si cambiara, el efecto se repetiría.
  const router = { replace };
  jest.mocked(useRouter).mockReturnValue(router as unknown as ReturnType<typeof useRouter>);
});

describe('AccessAnchor', () => {
  it.each([
    ['auth', '/login'],
    ['onboarding', '/role'],
    ['professional', '/professional'],
    ['client', '/client'],
    ['leaving', '/account-deletion'],
  ] as const)('con acceso «%s» lleva a %s UNA sola vez', async (access, href) => {
    setAccess(access);

    const { rerender } = await renderThemed(<AccessAnchor />);
    // Volver a pintar con lo mismo no navega otra vez (el ancla puede repintarse muchas veces por la sesión y el perfil).
    await rerender(anchor);

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(href);
  });

  it('si cambia la zona (cerrar sesión, completar el alta…) navega al nuevo destino', async () => {
    setAccess('client');
    const { rerender } = await renderThemed(<AccessAnchor />);
    expect(replace).toHaveBeenLastCalledWith('/client');

    setAccess('auth');
    await rerender(anchor);

    expect(replace).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenLastCalledWith('/login');
  });

  it('mientras se lee el perfil enseña la carga y no navega a ninguna parte', async () => {
    setAccess('loading');

    await renderThemed(<AccessAnchor />);

    expect(screen.getByText('Cargando tu cuenta…')).toBeOnTheScreen();
    expect(replace).not.toHaveBeenCalled();
  });

  it('si el perfil no se pudo leer enseña el fallo con «Reintentar» y no navega', async () => {
    setAccess('error', 'network');

    await renderThemed(<AccessAnchor />);

    expect(
      screen.getByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeOnTheScreen();
    expect(replace).not.toHaveBeenCalled();
  });
});
