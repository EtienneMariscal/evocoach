import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import privacyTexts from '@/core/i18n/locales/es/privacy.json';
import { formatLongDate, formatTime } from '@/core/utils/format-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { dataExportRepository } from '@/features/privacy/data/data-export-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: { readState: jest.fn() },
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
jest.mock('@/features/privacy/data/data-export-repository', () => ({
  dataExportRepository: { ready: jest.fn(), prepare: jest.fn(), downloadUrl: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const repository = jest.mocked(dataExportRepository);
const { export: texts } = privacyTexts;

const EXPIRES = '2026-12-28T10:00:00Z';
const READY_TEXT = texts.ready
  .replace('{{date}}', formatLongDate(EXPIRES))
  .replace('{{time}}', formatTime(EXPIRES));
const copy = (files: number, expiresAt: string | null = EXPIRES) => ({ files, expiresAt });

type Role = 'professional' | 'client';

async function openPrivacy(role: Role = 'client') {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role, deletesAt: null });
  const app = await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
  await testRouter.navigate(`/${role}/privacy`);
  await screen.findByTestId('data-export-card');
  return app;
}

/** Una respuesta que llega cuando la prueba quiere. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}
const settle = (action: () => void) =>
  act(async () => {
    action();
    await Promise.resolve();
  });

const prepareButton = () => screen.getByTestId('data-export-prepare');
const downloadButton = (file: number) => screen.getByTestId(`data-export-download-${file}`);
let openURL: jest.SpyInstance;

beforeEach(() => {
  mockNativeSettings();
  openURL = jest.spyOn(Linking, 'openURL').mockReset().mockResolvedValue(undefined);
  repository.ready.mockReset().mockResolvedValue(null);
  repository.prepare.mockReset().mockResolvedValue(copy(1));
  repository.downloadUrl
    .mockReset()
    .mockImplementation((file) => Promise.resolve(`https://abc.test/${file}.zip`));
  onboarding.readState.mockReset();
  jest.mocked(linksRepository).myProfessional.mockReset().mockResolvedValue(null);
  jest.mocked(todayRepository).activeDiet.mockReset().mockResolvedValue(null);
  jest.mocked(routineRepository).activeRoutine.mockReset().mockResolvedValue(null);
  useSessionStore.setState(LOADING_SESSION);
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('llevarse los datos (T9.6)', () => {
  it.each(['client', 'professional'] as const)(
    'a cada uno le dice qué lleva (%s)',
    async (role) => {
      await openPrivacy(role);
      expect(screen.getByText(texts[role])).toBeOnTheScreen();
      expect(prepareButton()).toHaveAccessibleName(texts.prepare);
      expect(repository.prepare).not.toHaveBeenCalled();
    },
  );

  it('la prepara archivo a archivo, dice cuántos lleva y al acabar deja descargarla', async () => {
    const steps = [deferred<ReturnType<typeof copy>>(), deferred<ReturnType<typeof copy>>()];
    for (const step of steps) {
      repository.prepare.mockReturnValueOnce(step.promise);
    }
    await openPrivacy();
    await fireEvent.press(prepareButton());
    expect(await screen.findByText(texts.preparing_zero)).toBeOnTheScreen();
    expect(prepareButton()).toBeBusy();

    await settle(() => {
      steps[0]?.resolve(copy(1, null));
    });
    expect(
      await screen.findByText(texts.preparing_one.replace('{{count}}', '1')),
    ).toBeOnTheScreen();
    expect(repository.prepare).toHaveBeenCalledTimes(2);

    await settle(() => {
      steps[1]?.resolve(copy(3));
    });
    expect(await screen.findByText(READY_TEXT)).toBeOnTheScreen();
    expect(repository.prepare).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('data-export-progress')).toBeNull();
    expect(screen.queryByTestId('data-export-prepare')).toBeNull();
    expect(screen.getByText(texts.warning)).toBeOnTheScreen();
    const part = (n: number) =>
      texts.photosPart.replace('{{part}}', String(n)).replace('{{total}}', '2');
    expect(downloadButton(1)).toHaveAccessibleName(texts.data);
    expect(downloadButton(2)).toHaveAccessibleName(part(1));
    expect(downloadButton(3)).toHaveAccessibleName(part(2));
    expect(screen.queryByTestId('data-export-download-4')).toBeNull();
  });

  it('una que ya estaba lista se ofrece al entrar, y cada archivo se abre en el navegador', async () => {
    repository.ready.mockResolvedValue(copy(2));
    await openPrivacy();
    expect(await screen.findByText(READY_TEXT)).toBeOnTheScreen();
    expect(downloadButton(2)).toHaveAccessibleName(texts.photos);

    const url = deferred<string>();
    repository.downloadUrl.mockReturnValueOnce(url.promise);
    await fireEvent.press(downloadButton(2));
    await waitFor(() => {
      expect(downloadButton(2)).toBeBusy();
    });
    expect(downloadButton(1)).not.toBeBusy();
    expect(downloadButton(1)).toBeDisabled();
    await settle(() => {
      url.resolve('https://abc.test/2.zip');
    });
    await waitFor(() => {
      expect(openURL.mock.calls).toEqual([['https://abc.test/2.zip']]);
    });
    expect(repository.downloadUrl.mock.calls).toEqual([[2]]);
    expect(repository.prepare).not.toHaveBeenCalled();
  });

  it('dos toques seguidos la piden una vez', async () => {
    const step = deferred<ReturnType<typeof copy>>();
    repository.prepare.mockReturnValue(step.promise);
    await openPrivacy();
    const { onPress, onClick } = prepareButton().props as Record<string, (() => void) | undefined>;
    const press = onPress ?? onClick;
    await settle(() => {
      press?.();
      press?.();
    });
    expect(repository.prepare).toHaveBeenCalledTimes(1);
    await settle(() => {
      step.resolve(copy(1));
    });
  });

  it('si se corta avisa, y «Reintentar» sigue por donde iba', async () => {
    repository.prepare
      .mockResolvedValueOnce(copy(1, null))
      .mockRejectedValueOnce(new AppError('network'))
      .mockResolvedValueOnce(copy(2));
    await openPrivacy();
    await fireEvent.press(prepareButton());
    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    await waitFor(() => {
      expect(prepareButton()).not.toBeBusy();
    });
    expect(screen.queryByTestId('data-export-progress')).toBeNull();

    await settle(() => {
      useToastStore.getState().toast?.onRetry?.();
    });
    expect(await screen.findByText(READY_TEXT)).toBeOnTheScreen();
    expect(repository.prepare).toHaveBeenCalledTimes(3);
  });

  it('si ha caducado con la pantalla abierta, vuelve a ofrecer prepararla', async () => {
    await openPrivacy();
    await fireEvent.press(prepareButton());
    await screen.findByText(READY_TEXT);
    repository.downloadUrl.mockRejectedValueOnce(new AppError('not_found'));
    await fireEvent.press(downloadButton(1));
    expect(await screen.findByText(errorsTexts.not_found)).toBeOnTheScreen();
    expect(await screen.findByTestId('data-export-prepare')).toBeOnTheScreen();
    expect(openURL).not.toHaveBeenCalled();

    // Y la nueva se cuenta desde cero.
    repository.prepare.mockReturnValue(new Promise(() => undefined));
    await fireEvent.press(prepareButton());
    expect(await screen.findByText(texts.preparing_zero)).toBeOnTheScreen();
  });

  it('otro fallo al descargar no la quita', async () => {
    repository.ready.mockResolvedValue(copy(1));
    await openPrivacy();
    await screen.findByText(READY_TEXT);
    repository.downloadUrl.mockRejectedValueOnce(new AppError('network'));
    await fireEvent.press(downloadButton(1));
    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    // Lo que haya cambiado se dibuja en el turno siguiente.
    await act(() => jest.advanceTimersByTimeAsync(0));
    expect(downloadButton(1)).toBeEnabled();
  });

  it('si el móvil no puede abrir la dirección, avisa', async () => {
    repository.ready.mockResolvedValue(copy(1));
    openURL.mockRejectedValueOnce(new Error('https://abc.test/1.zip'));
    await openPrivacy();
    await screen.findByText(READY_TEXT);
    await fireEvent.press(downloadButton(1));
    expect(await screen.findByText(errorsTexts.unknown)).toBeOnTheScreen();
  });

  it('con otra cuenta ya abierta no sigue: ni prepara ni descarga', async () => {
    const step = deferred<ReturnType<typeof copy>>();
    repository.prepare.mockReturnValueOnce(step.promise);
    await openPrivacy();
    await fireEvent.press(prepareButton());
    await settle(() => {
      useSessionStore.getState().applySession(fakeAuthSession('u-2'));
      step.resolve(copy(1, null));
    });
    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    expect(repository.prepare).toHaveBeenCalledTimes(1);
  });

  it('quien ha pedido borrar su cuenta aún puede llevárselos', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    onboarding.readState.mockResolvedValue({
      completed: true,
      role: 'client',
      deletesAt: '2027-01-06T10:00:00Z',
    });
    await renderApp('/account-deletion');
    await screen.findByTestId('account-leaving');
    await fireEvent.press(prepareButton());
    expect(await screen.findByText(READY_TEXT)).toBeOnTheScreen();
    await fireEvent.press(downloadButton(1));
    await waitFor(() => {
      expect(openURL).toHaveBeenCalledWith('https://abc.test/1.zip');
    });
  });
});
