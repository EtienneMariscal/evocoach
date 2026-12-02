import { fireEvent, screen } from '@testing-library/react-native';
import { Slot } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import * as authLayout from '@/app/(auth)/_layout';
import * as onboardingLayout from '@/app/(onboarding)/_layout';
import * as clientLayout from '@/app/client/_layout';
import * as professionalLayout from '@/app/professional/_layout';
import { AppError } from '@/core/errors';
import '@/core/i18n';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { ErrorBoundary, RootErrorBoundary } from '@/features/feedback';
import { mockNativeSettings } from '@/ui/test-utils';
import { ThemeProvider } from '@/ui/theme';

let broken = true;

function BrokenScreen() {
  if (broken) {
    throw new AppError('server');
  }
  return <Text>La pantalla ya funciona</Text>;
}

function ThemedSlot() {
  return (
    <ThemeProvider>
      <Slot />
    </ThemeProvider>
  );
}

beforeEach(() => {
  mockNativeSettings();
  broken = true;
  // React cuenta el fallo capturado por un límite de errores con `console.error`: aquí es lo esperado.
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  resetLogSinks();
  jest.restoreAllMocks();
});

describe('ErrorBoundary de una zona', () => {
  it('registra el fallo una sola vez, con el código del AppError y sin su mensaje (T2.10)', async () => {
    const records: LogRecord[] = [];
    addLogSink((record) => {
      records.push(record);
    });

    await renderRouter({
      _layout: ThemedSlot,
      index: { default: BrokenScreen, ErrorBoundary },
    });
    await screen.findByRole('button', { name: 'Reintentar' });

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: 'error',
      event: 'ui.error_boundary',
      fields: { code: 'server', kind: 'server', retryable: true },
    });
    expect(records[0]?.error).toBeInstanceOf(AppError);
  });

  it('si una pantalla falla al pintarse enseña el error con «Reintentar», en vez de dejar la app en blanco', async () => {
    await renderRouter({
      _layout: ThemedSlot,
      index: { default: BrokenScreen, ErrorBoundary },
    });

    expect(
      await screen.findByRole('header', { name: 'No se ha podido mostrar esta pantalla' }),
    ).toBeOnTheScreen();
    expect(screen.getByText(/problema en el servidor/)).toBeOnTheScreen();
    expect(screen.queryByText('La pantalla ya funciona')).toBeNull();
  });

  it('«Reintentar» vuelve a pintar la pantalla', async () => {
    await renderRouter({
      _layout: ThemedSlot,
      index: { default: BrokenScreen, ErrorBoundary },
    });
    await screen.findByRole('button', { name: 'Reintentar' });

    broken = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('La pantalla ya funciona')).toBeOnTheScreen();
  });
});

describe('RootErrorBoundary', () => {
  it('funciona sin ningún proveedor encima: pone su propio tema', async () => {
    await renderRouter({ index: { default: BrokenScreen, ErrorBoundary: RootErrorBoundary } });

    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeOnTheScreen();
    expect(screen.getByText(/problema en el servidor/)).toBeOnTheScreen();
  });
});

describe('las zonas de la app', () => {
  it.each([
    ['(auth)', authLayout],
    ['(onboarding)', onboardingLayout],
    ['professional', professionalLayout],
    ['client', clientLayout],
  ])('el layout de «%s» exporta el ErrorBoundary de feedback', (_zone, layout) => {
    expect(layout.ErrorBoundary).toBe(ErrorBoundary);
  });
});
