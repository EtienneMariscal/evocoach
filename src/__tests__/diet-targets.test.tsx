import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import { structureRepository } from '@/features/plans/data/structure-repository';
import { NO_TARGETS, type DietTargets } from '@/features/plans/domain/diet-targets';
import type {
  DietItem,
  DietMeal,
  PlanDay,
  PlanStructure,
} from '@/features/plans/domain/plan-structure';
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
    updateTargets: jest.fn(),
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
const CONFLICT_TEXT = 'Esto ya ha cambiado. Actualiza e inténtalo de nuevo.';

const ITEM_STAMP = '2026-12-04T10:00:00.111111+00:00';
const MEAL_STAMP = '2026-12-04T10:00:00.222222+00:00';
const DAY_STAMP = '2026-12-04T10:00:00.333333+00:00';
/** La marca del plan al leerlo, y la que deja otro dispositivo al guardar antes (T4.14). */
const PLAN_STAMP = '2026-12-04T09:00:00.555555+00:00';
const NEWER_STAMP = '2026-12-04T10:05:00.444444+00:00';

const item = (overrides: Partial<DietItem> & Pick<DietItem, 'id'>): DietItem => ({
  position: 0,
  foodId: 'f1',
  foodName: 'Pollo a la plancha',
  quantityG: 150,
  kcal: 247.5,
  proteinG: 46.5,
  carbsG: 0,
  fatG: 5.4,
  fiberG: null,
  updatedAt: ITEM_STAMP,
  ...overrides,
});

/** El día suma 351,5 kcal · 48,6 g de proteínas · 22,4 g de carbohidratos · 5,6 g de grasas. */
const ITEMS: readonly DietItem[] = [
  item({ id: 'i1' }),
  item({
    id: 'i2',
    position: 1,
    foodName: 'Arroz',
    quantityG: 80,
    kcal: 104,
    proteinG: 2.1,
    carbsG: 22.4,
    fatG: 0.2,
    fiberG: 0.6,
  }),
];

const meal = (items: readonly DietItem[]): DietMeal => ({
  id: 'm1',
  position: 0,
  mealType: 'breakfast',
  label: null,
  items,
  updatedAt: MEAL_STAMP,
});

type Options = {
  items?: readonly DietItem[];
  targets?: DietTargets;
  status?: PlanStructure['plan']['status'];
  kind?: PlanStructure['plan']['kind'];
  updatedAt?: string;
};

function plan({
  items = ITEMS,
  targets = NO_TARGETS,
  status = 'draft',
  kind = 'diet',
  updatedAt = PLAN_STAMP,
}: Options = {}): PlanStructure {
  const day: PlanDay = {
    id: 'd1',
    position: 0,
    name: 'Lunes',
    meals: [meal(items)],
    weekdays: [],
    exercises: [],
    updatedAt: DAY_STAMP,
  };
  return {
    plan: {
      id: 'p1',
      kind,
      name: 'Definición',
      status,
      clientId: 'cli-1',
      updatedAt,
    },
    targets,
    days: [day],
  };
}

async function openPlan() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  await testRouter.navigate('/professional/plan/p1');
}

/** Abre el formulario de objetivos. */
async function openForm() {
  await openPlan();
  await fireEvent.press(await screen.findByTestId('targets-edit'));
  await screen.findByTestId('targets-form');
}

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  structure.read.mockReset().mockResolvedValue(plan());
  structure.updateTargets.mockReset().mockResolvedValue(undefined);
  clients.list.mockReset().mockResolvedValue([]);
  clients.get.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('objetivos del plan (T4.10)', () => {
  it('sin objetivos lo dice y ofrece fijarlos; los días no avisan de nada', async () => {
    await openPlan();

    expect(await screen.findByRole('header', { name: 'Objetivo diario' })).toBeOnTheScreen();
    expect(screen.getByTestId('targets-none')).toHaveTextContent(
      'Sin objetivo fijado. Fíjalo y la app avisará cuando un día se aparte de él.',
    );
    expect(screen.getByRole('button', { name: 'Fijar objetivo' })).toBeOnTheScreen();
    // El día tiene alimentos, pero sin objetivo no hay con qué compararlo.
    expect(screen.getByTestId('day-total-d1')).toBeOnTheScreen();
    expect(screen.queryByTestId('day-target-d1')).toBeNull();
  });

  it('con objetivos enseña solo los fijados, con su unidad, y cambia el botón a «Cambiar objetivo»', async () => {
    structure.read.mockResolvedValue(
      plan({ targets: { kcal: 2000, proteinG: 150.5, carbsG: null, fatG: 60 } }),
    );

    await openPlan();

    expect(await screen.findByTestId('targets-value-kcal')).toHaveTextContent(
      'Calorías: 2000 kcal',
    );
    expect(screen.getByTestId('targets-value-proteinG')).toHaveTextContent('Proteínas: 150,5 g');
    expect(screen.getByTestId('targets-value-fatG')).toHaveTextContent('Grasas: 60 g');
    expect(screen.queryByTestId('targets-value-carbsG')).toBeNull();
    expect(screen.queryByTestId('targets-none')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cambiar objetivo' })).toBeOnTheScreen();
  });

  it('una rutina no tiene objetivos de dieta', async () => {
    structure.read.mockResolvedValue(plan({ kind: 'routine' }));

    await openPlan();

    await screen.findByTestId('plan-summary');
    expect(screen.queryByTestId('targets-card')).toBeNull();
  });

  it('un plan archivado enseña sus objetivos sin poder cambiarlos', async () => {
    structure.read.mockResolvedValue(
      plan({ status: 'archived', targets: { ...NO_TARGETS, kcal: 2000 } }),
    );

    await openPlan();

    expect(await screen.findByTestId('targets-value-kcal')).toBeOnTheScreen();
    expect(screen.queryByTestId('targets-edit')).toBeNull();
  });

  it('un plan archivado sin objetivos dice que no tiene, sin ofrecer fijarlos', async () => {
    structure.read.mockResolvedValue(plan({ status: 'archived' }));

    await openPlan();

    expect(await screen.findByTestId('targets-none')).toHaveTextContent(
      'Este plan no tiene objetivo.',
    );
    expect(screen.queryByTestId('targets-edit')).toBeNull();
  });
});

describe('avisos del día frente al objetivo (T4.10)', () => {
  it('avisa de cada métrica que se aparta más de ±5 %, con la flecha, el texto y las cifras', async () => {
    structure.read.mockResolvedValue(
      // El día suma 351,5 kcal (dentro de 350 ± 17,5), 48,6 g de proteínas (sobre 40) y 22,4 g de carbohidratos (bajo 40).
      plan({ targets: { kcal: 350, proteinG: 40, carbsG: 40, fatG: null } }),
    );

    await openPlan();

    const notice = await screen.findByTestId('day-target-d1');
    expect(within(notice).getByTestId('day-target-d1-proteinG')).toHaveTextContent(
      'Proteínas: 8,6 g por encima del objetivo (48,6 de 40 g)',
      { exact: false },
    );
    expect(within(notice).getByTestId('day-target-d1-carbsG')).toHaveTextContent(
      'Carbohidratos: 17,6 g por debajo del objetivo (22,4 de 40 g)',
      { exact: false },
    );
    // Las que están dentro, o no tienen objetivo, no avisan.
    expect(within(notice).queryByTestId('day-target-d1-kcal')).toBeNull();
    expect(within(notice).queryByTestId('day-target-d1-fatG')).toBeNull();
    expect(within(notice).queryByTestId('day-target-d1-ok')).toBeNull();
  });

  it('el estado no va solo por color: cada aviso lleva su flecha, y el lector de pantalla lee el texto, no el símbolo', async () => {
    structure.read.mockResolvedValue(
      plan({ targets: { kcal: null, proteinG: 40, carbsG: 40, fatG: null } }),
    );

    await openPlan();

    await screen.findByTestId('day-target-d1');
    // Las flechas están (▲ pasarse, ▼ quedarse corto) pero ocultas al lector de pantalla.
    expect(screen.getByText('▲', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText('▼', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByText('▲')).toBeNull();
    expect(screen.queryByText('▼')).toBeNull();
    // Y el aviso se anuncia cuando cambia (al añadir o quitar alimentos).
    expect(screen.getByTestId('day-target-d1').props.accessibilityLiveRegion).toBe('polite');
  });

  it('si ninguna métrica se aparta dice «Dentro del objetivo», con su ✓', async () => {
    structure.read.mockResolvedValue(
      plan({ targets: { kcal: 350, proteinG: 48.6, carbsG: 22.4, fatG: 5.6 } }),
    );

    await openPlan();

    // Dentro del contenedor, la marca ✓ va delante del texto (oculta al lector de pantalla).
    expect(await screen.findByTestId('day-target-d1-ok')).toHaveTextContent(
      'Dentro del objetivo (±5 %)',
      { exact: false },
    );
    expect(screen.getByText('✓', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByText('✓')).toBeNull();
    expect(screen.getByText('Dentro del objetivo (±5 %)')).toBeOnTheScreen();
  });

  it('un día sin alimentos no avisa: no tiene qué comparar', async () => {
    structure.read.mockResolvedValue(plan({ items: [], targets: { ...NO_TARGETS, kcal: 2000 } }));

    await openPlan();

    await screen.findByTestId('day-d1');
    expect(screen.queryByTestId('day-target-d1')).toBeNull();
  });

  it('en un plan archivado el aviso también se ve (es información, no una acción)', async () => {
    structure.read.mockResolvedValue(
      plan({ status: 'archived', targets: { ...NO_TARGETS, kcal: 2000 } }),
    );

    await openPlan();

    expect(await screen.findByTestId('day-target-d1-kcal')).toHaveTextContent(
      'Calorías: 1649 kcal por debajo del objetivo (352 de 2000 kcal)',
      { exact: false },
    );
  });
});

describe('fijar y cambiar los objetivos (T4.10)', () => {
  it('guarda los campos escritos con coma o punto (los vacíos, null) y vuelve a la tarjeta con el valor nuevo', async () => {
    await openForm();
    structure.updateTargets.mockImplementation(() => {
      structure.read.mockResolvedValue(
        plan({ targets: { kcal: 2000, proteinG: 150.5, carbsG: null, fatG: null } }),
      );
      return Promise.resolve();
    });

    await fireEvent.changeText(screen.getByLabelText('Calorías (kcal)'), '2000');
    await fireEvent.changeText(screen.getByLabelText('Proteínas (g)'), '150,5');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar objetivo' }));

    await waitFor(() => {
      expect(structure.updateTargets).toHaveBeenCalledWith(
        'p1',
        { kcal: 2000, proteinG: 150.5, carbsG: null, fatG: null },
        PLAN_STAMP,
      );
    });
    expect(await screen.findByTestId('targets-value-kcal')).toHaveTextContent(
      'Calorías: 2000 kcal',
    );
    expect(screen.queryByTestId('targets-form')).toBeNull();
    // El día ya se compara con el objetivo nuevo (351,5 kcal frente a 2000).
    expect(await screen.findByTestId('day-target-d1-kcal')).toBeOnTheScreen();
  });

  it('al cambiar, el formulario trae lo guardado (con coma) y un campo vaciado quita ese objetivo', async () => {
    structure.read.mockResolvedValue(
      plan({ targets: { kcal: 2000, proteinG: 150.5, carbsG: null, fatG: 60 } }),
    );
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: 'Cambiar objetivo' }));

    expect(screen.getByLabelText('Calorías (kcal)')).toHaveDisplayValue('2000');
    expect(screen.getByLabelText('Proteínas (g)')).toHaveDisplayValue('150,5');
    expect(screen.getByLabelText('Carbohidratos (g)')).toHaveDisplayValue('');
    expect(screen.getByLabelText('Grasas (g)')).toHaveDisplayValue('60');

    await fireEvent.changeText(screen.getByLabelText('Grasas (g)'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar objetivo' }));

    await waitFor(() => {
      expect(structure.updateTargets).toHaveBeenCalledWith(
        'p1',
        { kcal: 2000, proteinG: 150.5, carbsG: null, fatG: null },
        PLAN_STAMP,
      );
    });
  });

  it('todo vacío quita los objetivos (se guarda como «sin objetivos»)', async () => {
    await openForm();

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar objetivo' }));

    await waitFor(() => {
      expect(structure.updateTargets).toHaveBeenCalledWith('p1', NO_TARGETS, PLAN_STAMP);
    });
  });

  it.each([
    ['Calorías (kcal)', '10001', 'Las calorías deben estar entre 0 y 10.000 kcal.'],
    ['Proteínas (g)', '1001', 'Los gramos deben estar entre 0 y 1000 g.'],
    ['Grasas (g)', 'mucho', 'Escribe un número, por ejemplo 150 o 72,5.'],
  ])('«%s» con «%s» no guarda y explica el error junto al campo', async (label, typed, error) => {
    await openForm();

    await fireEvent.changeText(screen.getByLabelText(label), typed);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar objetivo' }));

    expect(await screen.findByText(error)).toBeOnTheScreen();
    expect(structure.updateTargets).not.toHaveBeenCalled();
    expect(screen.getByTestId('targets-form')).toBeOnTheScreen();
  });

  it('cancelar cierra el formulario sin escribir nada', async () => {
    await openForm();
    await fireEvent.changeText(screen.getByLabelText('Calorías (kcal)'), '2000');

    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByTestId('targets-form')).toBeNull();
    expect(screen.getByTestId('targets-none')).toBeOnTheScreen();
    expect(structure.updateTargets).not.toHaveBeenCalled();
  });

  it('si el servidor falla avisa con «Reintentar», conserva el formulario y reintenta con lo mismo', async () => {
    structure.updateTargets.mockRejectedValueOnce(new AppError('network'));
    await openForm();
    await fireEvent.changeText(screen.getByLabelText('Calorías (kcal)'), '1800');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar objetivo' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('targets-form')).toBeOnTheScreen();
    expect(screen.getByLabelText('Calorías (kcal)')).toHaveDisplayValue('1800');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(structure.updateTargets).toHaveBeenCalledTimes(2);
    });
    expect(structure.updateTargets).toHaveBeenLastCalledWith(
      'p1',
      { ...NO_TARGETS, kcal: 1800 },
      PLAN_STAMP,
    );
  });

  it('si otro cambió los objetivos antes (conflict) avisa sin «Reintentar», cierra el formulario y enseña lo de ahora; editar de nuevo manda la marca nueva del PLAN', async () => {
    structure.updateTargets.mockRejectedValueOnce(new AppError('conflict'));
    structure.read.mockResolvedValueOnce(plan()).mockResolvedValue(
      plan({
        targets: { ...NO_TARGETS, kcal: 2500 },
        updatedAt: NEWER_STAMP,
      }),
    );
    await openForm();
    await fireEvent.changeText(screen.getByLabelText('Calorías (kcal)'), '1800');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar objetivo' }));

    expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    // Se cierra el formulario y se ve lo que fijó el otro (2500), no lo que se estaba escribiendo (1800).
    expect(await screen.findByTestId('targets-value-kcal')).toHaveTextContent(
      'Calorías: 2500 kcal',
    );
    expect(screen.queryByTestId('targets-form')).toBeNull();
    expect(structure.updateTargets).toHaveBeenCalledTimes(1);

    // Editar de nuevo parte de lo de ahora y manda la marca nueva del plan.
    await fireEvent.press(screen.getByTestId('targets-edit'));
    expect(await screen.findByLabelText('Calorías (kcal)')).toHaveDisplayValue('2500');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar objetivo' }));
    await waitFor(() => {
      expect(structure.updateTargets).toHaveBeenLastCalledWith(
        'p1',
        { ...NO_TARGETS, kcal: 2500 },
        NEWER_STAMP,
      );
    });
  });
});
