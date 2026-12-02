import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { AppError } from '@/core/errors';
import '@/core/i18n';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { TOAST_DURATION_MS } from '../../domain/toast';
import { useToastStore } from '../../hooks/toast-store';
import { ToastHost } from '../ToastHost';

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';

beforeEach(() => {
  mockNativeSettings();
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function show(error: unknown, onRetry?: () => void) {
  await act(async () => {
    useToastStore.getState().show(error, onRetry === undefined ? undefined : { onRetry });
  });
}

describe('ToastHost', () => {
  it('sin avisos no pinta nada, pero la región viva ya está montada', async () => {
    const { toJSON } = await renderThemed(<ToastHost />);

    expect(screen.queryByTestId('toast')).toBeNull();
    expect(JSON.stringify(toJSON())).toContain('"accessibilityLiveRegion":"polite"');
  });

  it('enseña el texto del código del error y el botón de cerrar', async () => {
    await renderThemed(<ToastHost />);

    await show(new AppError('network'));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cerrar aviso' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('nunca enseña el mensaje del servidor', async () => {
    await renderThemed(<ToastHost />);

    await show({ code: 'PGRST003', message: 'Timed out acquiring connection for Marta Pérez' });

    expect(await screen.findByText(/problema en el servidor/)).toBeOnTheScreen();
    expect(screen.queryByText(/Marta/)).toBeNull();
  });

  it('cerrarlo lo quita', async () => {
    await renderThemed(<ToastHost />);
    await show(new AppError('network'));

    await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar aviso' }));

    expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('un aviso sin acción desaparece solo a los 8 s', async () => {
    jest.useFakeTimers();
    await renderThemed(<ToastHost />);
    await show(new AppError('network'));
    expect(screen.getByText(NETWORK_TEXT)).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(TOAST_DURATION_MS - 1);
    });
    expect(screen.getByText(NETWORK_TEXT)).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
  });

  it('con un lector de pantalla activo no se cierra solo', async () => {
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    await renderThemed(<ToastHost />);
    await act(async () => undefined);
    await show(new AppError('network'));

    await act(async () => {
      jest.advanceTimersByTime(TOAST_DURATION_MS * 3);
    });

    expect(screen.getByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar aviso' }));
    expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
  });

  it('un aviso nuevo reinicia el temporizador', async () => {
    jest.useFakeTimers();
    await renderThemed(<ToastHost />);
    await show(new AppError('network'));
    await act(async () => {
      jest.advanceTimersByTime(TOAST_DURATION_MS - 1000);
    });

    await show(new AppError('network'));
    await act(async () => {
      jest.advanceTimersByTime(TOAST_DURATION_MS - 1000);
    });

    expect(screen.getByText(NETWORK_TEXT)).toBeOnTheScreen();
  });

  it('con «Reintentar» se queda hasta que se cierra, y reintentar repite y lo quita', async () => {
    jest.useFakeTimers();
    const onRetry = jest.fn();
    await renderThemed(<ToastHost />);
    await show(new AppError('network'), onRetry);

    await act(async () => {
      jest.advanceTimersByTime(TOAST_DURATION_MS * 3);
    });
    expect(screen.getByText(NETWORK_TEXT)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
  });

  it('un error que no se arregla repitiendo no ofrece «Reintentar»', async () => {
    await renderThemed(<ToastHost />);

    await show(new AppError('forbidden'), jest.fn());

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});
