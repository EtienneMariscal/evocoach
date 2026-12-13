import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';

import '@/core/i18n';
import { setActiveSyncSession } from '@/core/offline';
import { discardLocalQueue } from '@/core/offline/runtime';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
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
jest.mock('@/features/auth/data/auth-repository', () => ({
  authRepository: { signOut: jest.fn() },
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
const auth = jest.mocked(authRepository);
const discard = jest.mocked(discardLocalQueue);

const sessions: TestSyncSession[] = [];

/** Abre los ajustes de la zona del cliente y, con ellos, una sesión de sincronización de verdad (cola SQL en memoria). */
async function openClientSettings(
  options: Parameters<typeof startTestSyncSession>[0] = {},
): Promise<TestSyncSession> {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  const app = await renderApp('/client');
  await waitFor(() => {
    expect(app.getPathname()).toMatch(/^\/client/);
  });
  const test = await startTestSyncSession(options);
  sessions.push(test);
  await act(async () => {
    setActiveSyncSession(test.session);
  });
  await testRouter.navigate('/client/settings');
  await screen.findByRole('header', { name: 'Cuenta' });
  return test;
}

/** Responde al aviso con el botón que se pida (por su texto); devuelve los textos de los botones que se ofrecieron. */
function answerAlert(buttonText: string) {
  const offered: string[][] = [];
  const spy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    offered.push((buttons ?? []).map((button: AlertButton) => button.text ?? ''));
    buttons?.find((button: AlertButton) => button.text === buttonText)?.onPress?.();
  });
  return { spy, offered };
}

beforeEach(() => {
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  completions.forDate.mockReset().mockResolvedValue([]);
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
  discard.mockClear();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(async () => {
  jest.restoreAllMocks();
  setActiveSyncSession(null);
  await Promise.all(sessions.splice(0).map((test) => test.session.stop().catch(() => undefined)));
});

describe('cerrar sesión con registros sin enviar (T6.10)', () => {
  it('con la cola vacía cierra la sesión sin preguntar y borra del dispositivo la cola de la cuenta', async () => {
    await openClientSettings();
    const { spy } = answerAlert('Cancelar');

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

    await waitFor(() => {
      expect(discard).toHaveBeenCalledWith('cli-1');
    });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
  });

  it('con registros sin enviar avisa, y cancelar deja la sesión abierta y la cola intacta', async () => {
    const test = await openClientSettings();
    test.send.mockRejectedValue(failureOf('network'));
    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(test.session.engine.getState().phase).toBe('held');
    });
    const { offered } = answerAlert('Cancelar');

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

    await waitFor(() => {
      expect(offered).toHaveLength(1);
    });
    expect(offered[0]).toEqual(['Cancelar', 'Enviar y cerrar sesión', 'Descartar y cerrar sesión']);
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
    expect(screen).toHavePathname('/client/settings');
    expect((await test.session.repository.list()).map((row) => row.id)).toEqual(['a']);
  });

  it('descartar y cerrar sesión cierra la sesión y borra la cola de la cuenta', async () => {
    const test = await openClientSettings();
    test.send.mockRejectedValue(failureOf('network'));
    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(test.session.engine.getState().phase).toBe('held');
    });
    answerAlert('Descartar y cerrar sesión');

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

    await waitFor(() => {
      expect(discard).toHaveBeenCalledWith('cli-1');
    });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('con la sesión caducada se puede cerrar y CONSERVAR los registros para cuando vuelva a entrar', async () => {
    // Un 401 que no se puede renovar: la cola se pausa por sesión caducada.
    const test = await openClientSettings({ refresh: () => Promise.resolve('expired') });
    test.send.mockRejectedValue(failureOf('auth', { status: 401 }));
    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(test.session.engine.getState().phase).toBe('paused');
    });
    const { offered } = answerAlert('Cerrar sesión y conservar');

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

    await waitFor(() => {
      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });
    expect(offered[0]).toEqual([
      'Cancelar',
      'Cerrar sesión y conservar',
      'Descartar y cerrar sesión',
    ]);
    expect(discard).not.toHaveBeenCalled();
    expect((await test.session.repository.list()).map((row) => row.id)).toEqual(['a']);
  });
});
