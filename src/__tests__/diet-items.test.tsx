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
import { foodsRepository } from '@/features/library/data/foods-repository';
import type { Food } from '@/features/library/domain/food';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import { structureRepository } from '@/features/plans/data/structure-repository';
import { NO_TARGETS } from '@/features/plans/domain/diet-targets';
import { itemMacros } from '@/features/plans/domain/nutrition';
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
  },
}));
jest.mock('@/features/library/data/foods-repository', () => ({
  foodsRepository: { search: jest.fn() },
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
const foods = jest.mocked(foodsRepository);
const clients = jest.mocked(clientsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const CONFLICT_TEXT = 'Esto ya ha cambiado. Actualiza e inténtalo de nuevo.';

const CHICKEN: Food = {
  id: 'f1',
  name: 'Pollo a la plancha',
  brand: null,
  kcal: 165,
  proteinG: 31,
  carbsG: 0,
  fatG: 3.6,
  fiberG: null,
  source: 'bedca',
  isOwn: false,
};
const OATS: Food = {
  id: 'f2',
  name: 'Avena',
  brand: 'Marca Sol',
  kcal: 52.4,
  proteinG: 0.3,
  carbsG: 13.8,
  fatG: 0.2,
  fiberG: 2.4,
  source: 'custom',
  isOwn: true,
};

const ITEM_STAMP = '2026-12-04T10:00:00.111111+00:00';
const MEAL_STAMP = '2026-12-04T10:00:00.222222+00:00';
const DAY_STAMP = '2026-12-04T10:00:00.333333+00:00';
/** La marca que deja otro dispositivo al guardar antes (T4.14). */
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

const CHICKEN_ITEM = item({ id: 'i1' });
const RICE_ITEM = item({
  id: 'i2',
  position: 1,
  foodName: 'Arroz',
  quantityG: 80,
  kcal: 104,
  proteinG: 2.1,
  carbsG: 22.4,
  fatG: 0.2,
  fiberG: 0.6,
});

const breakfast = (items: readonly DietItem[]): DietMeal => ({
  id: 'm1',
  position: 0,
  mealType: 'breakfast',
  label: null,
  items,
  updatedAt: MEAL_STAMP,
});
const SNACK: DietMeal = {
  id: 'm2',
  position: 1,
  mealType: 'snack',
  label: null,
  items: [],
  updatedAt: MEAL_STAMP,
};

function plan(
  meals: readonly DietMeal[],
  status: PlanStructure['plan']['status'] = 'draft',
): PlanStructure {
  const day: PlanDay = {
    id: 'd1',
    position: 0,
    name: 'Lunes',
    meals,
    weekdays: [],
    exercises: [],
    updatedAt: DAY_STAMP,
  };
  return {
    plan: {
      id: 'p1',
      kind: 'diet',
      name: 'Definición',
      status,
      clientId: 'cli-1',
      updatedAt: '2026-12-04T10:00:00Z',
    },
    targets: NO_TARGETS,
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

/** Abre el selector desde el botón «Añadir alimento» de la comida de la mañana. */
async function openPicker() {
  await openPlan();
  await fireEvent.press(await screen.findByRole('button', { name: 'Añadir alimento a Desayuno' }));
}

/** Elige un alimento del selector y llega al paso de la cantidad. */
async function pick(foodId: string) {
  await fireEvent.press(await screen.findByTestId(`food-${foodId}`));
  await screen.findByTestId('picked-food');
}

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  structure.read.mockReset().mockResolvedValue(plan([breakfast([]), SNACK]));
  structure.addItem.mockReset().mockResolvedValue(undefined);
  structure.updateItemQuantity.mockReset().mockResolvedValue(undefined);
  structure.removeItem.mockReset().mockResolvedValue(undefined);
  foods.search.mockReset().mockResolvedValue([CHICKEN, OATS]);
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

describe('alimentos y totales en el plan (T4.9)', () => {
  it('cada comida enseña sus alimentos con la cantidad y las kcal, y su total (lo que copió la base de datos)', async () => {
    structure.read.mockResolvedValue(plan([breakfast([RICE_ITEM, CHICKEN_ITEM]), SNACK]));

    await openPlan();

    const meal = await screen.findByTestId('meal-m1');
    // Por orden de posición, aunque lleguen al revés; las kcal sin decimales (247,5 → 248) y la cantidad con coma.
    expect(within(meal).getByTestId('item-i1')).toHaveTextContent('Pollo a la plancha', {
      exact: false,
    });
    expect(within(meal).getByTestId('item-i1')).toHaveTextContent('150 g · 248 kcal', {
      exact: false,
    });
    expect(within(meal).getByTestId('item-i2')).toHaveTextContent('80 g · 104 kcal', {
      exact: false,
    });
    expect(within(meal).getByTestId('meal-total-m1')).toHaveTextContent(
      'Total de la comida: 352 kcal · Proteínas 48,6 g · Carbohidratos 22,4 g · Grasas 5,6 g',
      { exact: false },
    );
    // Al pollo le falta la fibra: el total dice que está incompleto en vez de contar un 0.
    expect(within(meal).getByTestId('meal-total-m1')).toHaveTextContent(
      'Fibra: 0,6 g (incompleta: a algún alimento le falta el dato)',
      { exact: false },
    );
    // Una comida sin alimentos no enseña total.
    expect(within(screen.getByTestId('meal-m2')).queryByTestId('meal-total-m2')).toBeNull();
    expect(
      within(screen.getByTestId('meal-m2')).getByText('Sin alimentos todavía'),
    ).toBeOnTheScreen();
  });

  it('el total del día suma los alimentos de TODAS sus comidas', async () => {
    const lunch: DietMeal = {
      id: 'm2',
      position: 1,
      mealType: 'lunch',
      label: null,
      updatedAt: MEAL_STAMP,
      items: [
        item({
          id: 'i3',
          foodName: 'Lentejas',
          kcal: 300.25,
          proteinG: 20.1,
          carbsG: 40,
          fatG: 2,
          fiberG: 8,
        }),
      ],
    };
    structure.read.mockResolvedValue(plan([breakfast([CHICKEN_ITEM]), lunch]));

    await openPlan();

    // 247,5 + 300,25 = 547,75 kcal → 548; 46,5 + 20,1 = 66,6 g; 0 + 40; 5,4 + 2 = 7,4. Sin fibra en el pollo → incompleta.
    expect(await screen.findByTestId('day-total-d1')).toHaveTextContent(
      'Total del día: 548 kcal · Proteínas 66,6 g · Carbohidratos 40 g · Grasas 7,4 g',
      { exact: false },
    );
    expect(screen.getByTestId('day-total-d1')).toHaveTextContent('Fibra: 8 g (incompleta', {
      exact: false,
    });
  });

  it('sin fibra en ningún alimento dice «sin datos», que no es lo mismo que 0', async () => {
    structure.read.mockResolvedValue(plan([breakfast([CHICKEN_ITEM]), SNACK]));

    await openPlan();

    expect(await screen.findByTestId('meal-total-m1')).toHaveTextContent('Fibra: sin datos', {
      exact: false,
    });
  });

  it('un día sin ningún alimento no enseña total', async () => {
    await openPlan();

    await screen.findByTestId('day-d1');
    expect(screen.queryByTestId('day-total-d1')).toBeNull();
  });

  it('«Añadir alimento» dice a qué comida y abre el selector de esa comida', async () => {
    await openPicker();

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/p1/add-food');
    });
    expect(screen).toHaveSearchParams({ id: 'p1', meal: 'm1' });
    expect(await screen.findByText('Elige un alimento')).toBeOnTheScreen();
    const row = await screen.findByTestId('food-f1');
    expect(row.props.accessibilityHint).toBe('Toca para elegir este alimento.');
    // Una fila de un alimento propio lo dice; la del catálogo, no.
    expect(screen.getByTestId('food-f2').props.accessibilityLabel).toContain('Alimento propio.');
    expect(row.props.accessibilityLabel).not.toContain('Alimento propio.');
  });

  it('un plan archivado solo se lee: enseña los alimentos y el total, sin añadir, cambiar ni quitar', async () => {
    structure.read.mockResolvedValue(plan([breakfast([CHICKEN_ITEM]), SNACK], 'archived'));

    await openPlan();

    expect(await screen.findByTestId('item-i1')).toBeOnTheScreen();
    expect(screen.getByTestId('meal-total-m1')).toBeOnTheScreen();
    expect(screen.queryByTestId('add-item-m1')).toBeNull();
    expect(screen.queryByTestId('change-item-i1')).toBeNull();
    expect(screen.queryByTestId('remove-item-i1')).toBeNull();
  });
});

describe('añadir un alimento a una comida (T4.9)', () => {
  it('elegir el alimento enseña su nombre, sus macros por 100 g y los de 100 g (la cantidad por defecto)', async () => {
    await openPicker();

    await pick('f2');

    expect(within(screen.getByTestId('picked-food')).getByText('Avena')).toBeOnTheScreen();
    expect(within(screen.getByTestId('picked-food')).getByText('Marca Sol')).toBeOnTheScreen();
    expect(screen.getByText(/^Por 100 g: 52 kcal · Proteínas 0,3 g/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Cantidad (g)')).toHaveDisplayValue('100');
    expect(screen.getByTestId('item-preview')).toHaveTextContent(
      '100 g: 52 kcal · Proteínas 0,3 g · Carbohidratos 13,8 g · Grasas 0,2 g',
      { exact: false },
    );
  });

  it('los macros se actualizan MIENTRAS se escribe y son los que calcula el trigger (itemMacros)', async () => {
    await openPicker();
    await pick('f1');

    await fireEvent.changeText(screen.getByLabelText('Cantidad (g)'), '150');

    // 165 · 150 / 100 = 247,5 → 248 kcal; 31 · 1,5 = 46,5; 3,6 · 1,5 = 5,4. Sin fibra en el alimento: «sin datos».
    expect(screen.getByTestId('item-preview')).toHaveTextContent(
      '150 g: 248 kcal · Proteínas 46,5 g · Carbohidratos 0 g · Grasas 5,4 g',
      { exact: false },
    );
    expect(screen.getByTestId('item-preview')).toHaveTextContent('Fibra: sin datos', {
      exact: false,
    });
    expect(itemMacros(CHICKEN, 150)).toMatchObject({ kcal: 247.5, proteinG: 46.5, fatG: 5.4 });

    // La coma decimal vale y la cantidad se redondea a la centésima como la columna: 33,333 → 33,33 g.
    await fireEvent.changeText(screen.getByLabelText('Cantidad (g)'), '33,333');
    expect(screen.getByTestId('item-preview')).toHaveTextContent('33,33 g: 55 kcal', {
      exact: false,
    });
  });

  it('con una cantidad no válida no enseña macros', async () => {
    await openPicker();
    await pick('f1');

    await fireEvent.changeText(screen.getByLabelText('Cantidad (g)'), '5001');

    expect(screen.queryByTestId('item-preview')).toBeNull();
  });

  it('guarda alimento y cantidad en la comida, vuelve al plan y los totales salen de lo que se vuelve a leer', async () => {
    await openPicker();
    await pick('f1');
    structure.read.mockResolvedValue(plan([breakfast([CHICKEN_ITEM]), SNACK]));

    await fireEvent.changeText(screen.getByLabelText('Cantidad (g)'), '150');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Añadir Pollo a la plancha a la comida' }),
    );

    await waitFor(() => {
      expect(structure.addItem).toHaveBeenCalledWith('m1', { foodId: 'f1', quantityG: 150 });
    });
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/p1');
    });
    // Los macros que se ven ahora son los de la base de datos, no los de la vista previa.
    expect(await screen.findByTestId('meal-total-m1')).toHaveTextContent(
      'Total de la comida: 248 kcal · Proteínas 46,5 g',
      { exact: false },
    );
    expect(structure.addItem).toHaveBeenCalledTimes(1);
  });

  it('la cantidad con coma se guarda como número (72,5 → 72.5)', async () => {
    await openPicker();
    await pick('f2');

    await fireEvent.changeText(screen.getByLabelText('Cantidad (g)'), '72,5');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir Avena a la comida' }));

    await waitFor(() => {
      expect(structure.addItem).toHaveBeenCalledWith('m1', { foodId: 'f2', quantityG: 72.5 });
    });
  });

  it.each([
    ['', 'Escribe la cantidad en gramos.'],
    ['abc', 'Escribe un número, por ejemplo 150 o 72,5.'],
    ['0', 'La cantidad debe estar entre 0,01 y 5000 g.'],
    ['5001', 'La cantidad debe estar entre 0,01 y 5000 g.'],
  ])('la cantidad «%s» avisa y no guarda', async (quantity, message) => {
    await openPicker();
    await pick('f2');

    await fireEvent.changeText(screen.getByLabelText('Cantidad (g)'), quantity);
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir Avena a la comida' }));

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(structure.addItem).not.toHaveBeenCalled();
  });

  it('«Elegir otro alimento» vuelve al selector sin guardar nada', async () => {
    await openPicker();
    await pick('f2');

    await fireEvent.press(screen.getByRole('button', { name: 'Elegir otro alimento' }));

    expect(await screen.findByText('Elige un alimento')).toBeOnTheScreen();
    expect(screen.queryByTestId('picked-food')).toBeNull();
    expect(structure.addItem).not.toHaveBeenCalled();
  });

  it('si el servidor falla avisa con «Reintentar», se queda en la cantidad y reintenta con lo mismo', async () => {
    structure.addItem.mockRejectedValueOnce(new AppError('network'));
    await openPicker();
    await pick('f2');
    await fireEvent.changeText(screen.getByLabelText('Cantidad (g)'), '40');

    await fireEvent.press(screen.getByRole('button', { name: 'Añadir Avena a la comida' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen).toHavePathname('/professional/plan/p1/add-food');
    expect(screen.getByLabelText('Cantidad (g)')).toHaveDisplayValue('40');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(structure.addItem).toHaveBeenCalledTimes(2);
    });
    expect(structure.addItem).toHaveBeenLastCalledWith('m1', { foodId: 'f2', quantityG: 40 });
  });
});

describe('cambiar la cantidad y quitar un alimento (T4.9)', () => {
  beforeEach(() => {
    structure.read.mockResolvedValue(plan([breakfast([CHICKEN_ITEM, RICE_ITEM]), SNACK]));
  });

  it('«Cambiar cantidad» abre el campo con la cantidad actual y guarda la nueva en ese alimento', async () => {
    await openPlan();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Cambiar la cantidad de Pollo a la plancha' }),
    );

    const field = within(screen.getByTestId('edit-item-i1')).getByLabelText('Cantidad (g)');
    expect(field).toHaveDisplayValue('150');
    structure.read.mockResolvedValue(
      plan([breakfast([{ ...CHICKEN_ITEM, quantityG: 200, kcal: 330 }, RICE_ITEM]), SNACK]),
    );
    await fireEvent.changeText(field, '200');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar la cantidad de Pollo a la plancha' }),
    );

    await waitFor(() => {
      expect(structure.updateItemQuantity).toHaveBeenCalledWith('i1', 200, ITEM_STAMP);
    });
    // Se cierra el formulario y se ven los macros nuevos que devuelve la base de datos.
    expect(await screen.findByText('200 g · 330 kcal')).toBeOnTheScreen();
    expect(screen.queryByTestId('edit-item-i1')).toBeNull();
    // Solo se tocó ese alimento.
    expect(structure.updateItemQuantity).toHaveBeenCalledTimes(1);
  });

  it('una cantidad no válida avisa y no guarda; «Cancelar» cierra sin guardar', async () => {
    await openPlan();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Cambiar la cantidad de Pollo a la plancha' }),
    );

    await fireEvent.changeText(
      within(screen.getByTestId('edit-item-i1')).getByLabelText('Cantidad (g)'),
      '9999',
    );
    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar la cantidad de Pollo a la plancha' }),
    );

    expect(
      await screen.findByText('La cantidad debe estar entre 0,01 y 5000 g.'),
    ).toBeOnTheScreen();
    expect(structure.updateItemQuantity).not.toHaveBeenCalled();
    await fireEvent.press(
      within(screen.getByTestId('edit-item-i1')).getByRole('button', { name: 'Cancelar' }),
    );
    await waitFor(() => {
      expect(screen.queryByTestId('edit-item-i1')).toBeNull();
    });
  });

  it('si falla al guardar la cantidad avisa con «Reintentar» y conserva el formulario', async () => {
    structure.updateItemQuantity.mockRejectedValueOnce(new AppError('network'));
    await openPlan();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Cambiar la cantidad de Pollo a la plancha' }),
    );
    await fireEvent.changeText(
      within(screen.getByTestId('edit-item-i1')).getByLabelText('Cantidad (g)'),
      '180',
    );

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar la cantidad de Pollo a la plancha' }),
    );

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('edit-item-i1')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.updateItemQuantity).toHaveBeenCalledTimes(2);
    });
    expect(structure.updateItemQuantity).toHaveBeenLastCalledWith('i1', 180, ITEM_STAMP);
  });

  it('si otro cambió el alimento antes (conflict) avisa sin «Reintentar», cierra el formulario y enseña lo que hay ahora; editar de nuevo manda la marca nueva', async () => {
    structure.updateItemQuantity.mockRejectedValueOnce(new AppError('conflict'));
    structure.read
      .mockResolvedValueOnce(plan([breakfast([CHICKEN_ITEM, RICE_ITEM]), SNACK]))
      .mockResolvedValue(
        plan([
          breakfast([
            { ...CHICKEN_ITEM, quantityG: 300, kcal: 495, updatedAt: NEWER_STAMP },
            RICE_ITEM,
          ]),
          SNACK,
        ]),
      );
    await openPlan();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Cambiar la cantidad de Pollo a la plancha' }),
    );
    await fireEvent.changeText(
      within(screen.getByTestId('edit-item-i1')).getByLabelText('Cantidad (g)'),
      '180',
    );

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar la cantidad de Pollo a la plancha' }),
    );

    expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    // Sin «Reintentar»: repetir lo mismo con la marca vieja volvería a chocar.
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    // El formulario se cierra y se ve lo que guardó el otro (300 g), no lo que se estaba escribiendo.
    expect(await screen.findByText('300 g · 495 kcal')).toBeOnTheScreen();
    expect(screen.queryByTestId('edit-item-i1')).toBeNull();
    expect(structure.updateItemQuantity).toHaveBeenCalledTimes(1);

    // Editar de nuevo parte de lo que hay ahora y manda la marca nueva.
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Cambiar la cantidad de Pollo a la plancha' }),
    );
    expect(
      within(screen.getByTestId('edit-item-i1')).getByLabelText('Cantidad (g)'),
    ).toHaveDisplayValue('300');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar la cantidad de Pollo a la plancha' }),
    );
    await waitFor(() => {
      expect(structure.updateItemQuantity).toHaveBeenLastCalledWith('i1', 300, NEWER_STAMP);
    });
  });

  it('«Quitar» borra ese alimento y los totales se recalculan con lo que queda', async () => {
    await openPlan();
    await screen.findByTestId('item-i1');
    structure.read.mockResolvedValue(plan([breakfast([RICE_ITEM]), SNACK]));

    await fireEvent.press(
      screen.getByRole('button', { name: 'Quitar Pollo a la plancha de la comida' }),
    );

    await waitFor(() => {
      expect(structure.removeItem).toHaveBeenCalledWith('i1');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('item-i1')).toBeNull();
    });
    expect(screen.getByTestId('item-i2')).toBeOnTheScreen();
    expect(screen.getByTestId('meal-total-m1')).toHaveTextContent('Total de la comida: 104 kcal', {
      exact: false,
    });
    expect(structure.removeItem).toHaveBeenCalledTimes(1);
  });

  it('si falla al quitar avisa con «Reintentar» y el alimento sigue ahí', async () => {
    structure.removeItem.mockRejectedValueOnce(new AppError('network'));
    await openPlan();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Quitar Pollo a la plancha de la comida' }),
    );

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('item-i1')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(structure.removeItem).toHaveBeenCalledTimes(2);
    });
    expect(structure.removeItem).toHaveBeenLastCalledWith('i1');
  });

  it('un alimento que se borró del catálogo solo se puede quitar: su cantidad no se cambia', async () => {
    structure.read.mockResolvedValue(
      plan([breakfast([item({ id: 'i9', foodId: null, foodName: 'Pan antiguo' })]), SNACK]),
    );

    await openPlan();

    expect(await screen.findByTestId('item-i9')).toHaveTextContent('Pan antiguo', { exact: false });
    expect(screen.queryByTestId('change-item-i9')).toBeNull();
    expect(screen.getByTestId('remove-item-i9')).toBeOnTheScreen();
  });
});
