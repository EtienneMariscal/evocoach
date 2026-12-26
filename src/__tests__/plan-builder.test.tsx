import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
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
import { NO_TARGETS, TARGETS_FORM_ERROR_CODES } from '@/features/plans/domain/diet-targets';
import type { PlanSummary } from '@/features/plans/domain/plan';
import {
  DAY_NAME_MAX_LENGTH,
  type PlanDay,
  type PlanStructure,
} from '@/features/plans/domain/plan-structure';
import { QUANTITY_FORM_ERROR_CODES } from '@/features/plans/domain/item-form';
import { ROUTINE_FORM_ERROR_CODES } from '@/features/plans/domain/routine-form';
import { STRUCTURE_FORM_ERROR_CODES } from '@/features/plans/domain/structure-forms';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn() },
}));
jest.mock('@/features/plans/data/structure-repository', () => ({
  structureRepository: {
    read: jest.fn(),
    addDay: jest.fn(),
    addMeal: jest.fn(),
    addItem: jest.fn(),
    updateItemQuantity: jest.fn(),
    removeItem: jest.fn(),
  },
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

const ANA: ClientSummary = {
  linkId: 'link-1',
  clientId: 'cli-1',
  fullName: 'Ana Pérez',
  startedAt: '2026-12-01T10:00:00Z',
};

function summary(overrides: Partial<PlanSummary> = {}): PlanSummary {
  return {
    id: 'p1',
    kind: 'diet',
    name: 'Definición',
    status: 'draft',
    clientId: 'cli-1',
    updatedAt: '2026-12-03T10:00:00Z',
    ...overrides,
  };
}

function plan(days: readonly PlanDay[] = [], overrides: Partial<PlanSummary> = {}): PlanStructure {
  return { plan: summary(overrides), targets: NO_TARGETS, days };
}

const STAMP = '2026-12-04T10:00:00.000000+00:00';

const MONDAY: PlanDay = {
  id: 'd1',
  position: 0,
  name: 'Lunes',
  meals: [
    { id: 'm1', position: 0, mealType: 'breakfast', label: null, items: [], updatedAt: STAMP },
    {
      id: 'm2',
      position: 1,
      mealType: 'snack',
      label: 'Pre-entreno',
      items: [],
      updatedAt: STAMP,
    },
  ],
  weekdays: [],
  exercises: [],
  updatedAt: STAMP,
};
const SECOND: PlanDay = {
  id: 'd2',
  position: 1,
  name: null,
  meals: [],
  weekdays: [],
  exercises: [],
  updatedAt: STAMP,
};
const MONDAY_ROUTINE: PlanDay = {
  id: 'd1',
  position: 0,
  name: 'Lunes',
  meals: [],
  weekdays: [],
  exercises: [],
  updatedAt: STAMP,
};

async function openProfessional() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
}

/** Abre un plan por su ruta (un enlace en frío a una ruta de la zona pierde el destino: ADR 0017). */
async function openPlan(id = 'p1') {
  await openProfessional();
  await testRouter.navigate(`/professional/plan/${id}`);
}

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  structure.read.mockReset().mockResolvedValue(plan());
  structure.addDay.mockReset().mockResolvedValue(undefined);
  structure.addMeal.mockReset().mockResolvedValue(undefined);
  clients.list.mockReset().mockResolvedValue([ANA]);
  clients.get.mockReset().mockResolvedValue(ANA);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('abrir un plan (T4.8)', () => {
  it('tocar un plan de la pestaña «Planes» abre su pantalla, con el nombre en la cabecera', async () => {
    plans.list.mockResolvedValue([summary()]);
    await openProfessional();
    await testRouter.navigate('/professional/client/cli-1');
    await fireEvent.press(await screen.findByTestId('client-tab-plans'));

    const row = await screen.findByTestId('plan-p1');
    expect(row.props.accessibilityHint).toBe('Abre el plan.');
    await fireEvent.press(row);

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/p1');
    });
    expect(await screen.findByTestId('plan-summary')).toHaveTextContent('Dieta · Borrador');
    expect(structure.read).toHaveBeenCalledWith('p1');
  });

  it('un plan que no existe o es de otro profesional lo dice, sin formularios', async () => {
    structure.read.mockResolvedValue(null);

    await openPlan('ajeno');

    expect(await screen.findByText('Este plan no existe o no es tuyo.')).toBeOnTheScreen();
    expect(screen.queryByTestId('add-day-form')).toBeNull();
  });

  it('mientras carga lo dice, y si no se puede leer dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    structure.read.mockRejectedValueOnce(new AppError('forbidden'));

    await openPlan();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('plan-summary')).toBeOnTheScreen();
    expect(structure.read).toHaveBeenCalledTimes(2);
  });

  it('mientras se lee dice «Cargando el plan…»', async () => {
    structure.read.mockReturnValue(new Promise(() => undefined));

    await openPlan();

    expect(await screen.findByText('Cargando el plan…')).toBeOnTheScreen();
  });
});

describe('estructura de una dieta (T4.8)', () => {
  it('un plan vacío dice que faltan días y deja añadir el primero', async () => {
    await openPlan();

    expect(await screen.findByText(plansTexts.builder.days.empty)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Añadir día' })).toBeOnTheScreen();
  });

  it('enseña los días por orden, el nombre del día o «Día N», y las comidas con su tipo y nombre', async () => {
    // El repositorio ya devuelve los días ordenados por posición (`sortDays`); «Día N» cuenta por el lugar en esa lista (T4.11).
    structure.read.mockResolvedValue(plan([MONDAY, SECOND]));

    await openPlan();

    const monday = await screen.findByTestId('day-d1');
    expect(within(monday).getByText('Lunes')).toBeOnTheScreen();
    expect(within(monday).getByText('Desayuno')).toBeOnTheScreen();
    expect(within(monday).getByText('Pre-entreno · Merienda')).toBeOnTheScreen();
    expect(within(monday).getAllByText('Sin alimentos todavía')).toHaveLength(2);
    const second = screen.getByTestId('day-d2');
    expect(within(second).getByText('Día 2')).toBeOnTheScreen();
    expect(within(second).getByText('Sin comidas todavía.')).toBeOnTheScreen();
  });

  it('añade un día con nombre al plan, vacía el campo y enseña el día nuevo', async () => {
    await openPlan();
    await screen.findByTestId('add-day-form');
    structure.read.mockResolvedValue(plan([MONDAY]));

    await fireEvent.changeText(screen.getByLabelText('Nombre del día (opcional)'), '  Lunes ');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir día' }));

    await waitFor(() => {
      expect(structure.addDay).toHaveBeenCalledWith('p1', { name: 'Lunes' });
    });
    expect(await screen.findByTestId('day-d1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Nombre del día (opcional)')).toHaveDisplayValue('');
  });

  it('un día sin nombre se guarda como null y sale como «Día 1»', async () => {
    await openPlan();
    await screen.findByTestId('add-day-form');
    structure.read.mockResolvedValue(plan([{ ...MONDAY, name: null, meals: [] }]));

    await fireEvent.press(screen.getByRole('button', { name: 'Añadir día' }));

    await waitFor(() => {
      expect(structure.addDay).toHaveBeenCalledWith('p1', { name: null });
    });
    expect(await screen.findByText('Día 1')).toBeOnTheScreen();
  });

  it('un nombre de día de más de 80 caracteres avisa y no guarda', async () => {
    await openPlan();
    await screen.findByTestId('add-day-form');

    await fireEvent.changeText(
      screen.getByLabelText('Nombre del día (opcional)'),
      'a'.repeat(DAY_NAME_MAX_LENGTH + 1),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir día' }));

    expect(
      await screen.findByText('El nombre del día es demasiado largo (máximo 80 caracteres).'),
    ).toBeOnTheScreen();
    expect(structure.addDay).not.toHaveBeenCalled();
  });

  it('si el servidor falla al añadir un día avisa con «Reintentar» y reintenta con lo mismo', async () => {
    structure.addDay.mockRejectedValueOnce(new AppError('network'));
    await openPlan();
    await screen.findByTestId('add-day-form');
    await fireEvent.changeText(screen.getByLabelText('Nombre del día (opcional)'), 'Lunes');

    await fireEvent.press(screen.getByRole('button', { name: 'Añadir día' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByLabelText('Nombre del día (opcional)')).toHaveDisplayValue('Lunes');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(structure.addDay).toHaveBeenCalledTimes(2);
    });
    expect(structure.addDay).toHaveBeenLastCalledWith('p1', { name: 'Lunes' });
  });
});

describe('añadir una comida (T4.8)', () => {
  beforeEach(() => {
    structure.read.mockResolvedValue(plan([MONDAY, SECOND]));
  });

  it('el botón dice a qué día se añade, y abre el formulario solo en ese día', async () => {
    await openPlan();

    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir comida a Lunes' }));

    expect(await screen.findByTestId('add-meal-form-d1')).toBeOnTheScreen();
    expect(screen.queryByTestId('add-meal-form-d2')).toBeNull();
    expect(screen.getByTestId('add-meal-d2')).toBeOnTheScreen();
  });

  it('crea la comida con su tipo y nombre en ese día, cierra el formulario y se vuelve a leer el plan', async () => {
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir comida a Lunes' }));
    structure.read.mockResolvedValue(
      plan([
        {
          ...MONDAY,
          meals: [
            ...MONDAY.meals,
            { id: 'm3', position: 2, mealType: 'dinner', label: null, items: [], updatedAt: STAMP },
          ],
        },
        SECOND,
      ]),
    );

    await fireEvent.press(await screen.findByRole('radio', { name: 'Cena' }));
    await fireEvent.changeText(screen.getByLabelText('Nombre de la comida (opcional)'), ' Ligera ');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir comida a Lunes' }));

    await waitFor(() => {
      expect(structure.addMeal).toHaveBeenCalledWith('d1', { mealType: 'dinner', label: 'Ligera' });
    });
    expect(await screen.findByTestId('meal-m3')).toBeOnTheScreen();
    expect(screen.queryByTestId('add-meal-form-d1')).toBeNull();
  });

  it('el tipo se elige con opciones que dicen cuál está marcada, y el nombre es opcional', async () => {
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir comida a Lunes' }));

    expect(await screen.findByRole('radio', { name: 'Comida' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Comida' }));
    expect(screen.getByRole('radio', { name: 'Comida' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Cena' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir comida a Lunes' }));

    await waitFor(() => {
      expect(structure.addMeal).toHaveBeenCalledWith('d1', { mealType: 'lunch', label: null });
    });
  });

  it('sin elegir el tipo avisa y no guarda', async () => {
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir comida a Lunes' }));

    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir comida a Lunes' }));

    expect(await screen.findByText('Elige el tipo de comida.')).toBeOnTheScreen();
    expect(structure.addMeal).not.toHaveBeenCalled();
  });

  it('«Cancelar» cierra el formulario sin guardar nada', async () => {
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir comida a Lunes' }));

    await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar' }));

    await waitFor(() => {
      expect(screen.queryByTestId('add-meal-form-d1')).toBeNull();
    });
    expect(structure.addMeal).not.toHaveBeenCalled();
  });

  it('si el servidor falla avisa con «Reintentar» y conserva el formulario', async () => {
    structure.addMeal.mockRejectedValueOnce(new AppError('network'));
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir comida a Lunes' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cena' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Añadir comida a Lunes' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('add-meal-form-d1')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(structure.addMeal).toHaveBeenCalledTimes(2);
    });
  });
});

describe('planes que no se editan aquí (T4.8)', () => {
  it('un plan archivado solo se consulta: lo dice y no ofrece añadir nada', async () => {
    structure.read.mockResolvedValue(plan([MONDAY], { status: 'archived' }));

    await openPlan();

    expect(
      await screen.findByText('Este plan está archivado: solo se puede consultar.'),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('day-d1')).toBeOnTheScreen();
    expect(screen.queryByTestId('add-day-form')).toBeNull();
    expect(screen.queryByTestId('add-meal-d1')).toBeNull();
  });

  it('una rutina enseña su propio constructor: días para montar ejercicios, sin objetivo ni comidas de dieta', async () => {
    structure.read.mockResolvedValue(plan([MONDAY_ROUTINE], { kind: 'routine' }));

    await openPlan();

    expect(await screen.findByTestId('plan-summary')).toHaveTextContent('Rutina · Borrador');
    const monday = screen.getByTestId('day-d1');
    expect(within(monday).getByText('Sin ejercicios todavía.')).toBeOnTheScreen();
    expect(
      within(monday).getByRole('button', { name: 'Añadir ejercicio a Lunes' }),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('add-day-form')).toBeOnTheScreen();
    expect(screen.queryByTestId('targets-card')).toBeNull();
    expect(screen.queryByTestId('add-meal-d1')).toBeNull();
  });
});

describe('textos de validación del constructor', () => {
  it('cada código tiene su texto, y no sobra ninguno (el comprobador de claves no ve las compuestas)', () => {
    expect(Object.keys(plansTexts.builder.validation).sort()).toEqual(
      [
        ...STRUCTURE_FORM_ERROR_CODES,
        ...QUANTITY_FORM_ERROR_CODES,
        ...TARGETS_FORM_ERROR_CODES,
        ...ROUTINE_FORM_ERROR_CODES,
      ].sort(),
    );
  });
});
