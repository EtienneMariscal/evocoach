import { fireEvent, screen } from '@testing-library/react-native';

import '@/core/i18n';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { MonitoringCheck } from '../MonitoringCheck';

let records: LogRecord[];
const original = process.env.EXPO_PUBLIC_SENTRY_DSN;

beforeEach(() => {
  mockNativeSettings();
  records = [];
  addLogSink((record) => {
    records.push(record);
  });
  delete process.env.EXPO_PUBLIC_SENTRY_DSN;
});

afterEach(() => {
  resetLogSinks();
  jest.restoreAllMocks();
  if (original === undefined) {
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
  } else {
    process.env.EXPO_PUBLIC_SENTRY_DSN = original;
  }
});

describe('MonitoringCheck', () => {
  it('avisa de que Sentry está apagado cuando no hay DSN', async () => {
    await renderThemed(<MonitoringCheck />);

    expect(screen.getByText(/Sentry apagado/)).toBeOnTheScreen();
  });

  it('avisa de que Sentry está activo cuando hay un DSN de la UE', async () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://clave@o1.ingest.de.sentry.io/2';
    await renderThemed(<MonitoringCheck />);

    expect(screen.getByText(/Sentry activo/)).toBeOnTheScreen();
  });

  it('«Enviar un AppError de prueba» registra un error con su código', async () => {
    await renderThemed(<MonitoringCheck />);

    await fireEvent.press(screen.getByRole('button', { name: 'Enviar un AppError de prueba' }));

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: 'error',
      event: 'dev.monitoring_check',
      fields: { code: 'unknown', kind: 'unknown', name: 'DevCheck' },
    });
  });

  it('«Enviar un error con texto personal» lleva el texto en el error, pero nunca en los campos', async () => {
    await renderThemed(<MonitoringCheck />);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Enviar un error con texto personal' }),
    );

    expect(records).toHaveLength(1);
    expect((records[0]?.error as Error).message).toMatch(/72,5 kg/u);
    expect(records[0]?.fields).toEqual({ name: 'Error' });
    expect(JSON.stringify(records[0]?.fields)).not.toMatch(/Nombre|ejemplo|72/u);
  });

  it('«Provocar un fallo de pantalla» hace fallar el pintado con el texto personal', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await renderThemed(<MonitoringCheck />);

    await expect(
      fireEvent.press(screen.getByRole('button', { name: 'Provocar un fallo de pantalla' })),
    ).rejects.toThrow(/72,5 kg/u);
  });
});
