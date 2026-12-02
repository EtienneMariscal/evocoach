import { fireEvent, screen } from '@testing-library/react-native';

import { AppError } from '@/core/errors';
import '@/core/i18n';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { ErrorScreen } from '../ErrorScreen';

beforeEach(() => {
  mockNativeSettings();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ErrorScreen', () => {
  it('explica qué pasó con el texto del código y ofrece reintentar', async () => {
    const onRetry = jest.fn();
    await renderThemed(<ErrorScreen error={new AppError('network')} onRetry={onRetry} />);

    expect(
      screen.getByRole('header', { name: 'No se ha podido mostrar esta pantalla' }),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('el fallo se anuncia al aparecer', async () => {
    await renderThemed(<ErrorScreen error={new AppError('server')} onRetry={jest.fn()} />);

    const message = screen.getByRole('alert');
    expect(message.props.accessibilityLiveRegion).toBe('polite');
  });

  it('un error cualquiera (un fallo de pintado) es el texto genérico y nunca su mensaje', async () => {
    await renderThemed(
      <ErrorScreen
        error={new Error('Cannot read properties of undefined (Marta Pérez)')}
        onRetry={jest.fn()}
      />,
    );

    expect(screen.getByText('Algo ha salido mal. Inténtalo de nuevo.')).toBeOnTheScreen();
    expect(screen.queryByText(/Marta/)).toBeNull();
  });

  it('lo que lanza Supabase se traduce a su texto', async () => {
    await renderThemed(
      <ErrorScreen
        error={{ code: '42501', message: 'new row violates row-level security' }}
        onRetry={jest.fn()}
      />,
    );

    expect(screen.getByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
  });
});
