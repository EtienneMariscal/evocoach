import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import clientsTexts from '@/core/i18n/locales/es/clients.json';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import plansTexts from '@/core/i18n/locales/es/plans.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import type { ClientSummary } from '@/features/clients/domain/client-list';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import { structureRepository } from '@/features/plans/data/structure-repository';
import { ASSIGN_FORM_ERROR_CODES, parseStartDate } from '@/features/plans/domain/assign-form';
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
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));

const plans = jest.mocked(plansRepository);
const structure = jest.mocked(structureRepository);
const clients = jest.mocked(clientsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const texts = plansTexts.assign;

const client = (id: string, fullName: string | null): ClientSummary => ({
  linkId: `link-${id}`,
  clientId: `cli-${id}`,
  fullName,
  startedAt: '2026-12-01T10:00:00Z',
});
const ANA = client('1', 'Ana Pérez');
const BEA = client('2', 'Beatriz Sanz');
const NAMELESS = client('3', null);

function summary(overrides: Partial<PlanSummary> = {}): PlanSummary {
  return {
    id: 'tpl-1',
    kind: 'diet',
    name: 'Definición base',
    status: 'draft',
    clientId: null,
    updatedAt: '2026-12-03T10:00:00Z',
    ...overrides,
  };
}

const planOf = (overrides: Partial<PlanSummary> = {}): PlanStructure => ({
  plan: summary(overrides),
  targets: NO_TARGETS,
  days: [],
});

/** Abre la pantalla de una plantilla (o de otro plan) y toca «Asignar a un cliente». */
async function openTemplate(id = 'tpl-1') {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  await testRouter.navigate(`/professional/plan/${id}`);
}

async function openPicker() {
  await openTemplate();
  await fireEvent.press(await screen.findByTestId('assign-to-client'));
  await waitFor(() => {
    expect(screen).toHavePathname('/professional/plan/tpl-1/assign');
  });
}

async function pick(clientId = 'cli-1') {
  await fireEvent.press(await screen.findByTestId(`pick-client-${clientId}`));
  return await screen.findByTestId('assign-starts-on');
}

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  plans.assignTemplate.mockReset().mockResolvedValue('plan-9');
  structure.read
    .mockReset()
    .mockImplementation((id: string) =>
      Promise.resolve(
        id === 'plan-9'
          ? planOf({ id: 'plan-9', name: 'Definición base', clientId: 'cli-1' })
          : planOf({ id }),
      ),
    );
  clients.list.mockReset().mockResolvedValue([BEA, NAMELESS, ANA]);
  clients.get.mockReset().mockResolvedValue(ANA);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('«Asignar a un cliente» en una plantilla (T4.16, ADR 0043)', () => {
  it('una plantilla ofrece asignarla, y no ofrece guardarse como plantilla', async () => {
    await openTemplate();

    expect(await screen.findByTestId('assign-to-client')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.open })).toBeOnTheScreen();
    expect(screen.queryByTestId('save-as-template')).toBeNull();
  });

  it('el plan de un cliente no ofrece asignarlo: ofrece guardarlo como plantilla', async () => {
    structure.read.mockResolvedValue(planOf({ id: 'p1', clientId: 'cli-1' }));
    await openTemplate('p1');

    expect(await screen.findByTestId('save-as-template')).toBeOnTheScreen();
    expect(screen.queryByTestId('assign-to-client')).toBeNull();
  });

  it('también se puede asignar una rutina', async () => {
    structure.read.mockResolvedValue(planOf({ kind: 'routine' }));
    await openTemplate();

    expect(await screen.findByTestId('assign-to-client')).toBeOnTheScreen();
  });

  it('tocarlo abre la pantalla de asignar de ESA plantilla', async () => {
    await openPicker();

    expect(screen).toHavePathname('/professional/plan/tpl-1/assign');
    expect(await screen.findByText(clientsTexts.picker.title)).toBeOnTheScreen();
  });
});

describe('elegir el cliente (T4.16)', () => {
  it('lista los clientes por nombre, el que no tiene nombre con su texto de relleno y al final', async () => {
    await openPicker();

    const list = await screen.findByTestId('client-picker-list');
    await waitFor(() => {
      expect(within(list).getAllByText(/^Cliente desde el/)).toHaveLength(3);
    });
    const names = within(list)
      .getAllByText(/Pérez|Sanz|sin nombre/)
      .map((node) => node.props.children as string);
    expect(names).toEqual(['Ana Pérez', 'Beatriz Sanz', 'Cliente sin nombre']);
    expect(screen.getByTestId('pick-client-cli-1').props.accessibilityHint).toBe(
      clientsTexts.picker.pickHint,
    );
  });

  it('el buscador filtra sin tildes ni mayúsculas, y dice cuando nadie coincide', async () => {
    await openPicker();
    await screen.findByTestId('pick-client-cli-1');

    await fireEvent.changeText(screen.getByLabelText(clientsTexts.search.label), 'BEATRIZ');
    await waitFor(() => {
      expect(screen.queryByTestId('pick-client-cli-1')).toBeNull();
    });
    expect(screen.getByTestId('pick-client-cli-2')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText(clientsTexts.search.label), 'zzz');
    expect(await screen.findByText(clientsTexts.noMatch)).toBeOnTheScreen();
  });

  it('sin clientes lo dice y manda a invitar al primero', async () => {
    clients.list.mockResolvedValue([]);
    await openPicker();

    expect(await screen.findByText(clientsTexts.picker.empty)).toBeOnTheScreen();
  });

  it('si no se pueden leer lo dice y «Reintentar» los vuelve a pedir', async () => {
    clients.list.mockRejectedValueOnce(new AppError('forbidden'));
    await openPicker();

    expect(await screen.findByText(errorsTexts.forbidden)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: clientsTexts.retry }));

    expect(await screen.findByTestId('pick-client-cli-1')).toBeOnTheScreen();
    expect(clients.list).toHaveBeenCalledTimes(2);
  });

  it('tocar un cliente pasa a la fecha y dice a quién se asigna', async () => {
    await openPicker();

    const input = await pick();

    expect(input).toHaveDisplayValue('');
    expect(within(screen.getByTestId('assign-client')).getByText('Ana Pérez')).toBeOnTheScreen();
    expect(screen.getByText(texts.draftHint.replace('{{name}}', 'Ana Pérez'))).toBeOnTheScreen();
    expect(plans.assignTemplate).not.toHaveBeenCalled();
  });

  it('un cliente sin nombre se enseña con su texto de relleno al asignar', async () => {
    await openPicker();
    await pick('cli-3');

    expect(
      within(screen.getByTestId('assign-client')).getByText(clientsTexts.unnamed),
    ).toBeOnTheScreen();
  });

  it('«Cambiar» vuelve a la lista para elegir a otro', async () => {
    await openPicker();
    await pick();

    await fireEvent.press(screen.getByTestId('assign-change-client'));

    expect(await screen.findByTestId('pick-client-cli-2')).toBeOnTheScreen();
    expect(screen.queryByTestId('assign-starts-on')).toBeNull();
    await fireEvent.press(screen.getByTestId('pick-client-cli-2'));
    expect(
      within(await screen.findByTestId('assign-client')).getByText('Beatriz Sanz'),
    ).toBeOnTheScreen();
  });

  it('«Cambiar» conserva la fecha ya escrita para el cliente nuevo', async () => {
    await openPicker();
    await fireEvent.changeText(await pick(), '15/12/2026');

    await fireEvent.press(screen.getByTestId('assign-change-client'));
    await fireEvent.press(await screen.findByTestId('pick-client-cli-2'));

    expect(await screen.findByTestId('assign-starts-on')).toHaveDisplayValue('15/12/2026');
    await fireEvent.press(screen.getByTestId('assign-save'));
    await waitFor(() => {
      expect(plans.assignTemplate).toHaveBeenCalledWith('tpl-1', 'cli-2', '2026-12-15');
    });
  });
});

describe('asignar (T4.16)', () => {
  it('con fecha manda el día YYYY-MM-DD y abre el plan nuevo en lugar del formulario', async () => {
    await openPicker();
    await fireEvent.changeText(await pick(), ' 5/3/2027 ');

    await fireEvent.press(screen.getByTestId('assign-save'));

    await waitFor(() => {
      expect(plans.assignTemplate).toHaveBeenCalledWith('tpl-1', 'cli-1', '2027-03-05');
    });
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/plan-9');
    });
    expect(structure.read).toHaveBeenCalledWith('plan-9');
    // El plan nuevo es de un cliente: ofrece guardarse como plantilla, no asignarse.
    expect(await screen.findByTestId('save-as-template')).toBeOnTheScreen();
    expect(screen.queryByTestId('assign-to-client')).toBeNull();

    // Sustituyó al formulario: atrás lleva a la plantilla, no a un formulario ya enviado.
    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/tpl-1');
    });
    expect(await screen.findByTestId('assign-to-client')).toBeOnTheScreen();
  });

  it('sin fecha manda null', async () => {
    await openPicker();
    await pick('cli-2');

    await fireEvent.press(screen.getByTestId('assign-save'));

    await waitFor(() => {
      expect(plans.assignTemplate).toHaveBeenCalledWith('tpl-1', 'cli-2', null);
    });
  });

  it('«Hoy» escribe el día de hoy como dd/mm/aaaa y vale como fecha', async () => {
    await openPicker();
    const input = await pick();

    await fireEvent.press(screen.getByTestId('assign-today'));

    await waitFor(() => {
      expect((input.props as { value: string }).value).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    });
    const written = (screen.getByTestId('assign-starts-on').props as { value: string }).value;
    expect(parseStartDate(written)).not.toBeNull();
    await fireEvent.press(screen.getByTestId('assign-save'));
    await waitFor(() => {
      expect(plans.assignTemplate).toHaveBeenCalledWith('tpl-1', 'cli-1', parseStartDate(written));
    });
  });

  it('«Hoy» sustituye una fecha mal escrita y quita su aviso', async () => {
    await openPicker();
    await fireEvent.changeText(await pick(), '31/02/2027');
    await fireEvent.press(screen.getByTestId('assign-save'));
    expect(await screen.findByText(texts.validation.dateInvalid)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('assign-today'));

    await waitFor(() => {
      expect(screen.queryByText(texts.validation.dateInvalid)).toBeNull();
    });
  });

  it('una fecha que no existe avisa y no asigna', async () => {
    await openPicker();
    await fireEvent.changeText(await pick(), '31/02/2027');

    await fireEvent.press(screen.getByTestId('assign-save'));

    expect(await screen.findByText(texts.validation.dateInvalid)).toBeOnTheScreen();
    expect(plans.assignTemplate).not.toHaveBeenCalled();
  });

  it('una fecha fuera de 2000–2100 avisa y no asigna', async () => {
    await openPicker();
    await fireEvent.changeText(await pick(), '01/01/2101');

    await fireEvent.press(screen.getByTestId('assign-save'));

    expect(await screen.findByText(texts.validation.dateRange)).toBeOnTheScreen();
    expect(plans.assignTemplate).not.toHaveBeenCalled();
  });

  it('el campo de la fecha no admite más de 10 caracteres', async () => {
    await openPicker();
    const input = await pick();

    expect(input.props.maxLength).toBe(10);
  });

  it('si el servidor falla avisa con «Reintentar», conserva la fecha y reintenta con lo mismo', async () => {
    plans.assignTemplate.mockRejectedValueOnce(new AppError('network'));
    await openPicker();
    await fireEvent.changeText(await pick(), '15/12/2026');

    await fireEvent.press(screen.getByTestId('assign-save'));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('assign-starts-on')).toHaveDisplayValue('15/12/2026');
    expect(screen).toHavePathname('/professional/plan/tpl-1/assign');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(plans.assignTemplate).toHaveBeenCalledTimes(2);
    });
    expect(plans.assignTemplate).toHaveBeenLastCalledWith('tpl-1', 'cli-1', '2026-12-15');
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/plan-9');
    });
  });

  it('si el cliente ya no está vinculado lo dice, sin «Reintentar»', async () => {
    plans.assignTemplate.mockRejectedValueOnce(new AppError('not_linked'));
    await openPicker();
    await pick();

    await fireEvent.press(screen.getByTestId('assign-save'));

    expect(await screen.findByText(errorsTexts.not_linked)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    expect(screen.getByTestId('assign-starts-on')).toBeOnTheScreen();
  });

  it('mientras asigna el botón muestra el progreso y no se puede cambiar de cliente', async () => {
    plans.assignTemplate.mockReturnValue(new Promise(() => undefined));
    await openPicker();
    await pick();

    await fireEvent.press(screen.getByTestId('assign-save'));

    await waitFor(() => {
      expect(screen.getByTestId('assign-change-client')).toBeDisabled();
    });
    expect(screen.getByTestId('assign-save')).toBeBusy();
    expect(plans.assignTemplate).toHaveBeenCalledTimes(1);
  });

  it('si se sale mientras asigna y acaba bien, no se arrastra al plan nuevo', async () => {
    let finish: (planId: string) => void = () => undefined;
    plans.assignTemplate.mockReturnValue(
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
    );
    await openPicker();
    await pick();
    await fireEvent.press(screen.getByTestId('assign-save'));
    await waitFor(() => {
      expect(screen.getByTestId('assign-save')).toBeBusy();
    });

    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/tpl-1');
    });
    await act(async () => {
      finish('plan-9');
      // `renderApp` usa timers falsos y TanStack avisa en un `setTimeout(0)`: se avanzan para darle tiempo a navegar si lo hiciera.
      await jest.advanceTimersByTimeAsync(50);
    });

    expect(screen).toHavePathname('/professional/plan/tpl-1');
    expect(structure.read).not.toHaveBeenCalledWith('plan-9');
  });

  it('si se sale mientras asigna y falla, el aviso sale igual', async () => {
    let fail: (error: Error) => void = () => undefined;
    plans.assignTemplate.mockReturnValue(
      new Promise<string>((_resolve, reject) => {
        fail = reject;
      }),
    );
    await openPicker();
    await pick();
    await fireEvent.press(screen.getByTestId('assign-save'));
    await waitFor(() => {
      expect(screen.getByTestId('assign-save')).toBeBusy();
    });

    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/tpl-1');
    });
    await act(async () => {
      fail(new AppError('network'));
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen).toHavePathname('/professional/plan/tpl-1');
  });
});

describe('textos de validación de la fecha', () => {
  it('cada código tiene su texto, y no sobra ninguno (el comprobador de claves no ve las compuestas)', () => {
    expect(Object.keys(texts.validation).sort()).toEqual([...ASSIGN_FORM_ERROR_CODES].sort());
  });
});
