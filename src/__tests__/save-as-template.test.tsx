import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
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
import { PLAN_NAME_MAX_LENGTH } from '@/features/plans/domain/plan-form';
import type { PlanStructure } from '@/features/plans/domain/plan-structure';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn(), saveAsTemplate: jest.fn() },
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
const texts = plansTexts.builder.saveAsTemplate;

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

async function openForm() {
  await fireEvent.press(await screen.findByTestId('save-as-template'));
  return await screen.findByTestId('template-name');
}

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  plans.saveAsTemplate.mockReset().mockResolvedValue('tpl-9');
  structure.read
    .mockReset()
    .mockImplementation((id: string) =>
      Promise.resolve(
        id === 'tpl-9'
          ? planOf({ id: 'tpl-9', name: 'Definición base', clientId: null })
          : planOf(),
      ),
    );
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('«Guardar como plantilla» en el plan de un cliente (T4.15, ADR 0042)', () => {
  it('el plan de un cliente ofrece el botón', async () => {
    await openPlan();
    expect(await screen.findByTestId('save-as-template')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.open })).toBeOnTheScreen();
  });

  it('una rutina también lo ofrece', async () => {
    structure.read.mockResolvedValue(planOf({ kind: 'routine' }));
    await openPlan();
    expect(await screen.findByTestId('save-as-template')).toBeOnTheScreen();
  });

  it('un plan archivado también se puede guardar como plantilla', async () => {
    structure.read.mockResolvedValue(planOf({ status: 'archived' }));
    await openPlan();
    expect(await screen.findByTestId('save-as-template')).toBeOnTheScreen();
    expect(screen.getByText(plansTexts.builder.archivedNotice)).toBeOnTheScreen();
  });

  it('una plantilla no lo ofrece: ya lo es', async () => {
    structure.read.mockResolvedValue(planOf({ clientId: null }));
    await openPlan();
    expect(await screen.findByTestId('plan-summary')).toBeOnTheScreen();
    expect(screen.queryByTestId('save-as-template')).toBeNull();
  });

  it('el botón abre el formulario con el nombre del plan propuesto, y «Cancelar» lo cierra sin guardar', async () => {
    await openPlan();
    const input = await openForm();

    expect(input).toHaveDisplayValue('Definición de Ana');
    expect(input.props.maxLength).toBe(PLAN_NAME_MAX_LENGTH);
    expect(screen.getByText(texts.hint)).toBeOnTheScreen();
    expect(screen.queryByTestId('save-as-template')).toBeNull();

    await fireEvent.press(screen.getByTestId('template-cancel'));

    expect(await screen.findByTestId('save-as-template')).toBeOnTheScreen();
    expect(screen.queryByTestId('save-as-template-form')).toBeNull();
    expect(plans.saveAsTemplate).not.toHaveBeenCalled();
  });

  it('guarda con el nombre escrito sin espacios de más y abre la plantilla nueva', async () => {
    await openPlan();
    await fireEvent.changeText(await openForm(), '  Definición base ');

    await fireEvent.press(screen.getByRole('button', { name: texts.save }));

    await waitFor(() => {
      expect(plans.saveAsTemplate).toHaveBeenCalledWith('p1', 'Definición base');
    });
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/tpl-9');
    });
    expect(structure.read).toHaveBeenCalledWith('tpl-9');
    expect(await screen.findByTestId('plan-summary')).toHaveTextContent('Dieta · Plantilla');
    // La plantilla nueva no es de ningún cliente: no vuelve a ofrecer guardarse a sí misma.
    expect(screen.queryByTestId('save-as-template')).toBeNull();
  });

  it('al volver al plan de origen el formulario está cerrado y el plan sigue ofreciendo guardarlo', async () => {
    await openPlan();
    await fireEvent.changeText(await openForm(), 'Definición base');
    await fireEvent.press(screen.getByRole('button', { name: texts.save }));
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/tpl-9');
    });

    await testRouter.back();

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/p1');
    });
    expect(await screen.findByTestId('save-as-template')).toBeOnTheScreen();
    expect(screen.queryByTestId('save-as-template-form')).toBeNull();
  });

  it('un nombre vacío o de solo espacios avisa y no guarda', async () => {
    await openPlan();
    const input = await openForm();

    await fireEvent.changeText(input, '   ');
    await fireEvent.press(screen.getByRole('button', { name: texts.save }));

    expect(await screen.findByText(plansTexts.form.validation.nameRequired)).toBeOnTheScreen();
    expect(plans.saveAsTemplate).not.toHaveBeenCalled();
  });

  it('un nombre de más de 120 caracteres avisa y no guarda', async () => {
    await openPlan();
    const input = await openForm();

    await fireEvent.changeText(input, 'a'.repeat(PLAN_NAME_MAX_LENGTH + 1));
    await fireEvent.press(screen.getByRole('button', { name: texts.save }));

    expect(await screen.findByText(plansTexts.form.validation.nameTooLong)).toBeOnTheScreen();
    expect(plans.saveAsTemplate).not.toHaveBeenCalled();
  });

  it('si el servidor falla avisa con «Reintentar», conserva el nombre y reintenta con lo mismo', async () => {
    plans.saveAsTemplate.mockRejectedValueOnce(new AppError('network'));
    await openPlan();
    await fireEvent.changeText(await openForm(), 'Definición base');

    await fireEvent.press(screen.getByRole('button', { name: texts.save }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('template-name')).toHaveDisplayValue('Definición base');
    expect(screen).toHavePathname('/professional/plan/p1');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(plans.saveAsTemplate).toHaveBeenCalledTimes(2);
    });
    expect(plans.saveAsTemplate).toHaveBeenLastCalledWith('p1', 'Definición base');
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/tpl-9');
    });
  });

  it('un plan que ya no es del profesional (forbidden) lo dice, sin «Reintentar»', async () => {
    plans.saveAsTemplate.mockRejectedValueOnce(new AppError('forbidden'));
    await openPlan();
    await openForm();

    await fireEvent.press(screen.getByRole('button', { name: texts.save }));

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    expect(screen.getByTestId('template-name')).toBeOnTheScreen();
  });

  it('mientras guarda el botón muestra el progreso y «Cancelar» no se puede pulsar', async () => {
    plans.saveAsTemplate.mockReturnValue(new Promise(() => undefined));
    await openPlan();
    await openForm();

    await fireEvent.press(screen.getByRole('button', { name: texts.save }));

    await waitFor(() => {
      expect(screen.getByTestId('template-cancel')).toBeDisabled();
    });
    expect(screen.getByTestId('template-save')).toBeBusy();
    expect(plans.saveAsTemplate).toHaveBeenCalledTimes(1);
  });
});
