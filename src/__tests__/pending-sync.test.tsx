import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';

import '@/core/i18n';
import { setActiveSyncSession, setSyncSessionOpenFailed } from '@/core/offline';
import { startAppSyncSession } from '@/core/offline/runtime';
import { formatLongDate, formatTime } from '@/core/utils/format-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { snapshotMetaKey } from '@/features/sync/hooks/prefetch-snapshot';
import { mealCompletionsRepository } from '@/features/today/data/meal-completions-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { failureOf } from '@/testing/outbox-fixtures';
import { renderApp } from '@/testing/render-app';
import { startTestSyncSession, type TestSyncSession } from '@/testing/test-sync-session';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn(), endLink: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forDate: jest.fn(), markDone: jest.fn(), unmark: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);
const completions = jest.mocked(mealCompletionsRepository);

const start = jest.mocked(startAppSyncSession);

const forbidden = failureOf('forbidden', { code: '42501', status: 403 });
const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const ROW_DAY = 'Día del registro: 9 de diciembre de 2026';

const sessions: TestSyncSession[] = [];

/**
 * Abre la zona del cliente en «Hoy» y, si se pide, empuja otra ruta encima. Una URL de entrada distinta de `/client` pasa antes por
 * el ancla, que la redirige; y la ruta que da `getPathname()` nada más montar puede ser la de la prueba anterior (el router de
 * pruebas la conserva un instante), así que no se fía de ella: se empuja siempre. La sesión de sincronización la abre cada prueba
 * cuando quiere (`startSession`).
 */
async function openClient(path = '/client') {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  const app = await renderApp('/client');
  await waitFor(() => {
    expect(app.getPathname()).toMatch(/^\/client/);
  });
  if (path !== '/client') {
    await testRouter.push(path);
  }
  await waitFor(() => {
    expect(screen).toHavePathname(path);
  });
  return app;
}

async function startSession(): Promise<TestSyncSession> {
  const test = await startTestSyncSession();
  sessions.push(test);
  await act(async () => {
    setActiveSyncSession(test.session);
  });
  return test;
}

/** Responde a la confirmación del `Alert` con el botón que se pida (por su texto). */
function answerAlert(buttonText: string) {
  return jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find((button: AlertButton) => button.text === buttonText)?.onPress?.();
  });
}

beforeEach(() => {
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  completions.forDate.mockReset().mockResolvedValue([]);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(async () => {
  jest.restoreAllMocks();
  setActiveSyncSession(null);
  await Promise.all(sessions.splice(0).map((test) => test.session.stop().catch(() => undefined)));
});

describe('la insignia de sincronización (T6.9)', () => {
  it('no se pinta hasta que la sesión de sincronización está abierta', async () => {
    await openClient();
    await screen.findByText('Todavía no tienes dieta');
    expect(screen.queryByTestId('sync-badge')).toBeNull();
  });

  it('con la cola vacía dice «Sincronizado», con su nombre accesible, en la cabecera de «Hoy»', async () => {
    await openClient();
    await startSession();

    const badge = await screen.findByTestId('sync-badge');
    expect(within(badge).getByText('✓ Sincronizado')).toBeOnTheScreen();
    expect(badge).toHaveAccessibleName('Sincronización: Sincronizado');
    // La cabecera tiene el alto fijo: con la letra grande se acorta en una línea y no se sale (T10.1).
    expect(within(badge).getByText('✓ Sincronizado').props.numberOfLines).toBe(1);
    expect(badge.props.accessibilityHint).toBe(
      'Abre la lista de registros pendientes de sincronizar',
    );
  });

  it('está en la cabecera de todas las pestañas del cliente', async () => {
    await openClient();
    await startSession();
    await screen.findByTestId('sync-badge');

    await testRouter.navigate('/client/progress');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    expect(await screen.findByTestId('sync-badge')).toBeOnTheScreen();

    await testRouter.navigate('/client/settings');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/settings');
    });
    expect(await screen.findByTestId('sync-badge')).toBeOnTheScreen();
  });

  it('sin red cuenta lo que espera y, al volver la red, vuelve a «Sincronizado»', async () => {
    await openClient();
    const test = await startSession();
    test.send.mockRejectedValue(failureOf('network'));

    await act(async () => {
      await test.session.enqueue(test.input('a'));
      await test.session.enqueue(test.input('b'));
    });
    const badge = await screen.findByTestId('sync-badge');
    await waitFor(() => {
      expect(within(screen.getByTestId('sync-badge')).getByText('… 2 en espera')).toBeOnTheScreen();
    });
    expect(badge).toHaveAccessibleName('Sincronización: 2 en espera');

    test.send.mockResolvedValue(undefined);
    await act(async () => {
      test.sources.online(true);
    });
    await waitFor(() => {
      expect(
        within(screen.getByTestId('sync-badge')).getByText('✓ Sincronizado'),
      ).toBeOnTheScreen();
    });
  });

  it('una escritura rechazada la marca «con error»', async () => {
    await openClient();
    const test = await startSession();
    test.send.mockRejectedValue(forbidden);

    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });

    await waitFor(() => {
      expect(within(screen.getByTestId('sync-badge')).getByText('! 1 con error')).toBeOnTheScreen();
    });
  });

  it('con la sesión caducada dice «Sesión caducada»', async () => {
    await openClient();
    const test = await startTestSyncSession({ refresh: () => Promise.resolve('expired') });
    sessions.push(test);
    test.send.mockRejectedValue(failureOf('auth', { status: 401 }));
    await act(async () => {
      setActiveSyncSession(test.session);
      await test.session.enqueue(test.input('a'));
    });

    await waitFor(() => {
      expect(
        within(screen.getByTestId('sync-badge')).getByText('! Sesión caducada'),
      ).toBeOnTheScreen();
    });
  });
});

describe('los registros del dispositivo no se pueden abrir (T10.3)', () => {
  const UNAVAILABLE = 'No se han podido abrir tus registros';

  afterEach(() => {
    // El simulacro de toda la suite (`jest-setup`): una sesión que nunca llega a arrancar.
    start.mockReset().mockImplementation(() => new Promise(() => undefined));
    setSyncSessionOpenFailed(null);
  });

  it('la insignia dice «No disponible» y lleva a la pantalla, que lo explica en vez de cargar para siempre', async () => {
    start.mockRejectedValue(new Error('SQLITE_CANTOPEN'));
    await openClient();

    const badge = await screen.findByTestId('sync-badge');
    expect(within(badge).getByText('! No disponible')).toBeOnTheScreen();
    expect(badge).toHaveAccessibleName('Sincronización: No disponible');
    await fireEvent.press(badge);

    expect(await screen.findByText(UNAVAILABLE)).toBeOnTheScreen();
    expect(screen.queryByText('Cargando tus registros…')).toBeNull();
    expect(screen.queryByTestId('sync-summary')).toBeNull();
  });

  it('«Reintentar» la vuelve a abrir: si se abre, enseña los registros; si no, lo vuelve a decir', async () => {
    start.mockRejectedValue(new Error('SQLITE_CANTOPEN'));
    await openClient('/client/pending-sync');
    await screen.findByText(UNAVAILABLE);
    const before = start.mock.calls.length;

    await fireEvent.press(screen.getByTestId('pending-unavailable-retry'));
    await waitFor(() => {
      expect(start).toHaveBeenCalledTimes(before + 1);
    });
    expect(await screen.findByText(UNAVAILABLE)).toBeOnTheScreen();

    const test = await startTestSyncSession();
    sessions.push(test);
    start.mockResolvedValue(test.session);
    await fireEvent.press(screen.getByTestId('pending-unavailable-retry'));

    expect(await screen.findByText('Todo está sincronizado')).toBeOnTheScreen();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
  });

  it('si se abre pero la cola no se puede leer, también lo dice, y «Reintentar» la vuelve a leer', async () => {
    await openClient('/client/pending-sync');
    const test = await startTestSyncSession();
    sessions.push(test);
    const listed = jest
      .spyOn(test.session.repository, 'list')
      .mockRejectedValue(new Error('SQLITE_IOERR'));
    await act(async () => {
      setActiveSyncSession(test.session);
    });
    expect(await screen.findByText(UNAVAILABLE)).toBeOnTheScreen();

    // Mientras la vuelve a leer, lo dice: pulsar y que no cambie nada parecería que el botón no funciona.
    let fail: (error: Error) => void = () => undefined;
    listed.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    await fireEvent.press(screen.getByTestId('pending-unavailable-retry'));
    expect(screen.getByText('Cargando tus registros…')).toBeOnTheScreen();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
    await act(async () => {
      fail(new Error('SQLITE_IOERR'));
    });
    expect(await screen.findByText(UNAVAILABLE)).toBeOnTheScreen();

    listed.mockRestore();
    await fireEvent.press(screen.getByTestId('pending-unavailable-retry'));

    expect(await screen.findByText('Todo está sincronizado')).toBeOnTheScreen();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
  });
});

describe('una relectura de la cola que falla (T10.3)', () => {
  it('conserva lo que ya se había leído: no dice que no se ha podido abrir', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    await screen.findByText('Todo está sincronizado');
    const listed = jest
      .spyOn(test.session.repository, 'list')
      .mockRejectedValue(new Error('SQLITE_IOERR'));

    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(listed).toHaveBeenCalled();
    });

    expect(screen.getByTestId('sync-summary')).toBeOnTheScreen();
    expect(screen.queryByTestId('pending-unavailable')).toBeNull();
  });
});

describe('«Pendiente de sincronizar» (T6.9)', () => {
  it('mientras la sesión de sincronización no está abierta dice que carga', async () => {
    await openClient('/client/pending-sync');

    expect(await screen.findByText('Cargando tus registros…')).toBeOnTheScreen();
    expect(screen.queryByTestId('sync-summary')).toBeNull();

    await startSession();
    expect(await screen.findByTestId('sync-summary')).toBeOnTheScreen();
    expect(screen.queryByText('Cargando tus registros…')).toBeNull();
  });

  it('al día: lo dice, no hay registros y todavía no hay última sincronización', async () => {
    await openClient('/client/pending-sync');
    await startSession();

    expect(await screen.findByText('Todo está sincronizado')).toBeOnTheScreen();
    expect(screen.getByText('No hay registros pendientes de enviar.')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Todo está sincronizado' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Registros en este dispositivo' })).toBeOnTheScreen();
    expect(screen.getByTestId('pending-empty')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('last-synced')).getByText('Última sincronización'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Todavía no se ha sincronizado')).toBeOnTheScreen();
  });

  it('enseña cuándo se leyó por última vez el servidor, con el día y la hora', async () => {
    const app = await openClient('/client/pending-sync');
    const fetchedAt = new Date(2026, 11, 11, 16, 34);
    app.queryClient.setQueryData(snapshotMetaKey('cli-1'), {
      fetchedAt: fetchedAt.toISOString(),
      from: '2026-12-04',
      to: '2026-12-18',
      plans: { diet: null, routine: null },
    });
    await startSession();

    expect(
      await screen.findByText(`${formatLongDate(fetchedAt)} a las ${formatTime(fetchedAt)}`),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Todavía no se ha sincronizado')).toBeNull();
  });

  it('sin red: cuenta los registros en espera, los enseña por tipo y día, y no deja descartarlos a mano', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockRejectedValue(failureOf('network'));

    await act(async () => {
      await test.session.enqueue(test.input('a'));
      await test.session.enqueue(
        test.input('b', {
          entity: 'meal_completion',
          payload: JSON.stringify({ local_date: '2026-12-09' }),
        }),
      );
    });

    expect(await screen.findByText('2 registros esperando conexión')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Ahora no se puede llegar al servidor. Tus registros están a salvo en este dispositivo y se enviarán solos cuando vuelva la conexión.',
      ),
    ).toBeOnTheScreen();
    const peso = screen.getByTestId('pending-entry-a');
    expect(within(peso).getByText('Peso')).toBeOnTheScreen();
    expect(within(peso).getByText(ROW_DAY)).toBeOnTheScreen();
    expect(within(peso).getByText('Reintentando')).toBeOnTheScreen();
    expect(within(peso).getByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('pending-entry-b')).getByText('Comida marcada'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('pending-retry-a')).toBeNull();
    expect(screen.queryByTestId('pending-discard-a')).toBeNull();
  });

  it('una escritura rechazada va la primera, con el motivo, y se puede reintentar', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockImplementation((entry) =>
      entry.id === 'bad'
        ? Promise.reject(forbidden)
        : Promise.reject(failureOf('server', { status: 500 })),
    );

    await act(async () => {
      await test.session.enqueue(test.input('ok'));
      await test.session.enqueue(test.input('bad'));
    });

    expect(await screen.findByText('1 registro no se ha podido guardar')).toBeOnTheScreen();
    expect(
      screen.getByText('El servidor lo ha rechazado: puedes reintentar o descartarlo.'),
    ).toBeOnTheScreen();
    const rejected = screen.getByTestId('pending-entry-bad');
    expect(within(rejected).getByText('Rechazado')).toBeOnTheScreen();
    expect(within(rejected).getByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    const cards = screen.getAllByTestId(/^pending-entry-/);
    expect(cards.map((card) => card.props.testID)).toEqual([
      'pending-entry-bad',
      'pending-entry-ok',
    ]);

    test.send.mockResolvedValue(undefined);
    await fireEvent.press(screen.getByRole('button', { name: `Reintentar: Peso, ${ROW_DAY}` }));

    await waitFor(() => {
      expect(screen.queryByTestId('pending-entry-bad')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByText('Todo está sincronizado')).toBeOnTheScreen();
    });
  });

  it('descartar pide confirmación; si se cancela no pasa nada y si se confirma la fila desaparece', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockRejectedValue(forbidden);
    await act(async () => {
      await test.session.enqueue(test.input('bad'));
    });
    await screen.findByTestId('pending-entry-bad');
    const discard = screen.getByRole('button', { name: `Descartar: Peso, ${ROW_DAY}` });

    const cancel = answerAlert('Cancelar');
    await fireEvent.press(discard);
    await waitFor(() => {
      expect(cancel).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('pending-entry-bad')).toBeOnTheScreen();

    cancel.mockRestore();
    answerAlert('Descartar');
    await fireEvent.press(discard);
    await waitFor(() => {
      expect(screen.queryByTestId('pending-entry-bad')).toBeNull();
    });
    expect(await screen.findByText('Todo está sincronizado')).toBeOnTheScreen();
  });

  it('«Sincronizar ahora» sin red avisa de que no hay conexión', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockRejectedValue(failureOf('network'));
    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await screen.findByText('1 registro esperando conexión');

    await fireEvent.press(screen.getByTestId('sync-now'));

    // El mismo texto sale en la fila (por qué espera) y en el aviso de «Sincronizar ahora».
    await waitFor(() => {
      expect(screen.getAllByText(NETWORK_TEXT)).toHaveLength(2);
    });
    expect(useToastStore.getState().toast?.messageKey).toBe('errors:network');
  });

  it('«Sincronizar ahora» con red envía lo pendiente', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockRejectedValue(failureOf('server', { status: 500 }));
    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await screen.findByText('1 registro por enviar');

    test.send.mockResolvedValue(undefined);
    await fireEvent.press(screen.getByTestId('sync-now'));

    expect(await screen.findByText('Todo está sincronizado')).toBeOnTheScreen();
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('mientras «Sincronizar ahora» envía, su botón está ocupado y los de las filas no se pueden pulsar', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockRejectedValue(forbidden);
    await act(async () => {
      await test.session.enqueue(test.input('bad'));
    });
    await screen.findByTestId('pending-entry-bad');
    let finish: () => void = () => undefined;
    jest.spyOn(test.session, 'syncNow').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => {
            resolve({ outcome: 'idle', sent: 0, retried: 0, failed: 0 });
          };
        }),
    );

    await fireEvent.press(screen.getByTestId('sync-now'));

    await waitFor(() => {
      expect(screen.getByTestId('sync-now')).toBeBusy();
    });
    expect(screen.getByTestId('pending-retry-bad')).toBeDisabled();
    expect(screen.getByTestId('pending-discard-bad')).toBeDisabled();

    await act(async () => {
      finish();
    });
    await waitFor(() => {
      expect(screen.getByTestId('sync-now')).not.toBeBusy();
    });
    expect(screen.getByTestId('pending-retry-bad')).toBeEnabled();
    expect(screen.getByTestId('pending-discard-bad')).toBeEnabled();
  });

  it('mientras reintenta una fila, su botón está ocupado y los demás no se pueden pulsar', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockRejectedValue(forbidden);
    await act(async () => {
      await test.session.enqueue(test.input('bad'));
    });
    await screen.findByTestId('pending-entry-bad');
    let finish: () => void = () => undefined;
    jest.spyOn(test.session, 'retry').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => {
            resolve({ kind: 'missing' });
          };
        }),
    );

    await fireEvent.press(screen.getByTestId('pending-retry-bad'));

    await waitFor(() => {
      expect(screen.getByTestId('pending-retry-bad')).toBeBusy();
    });
    expect(screen.getByTestId('sync-now')).not.toBeBusy();
    expect(screen.getByTestId('sync-now')).toBeDisabled();
    expect(screen.getByTestId('pending-discard-bad')).toBeDisabled();

    await act(async () => {
      finish();
    });
    await waitFor(() => {
      expect(screen.getByTestId('pending-retry-bad')).not.toBeBusy();
    });
    expect(screen.getByTestId('sync-now')).toBeEnabled();
  });

  it('una fila que se envía o espera su turno no enseña ningún motivo de error', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockImplementation(() => new Promise(() => undefined));
    await act(async () => {
      await test.session.enqueue(test.input('a'));
      await test.session.enqueue(test.input('b', { entityKey: 'key-a' }));
    });

    const sending = await screen.findByTestId('pending-entry-a');
    await waitFor(() => {
      expect(within(sending).getByText('Enviándose')).toBeOnTheScreen();
    });
    const queued = screen.getByTestId('pending-entry-b');
    expect(within(queued).getByText('En cola')).toBeOnTheScreen();
    expect(screen.queryByText(/Algo ha salido mal/)).toBeNull();
    expect(screen.queryByTestId('pending-retry-a')).toBeNull();
    expect(screen.queryByTestId('pending-retry-b')).toBeNull();
  });

  it('con la sesión caducada lo dice y explica que no se pierde nada', async () => {
    await openClient('/client/pending-sync');
    const test = await startTestSyncSession({ refresh: () => Promise.resolve('expired') });
    sessions.push(test);
    test.send.mockRejectedValue(failureOf('auth', { status: 401 }));
    await act(async () => {
      setActiveSyncSession(test.session);
      await test.session.enqueue(test.input('a'));
    });

    expect(await screen.findByText('Tu sesión ha caducado')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Tus registros siguen guardados en este dispositivo. Inicia sesión de nuevo para enviarlos.',
      ),
    ).toBeOnTheScreen();
  });

  it('una fila de una versión que la app no conoce se enseña como «Registro» y no lanza', async () => {
    await openClient('/client/pending-sync');
    const test = await startSession();
    test.send.mockRejectedValue(forbidden);
    await act(async () => {
      await test.session.enqueue(test.input('x', { entity: 'photo', payload: 'no es json' }));
    });

    const row = await screen.findByTestId('pending-entry-x');
    expect(within(row).getByText('Registro')).toBeOnTheScreen();
    expect(within(row).getByText(/^Guardado el /)).toBeOnTheScreen();
  });
});

// Esta prueba va la ÚLTIMA: pulsar la insignia navega con el `router` real y el router de pruebas conserva esa ruta para la prueba
// siguiente del fichero, que dejaría de ver su pantalla.
describe('abrir «Pendiente de sincronizar» desde la insignia (T6.9)', () => {
  it('al pulsarla abre la pantalla de pendientes', async () => {
    await openClient();
    await startSession();

    await fireEvent.press(await screen.findByTestId('sync-badge'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/pending-sync');
    });
    expect(await screen.findByText('Todo está sincronizado')).toBeOnTheScreen();
  });

  it('un segundo toque no apila otra copia de la pantalla', async () => {
    await openClient();
    await startSession();

    const badge = await screen.findByTestId('sync-badge');
    await fireEvent.press(badge);
    await fireEvent.press(badge);
    await waitFor(() => {
      expect(screen).toHavePathname('/client/pending-sync');
    });

    // Con UNA sola copia abierta, un paso atrás devuelve a «Hoy».
    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
  });
});
