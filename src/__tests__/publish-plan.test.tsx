import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import plansTexts from '@/core/i18n/locales/es/plans.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import { structureRepository } from '@/features/plans/data/structure-repository';
import { NO_TARGETS } from '@/features/plans/domain/diet-targets';
import type { PlanSummary } from '@/features/plans/domain/plan';
import type { PlanStructure } from '@/features/plans/domain/plan-structure';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: {
    list: jest.fn(),
    create: jest.fn(),
    saveAsTemplate: jest.fn(),
    assignTemplate: jest.fn(),
    publish: jest.fn(),
    archive: jest.fn(),
  },
}));
jest.mock('@/features/plans/data/structure-repository', () => ({
  structureRepository: { read: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));

const plans = jest.mocked(plansRepository);
const structure = jest.mocked(structureRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const texts = plansTexts.publish;

function summary(overrides: Partial<PlanSummary> = {}): PlanSummary {
  return {
    id: 'p1',
    kind: 'diet',
    name: 'Definición de Ana',
    status: 'draft',
    clientId: 'cli-1',
    updatedAt: '2026-12-03T10:00:00Z',
    ...overrides,
  };
}

const planOf = (overrides: Partial<PlanSummary> = {}): PlanStructure => ({
  plan: summary(overrides),
  targets: NO_TARGETS,
  days: [],
});

async function openPlan(id = 'p1') {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  await testRouter.navigate(`/professional/plan/${id}`);
}

/** Los botones que `Alert.alert` recibió en su última llamada. */
function alertButtons(alert: jest.SpyInstance) {
  const buttons = alert.mock.calls.at(-1)?.[2];
  if (!Array.isArray(buttons)) {
    throw new Error('No se abrió ninguna confirmación.');
  }
  return buttons as { text: string; style?: string; onPress?: () => void }[];
}

/** Toca el botón de confirmar de la última confirmación (el que no cancela). */
async function confirm(alert: jest.SpyInstance) {
  await act(async () => {
    alertButtons(alert)
      .find((button) => button.style !== 'cancel')
      ?.onPress?.();
  });
}

/** El servidor cambia el plan al publicar o archivar: la siguiente lectura ya lo trae en su estado nuevo. */
function serverMovesTo(status: PlanSummary['status']) {
  structure.read.mockResolvedValue(planOf({ status }));
  return Promise.resolve(summary({ status }));
}

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  plans.publish.mockReset().mockImplementation(() => serverMovesTo('active'));
  plans.archive.mockReset().mockImplementation(() => serverMovesTo('archived'));
  structure.read.mockReset().mockImplementation(() => Promise.resolve(planOf()));
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('qué ofrece cada plan (T4.17, ADR 0044)', () => {
  it('un borrador de un cliente se publica, y no se archiva', async () => {
    await openPlan();

    expect(await screen.findByTestId('publish-plan')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.publish })).toBeOnTheScreen();
    expect(screen.getByText(texts.draftHint)).toBeOnTheScreen();
    expect(screen.queryByTestId('archive-plan')).toBeNull();
  });

  it('una rutina en borrador también se publica', async () => {
    structure.read.mockResolvedValue(planOf({ kind: 'routine' }));
    await openPlan();

    expect(await screen.findByTestId('publish-plan')).toBeOnTheScreen();
  });

  it('un plan activo permite publicar los cambios y archivarlo', async () => {
    structure.read.mockResolvedValue(planOf({ status: 'active' }));
    await openPlan();

    expect(await screen.findByRole('button', { name: texts.publishChanges })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.archive })).toBeOnTheScreen();
    expect(screen.getByText(texts.activeHint)).toBeOnTheScreen();
  });

  it('un plan archivado no ofrece nada', async () => {
    structure.read.mockResolvedValue(planOf({ status: 'archived' }));
    await openPlan();

    await screen.findByTestId('plan-summary');
    expect(screen.queryByTestId('publish-plan-block')).toBeNull();
    expect(screen.queryByTestId('publish-plan')).toBeNull();
    expect(screen.queryByTestId('archive-plan')).toBeNull();
  });

  it('una plantilla no se publica ni se archiva', async () => {
    structure.read.mockResolvedValue(planOf({ clientId: null }));
    await openPlan();

    await screen.findByTestId('plan-summary');
    expect(screen.queryByTestId('publish-plan-block')).toBeNull();
  });
});

describe('publicar (T4.17)', () => {
  it('pide confirmación diciendo qué pasará y no publica nada hasta confirmar', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openPlan();

    await fireEvent.press(await screen.findByTestId('publish-plan'));

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe(texts.firstTitle);
    expect(alert.mock.calls[0]?.[1]).toBe(texts.firstMessage);
    const cancel = alertButtons(alert).find((button) => button.style === 'cancel');
    expect(cancel?.text).toBe(texts.cancel);
    expect(cancel?.onPress).toBeUndefined();
    expect(plans.publish).not.toHaveBeenCalled();
  });

  it('al confirmar publica ese plan, enseña el mensaje y pasa a ofrecer publicar los cambios y archivar', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openPlan();
    await fireEvent.press(await screen.findByTestId('publish-plan'));

    await confirm(alert);

    await waitFor(() => {
      expect(plans.publish).toHaveBeenCalledWith('p1');
    });
    expect(await screen.findByText(texts.donePublished)).toBeOnTheScreen();
    expect(await screen.findByRole('button', { name: texts.publishChanges })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.archive })).toBeOnTheScreen();
    expect(plans.archive).not.toHaveBeenCalled();
  });

  it('publicar los cambios de un plan activo pide confirmación con su propio texto y avisa del resultado', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    structure.read.mockResolvedValue(planOf({ status: 'active' }));
    await openPlan();

    await fireEvent.press(await screen.findByTestId('publish-plan'));

    expect(alert.mock.calls[0]?.[0]).toBe(texts.changesTitle);
    expect(alert.mock.calls[0]?.[1]).toBe(texts.changesMessage);
    expect(plans.publish).not.toHaveBeenCalled();
    await confirm(alert);
    await waitFor(() => {
      expect(plans.publish).toHaveBeenCalledWith('p1');
    });
    expect(await screen.findByText(texts.doneChanges)).toBeOnTheScreen();
  });

  it('el mensaje de una publicación anterior desaparece si la siguiente falla', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openPlan();
    await fireEvent.press(await screen.findByTestId('publish-plan'));
    await confirm(alert);
    expect(await screen.findByText(texts.donePublished)).toBeOnTheScreen();
    plans.publish.mockRejectedValueOnce(new AppError('network'));
    await fireEvent.press(await screen.findByRole('button', { name: texts.publishChanges }));

    await confirm(alert);

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.queryByTestId('publish-plan-done')).toBeNull();
  });

  it('un plan sin contenido avisa de por qué y no reintenta', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    plans.publish.mockRejectedValueOnce(new AppError('plan_empty'));
    await openPlan();
    await fireEvent.press(await screen.findByTestId('publish-plan'));

    await confirm(alert);

    expect(await screen.findByText(errorsTexts.plan_empty)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    expect(screen.queryByTestId('publish-plan-done')).toBeNull();
    expect(screen.getByTestId('publish-plan')).toBeOnTheScreen();
  });

  it('si el cliente ya no está vinculado lo dice', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    plans.publish.mockRejectedValueOnce(new AppError('not_linked'));
    await openPlan();
    await fireEvent.press(await screen.findByTestId('publish-plan'));

    await confirm(alert);

    expect(await screen.findByText(errorsTexts.not_linked)).toBeOnTheScreen();
  });

  it('un fallo de red avisa con «Reintentar» y reintenta la misma publicación', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    plans.publish.mockRejectedValueOnce(new AppError('network'));
    await openPlan();
    await fireEvent.press(await screen.findByTestId('publish-plan'));
    await confirm(alert);

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(plans.publish).toHaveBeenCalledTimes(2);
    });
    expect(plans.publish).toHaveBeenLastCalledWith('p1');
    expect(await screen.findByText(texts.donePublished)).toBeOnTheScreen();
  });

  it('mientras publica el botón muestra el progreso y el de archivar no se puede tocar', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    structure.read.mockResolvedValue(planOf({ status: 'active' }));
    plans.publish.mockReturnValue(new Promise(() => undefined));
    await openPlan();
    await fireEvent.press(await screen.findByTestId('publish-plan'));

    await confirm(alert);

    await waitFor(() => {
      expect(screen.getByTestId('publish-plan')).toBeBusy();
    });
    expect(screen.getByTestId('archive-plan')).toBeDisabled();
    expect(plans.publish).toHaveBeenCalledTimes(1);
  });

  it('si se sale mientras publica y falla, el aviso sale igual', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    let fail: (error: Error) => void = () => undefined;
    plans.publish.mockReturnValue(
      new Promise<PlanSummary>((_resolve, reject) => {
        fail = reject;
      }),
    );
    await openPlan();
    await fireEvent.press(await screen.findByTestId('publish-plan'));
    await confirm(alert);
    await waitFor(() => {
      expect(screen.getByTestId('publish-plan')).toBeBusy();
    });

    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/professional');
    });
    await act(async () => {
      fail(new AppError('network'));
      // `renderApp` usa timers falsos y TanStack avisa en un `setTimeout(0)`.
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
  });
});

describe('archivar (T4.17)', () => {
  beforeEach(() => {
    structure.read.mockResolvedValue(planOf({ status: 'active' }));
  });

  it('pide confirmación explicando que no se deshace y no archiva nada hasta confirmar', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openPlan();

    await fireEvent.press(await screen.findByTestId('archive-plan'));

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe(texts.archiveTitle);
    expect(alert.mock.calls[0]?.[1]).toBe(texts.archiveMessage);
    const buttons = alertButtons(alert);
    expect(buttons.find((button) => button.style === 'cancel')?.onPress).toBeUndefined();
    expect(buttons.find((button) => button.style === 'destructive')?.text).toBe(
      texts.archiveConfirm,
    );
    expect(plans.archive).not.toHaveBeenCalled();
  });

  it('al confirmar archiva ese plan y el plan pasa a ser histórico: ya no ofrece nada', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openPlan();
    await fireEvent.press(await screen.findByTestId('archive-plan'));

    await confirm(alert);

    await waitFor(() => {
      expect(plans.archive).toHaveBeenCalledWith('p1');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('publish-plan-block')).toBeNull();
    });
    expect(screen.getByText(plansTexts.builder.archivedNotice)).toBeOnTheScreen();
    expect(plans.publish).not.toHaveBeenCalled();
  });

  it('mientras archiva el botón muestra el progreso y el de publicar no se puede tocar', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    plans.archive.mockReturnValue(new Promise(() => undefined));
    await openPlan();
    await fireEvent.press(await screen.findByTestId('archive-plan'));

    await confirm(alert);

    await waitFor(() => {
      expect(screen.getByTestId('archive-plan')).toBeBusy();
    });
    expect(screen.getByTestId('publish-plan')).toBeDisabled();
    expect(plans.archive).toHaveBeenCalledTimes(1);
    expect(plans.publish).not.toHaveBeenCalled();
  });

  it('si el plan ya no está activo avisa con su texto y se queda como estaba', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    plans.archive.mockRejectedValueOnce(new AppError('invalid_plan_state'));
    await openPlan();
    await fireEvent.press(await screen.findByTestId('archive-plan'));

    await confirm(alert);

    expect(await screen.findByText(errorsTexts.invalid_plan_state)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    expect(screen.getByTestId('archive-plan')).toBeOnTheScreen();
  });
});
