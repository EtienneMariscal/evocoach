import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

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
import { NO_TARGETS } from '@/features/plans/domain/diet-targets';
import {
  DAY_NAME_MAX_LENGTH,
  type DietItem,
  type DietMeal,
  type PlanDay,
  type PlanStructure,
} from '@/features/plans/domain/plan-structure';
import { renderApp } from '@/testing/render-app';
import { flat, mockNativeSettings, themeFor } from '@/ui/test-utils';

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
    reorderDays: jest.fn(),
    reorderMeals: jest.fn(),
    duplicateDay: jest.fn(),
    duplicateMeal: jest.fn(),
    deleteDay: jest.fn(),
    deleteMeal: jest.fn(),
    updateDay: jest.fn(),
    updateMeal: jest.fn(),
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
/** La marca que deja otro dispositivo al guardar antes (T4.14). */
const NEWER_STAMP = '2026-12-04T10:05:00.444444+00:00';

const ITEM: DietItem = {
  id: 'i1',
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
};

const M1: DietMeal = {
  id: 'm1',
  position: 0,
  mealType: 'breakfast',
  label: null,
  items: [ITEM],
  updatedAt: MEAL_STAMP,
};
const M2: DietMeal = {
  id: 'm2',
  position: 1,
  mealType: 'snack',
  label: 'Pre-entreno',
  items: [],
  updatedAt: MEAL_STAMP,
};
const M3: DietMeal = {
  id: 'm3',
  position: 0,
  mealType: 'lunch',
  label: null,
  items: [],
  updatedAt: MEAL_STAMP,
};

/** Lunes (dos comidas, una con alimento), un día sin nombre ni comidas, y Miércoles (una sola comida). */
const D1: PlanDay = {
  id: 'd1',
  position: 0,
  name: 'Lunes',
  meals: [M1, M2],
  weekdays: [],
  exercises: [],
  updatedAt: DAY_STAMP,
};
const D2: PlanDay = {
  id: 'd2',
  position: 1,
  name: null,
  meals: [],
  weekdays: [],
  exercises: [],
  updatedAt: DAY_STAMP,
};
const D3: PlanDay = {
  id: 'd3',
  position: 2,
  name: 'Miércoles',
  meals: [M3],
  weekdays: [],
  exercises: [],
  updatedAt: DAY_STAMP,
};

function plan(
  days: readonly PlanDay[] = [D1, D2, D3],
  status: PlanStructure['plan']['status'] = 'draft',
): PlanStructure {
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
    days,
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

/** Abre el plan y las opciones de un día o de una comida (por el `testID` de su botón «Opciones»). */
async function openOptions(optionsTestId: string) {
  await openPlan();
  await fireEvent.press(await screen.findByTestId(optionsTestId));
}

/** Abre las opciones de un día o de una comida con el plan YA abierto (`openOptions` abre el plan primero). */
async function openOptionsOf(optionsTestId: string) {
  await fireEvent.press(await screen.findByTestId(optionsTestId));
}

/** Los ids de los días, tal como están en pantalla. */
const dayOrder = () => screen.getAllByTestId(/^day-d\d$/).map((node) => String(node.props.testID));
const mealOrder = (dayId: string) =>
  within(screen.getByTestId(`day-${dayId}`))
    .getAllByTestId(/^meal-m\d$/)
    .map((node) => String(node.props.testID));

/** Los botones que `Alert.alert` recibió en su última llamada. */
function alertButtons(alert: jest.SpyInstance) {
  const buttons = alert.mock.calls.at(-1)?.[2];
  if (!Array.isArray(buttons)) {
    throw new Error('No se abrió ninguna confirmación.');
  }
  return buttons as { text: string; style?: string; onPress?: () => void }[];
}

async function confirmDelete(alert: jest.SpyInstance) {
  await act(async () => {
    alertButtons(alert)
      .find((button) => button.style === 'destructive')
      ?.onPress?.();
  });
}

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  structure.read.mockReset().mockResolvedValue(plan());
  for (const write of [
    structure.reorderDays,
    structure.reorderMeals,
    structure.duplicateDay,
    structure.duplicateMeal,
    structure.deleteDay,
    structure.deleteMeal,
    structure.updateDay,
    structure.updateMeal,
  ]) {
    write.mockReset().mockResolvedValue(undefined);
  }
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

describe('opciones de un día y de una comida (T4.11)', () => {
  it('cada día y cada comida tienen su botón «Opciones», con el nombre de lo que abren', async () => {
    await openPlan();

    expect(await screen.findByRole('button', { name: 'Opciones de Lunes' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Opciones de Día 2' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Opciones de Miércoles' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Opciones de Desayuno' })).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Opciones de Pre-entreno · Merienda' }),
    ).toBeOnTheScreen();
    // Cerradas por defecto: la pantalla no lleva cinco botones por fila.
    expect(screen.queryByTestId('day-actions-d1')).toBeNull();
    expect(screen.queryByTestId('meal-actions-m1')).toBeNull();
  });

  it('abrir las opciones de un día enseña sus cinco acciones y el botón pasa a «Cerrar»', async () => {
    await openOptions('day-options-d2');

    const actions = await screen.findByTestId('day-actions-d2');
    for (const name of [
      'Subir Día 2',
      'Bajar Día 2',
      'Duplicar Día 2',
      'Editar Día 2',
      'Borrar Día 2',
    ]) {
      expect(within(actions).getByRole('button', { name })).toBeOnTheScreen();
    }
    expect(screen.getByRole('button', { name: 'Cerrar las opciones de Día 2' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('day-options-d2'));

    expect(screen.queryByTestId('day-actions-d2')).toBeNull();
    expect(screen.getByRole('button', { name: 'Opciones de Día 2' })).toBeOnTheScreen();
  });

  it('subir el primero y bajar el último están desactivados (el estado se lee, no solo se ve)', async () => {
    await openOptions('day-options-d1');

    expect(screen.getByRole('button', { name: 'Subir Lunes' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar Lunes' })).toBeEnabled();
    await fireEvent.press(screen.getByTestId('day-options-d3'));
    expect(screen.getByRole('button', { name: 'Bajar Miércoles' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Subir Miércoles' })).toBeEnabled();
    // Pulsar uno desactivado no escribe nada.
    await fireEvent.press(screen.getByRole('button', { name: 'Subir Lunes' }));
    expect(structure.reorderDays).not.toHaveBeenCalled();
  });

  it('una comida única en su día no se puede subir ni bajar', async () => {
    await openOptions('meal-options-m3');

    expect(screen.getByRole('button', { name: 'Subir Comida' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar Comida' })).toBeDisabled();
  });

  it('un plan archivado no ofrece opciones: solo se consulta', async () => {
    structure.read.mockResolvedValue(plan([D1], 'archived'));

    await openPlan();

    await screen.findByTestId('day-d1');
    expect(screen.queryByTestId('day-options-d1')).toBeNull();
    expect(screen.queryByTestId('meal-options-m1')).toBeNull();
  });

  it('«Día N» cuenta por el lugar en la lista, no por la posición: un hueco tras borrar no salta números', async () => {
    structure.read.mockResolvedValue(
      plan([
        {
          id: 'd1',
          position: 0,
          name: null,
          meals: [],
          weekdays: [],
          exercises: [],
          updatedAt: DAY_STAMP,
        },
        {
          id: 'd4',
          position: 3,
          name: null,
          meals: [],
          weekdays: [],
          exercises: [],
          updatedAt: DAY_STAMP,
        },
      ]),
    );

    await openPlan();

    expect(await screen.findByRole('header', { name: 'Día 1' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Día 2' })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Día 4' })).toBeNull();
  });
});

describe('reordenar (T4.11)', () => {
  it('«Bajar» un día manda la lista COMPLETA de días con ese día movido y enseña el orden que se lee después', async () => {
    await openOptions('day-options-d1');
    structure.read.mockResolvedValue(plan([{ ...D2, position: 0 }, { ...D1, position: 1 }, D3]));

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Lunes' }));

    await waitFor(() => {
      expect(structure.reorderDays).toHaveBeenCalledWith('p1', ['d2', 'd1', 'd3']);
    });
    await waitFor(() => {
      expect(dayOrder()).toEqual(['day-d2', 'day-d1', 'day-d3']);
    });
    // El orden mostrado es el que se lee de la base de datos tras escribir, no una suposición de la pantalla.
    expect(structure.read).toHaveBeenCalledTimes(2);
  });

  it('«Subir» un día manda su posición anterior', async () => {
    await openOptions('day-options-d3');

    await fireEvent.press(screen.getByRole('button', { name: 'Subir Miércoles' }));

    await waitFor(() => {
      expect(structure.reorderDays).toHaveBeenCalledWith('p1', ['d1', 'd3', 'd2']);
    });
  });

  it('«Subir» una comida manda el día y la lista completa de sus comidas', async () => {
    await openOptions('meal-options-m2');

    await fireEvent.press(screen.getByRole('button', { name: 'Subir Pre-entreno · Merienda' }));

    await waitFor(() => {
      expect(structure.reorderMeals).toHaveBeenCalledWith('d1', ['m2', 'm1']);
    });
    expect(structure.reorderDays).not.toHaveBeenCalled();
  });

  it('mientras se escribe, los botones de ese día no se pueden volver a pulsar', async () => {
    let finish: () => void = () => undefined;
    structure.reorderDays.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await openOptions('day-options-d1');

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Lunes' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Bajar Lunes' })).toBeDisabled();
    });
    expect(screen.getByRole('button', { name: 'Duplicar Lunes' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Borrar Lunes' })).toBeDisabled();
    await act(async () => {
      finish();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Duplicar Lunes' })).toBeEnabled();
    });
  });

  it('si la lista ya no es la del plan (conflict) avisa y vuelve a leer el plan', async () => {
    structure.reorderDays.mockRejectedValueOnce(new AppError('conflict'));
    await openOptions('day-options-d1');

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Lunes' }));

    expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    // Sin «Reintentar»: repetir lo mismo no arregla una lista vieja; la pantalla vuelve a leer sola.
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    await waitFor(() => {
      expect(structure.read).toHaveBeenCalledTimes(2);
    });
  });

  it('un fallo de red avisa con «Reintentar» y reintenta el mismo movimiento', async () => {
    structure.reorderMeals.mockRejectedValueOnce(new AppError('network'));
    await openOptions('meal-options-m1');

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Desayuno' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.reorderMeals).toHaveBeenCalledTimes(2);
    });
    expect(structure.reorderMeals).toHaveBeenLastCalledWith('d1', ['m2', 'm1']);
  });

  it('el orden de las comidas en pantalla es el que se lee de la base de datos', async () => {
    await openOptions('meal-options-m1');
    expect(mealOrder('d1')).toEqual(['meal-m1', 'meal-m2']);
    structure.read.mockResolvedValue(
      plan([
        {
          ...D1,
          meals: [
            { ...M2, position: 0 },
            { ...M1, position: 1 },
          ],
        },
        D2,
        D3,
      ]),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Desayuno' }));

    await waitFor(() => {
      expect(mealOrder('d1')).toEqual(['meal-m2', 'meal-m1']);
    });
  });
});

describe('duplicar (T4.11)', () => {
  it('duplicar un día manda su id y cierra las opciones', async () => {
    await openOptions('day-options-d1');

    await fireEvent.press(screen.getByRole('button', { name: 'Duplicar Lunes' }));

    await waitFor(() => {
      expect(structure.duplicateDay).toHaveBeenCalledWith('d1');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('day-actions-d1')).toBeNull();
    });
    expect(structure.read).toHaveBeenCalledTimes(2);
  });

  it('duplicar una comida manda su id y cierra las opciones', async () => {
    await openOptions('meal-options-m1');

    await fireEvent.press(screen.getByRole('button', { name: 'Duplicar Desayuno' }));

    await waitFor(() => {
      expect(structure.duplicateMeal).toHaveBeenCalledWith('m1');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('meal-actions-m1')).toBeNull();
    });
  });

  it('si falla avisa y deja las opciones abiertas; «Reintentar» duplica de nuevo', async () => {
    structure.duplicateDay.mockRejectedValueOnce(new AppError('network'));
    await openOptions('day-options-d1');

    await fireEvent.press(screen.getByRole('button', { name: 'Duplicar Lunes' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('day-actions-d1')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.duplicateDay).toHaveBeenCalledTimes(2);
    });
  });
});

describe('borrar (T4.11)', () => {
  it('borrar un día pide confirmación diciendo qué se lleva, y no borra nada hasta confirmar', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openOptions('day-options-d1');

    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Lunes' }));

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('¿Borrar el día?');
    expect(alert.mock.calls[0]?.[1]).toBe(
      'Se borrará «Lunes» con sus 2 comidas y los alimentos que tengan. No se puede deshacer.',
    );
    const cancel = alertButtons(alert).find((button) => button.style === 'cancel');
    expect(cancel?.text).toBe('Cancelar');
    expect(cancel?.onPress).toBeUndefined();
    expect(structure.deleteDay).not.toHaveBeenCalled();
  });

  it('al confirmar borra ese día y vuelve a leer el plan', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openOptions('day-options-d1');
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Lunes' }));
    structure.read.mockResolvedValue(plan([D2, D3]));

    await confirmDelete(alert);

    await waitFor(() => {
      expect(structure.deleteDay).toHaveBeenCalledWith('d1');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('day-d1')).toBeNull();
    });
    expect(screen.getByTestId('day-d2')).toBeOnTheScreen();
  });

  it('el aviso de un día usa el singular con una comida y no cuenta nada si está vacío', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openOptions('day-options-d3');

    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Miércoles' }));
    expect(alert.mock.calls.at(-1)?.[1]).toBe(
      'Se borrará «Miércoles» con su comida y los alimentos que tenga. No se puede deshacer.',
    );

    await fireEvent.press(screen.getByTestId('day-options-d2'));
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Día 2' }));
    expect(alert.mock.calls.at(-1)?.[1]).toBe('Se borrará «Día 2». No se puede deshacer.');
  });

  it('borrar una comida pide confirmación con el número de alimentos y, al confirmar, borra esa comida', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openOptions('meal-options-m1');

    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Desayuno' }));

    expect(alert.mock.calls[0]?.[0]).toBe('¿Borrar la comida?');
    expect(alert.mock.calls[0]?.[1]).toBe(
      'Se borrará «Desayuno» con su alimento. No se puede deshacer.',
    );
    expect(structure.deleteMeal).not.toHaveBeenCalled();
    await confirmDelete(alert);
    await waitFor(() => {
      expect(structure.deleteMeal).toHaveBeenCalledWith('m1');
    });
    expect(structure.deleteDay).not.toHaveBeenCalled();
  });

  it('una comida con varios alimentos o sin ninguno dice lo que toca', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const rich: DietMeal = {
      ...M1,
      items: [ITEM, { ...ITEM, id: 'i2', position: 1 }, { ...ITEM, id: 'i3', position: 2 }],
    };
    structure.read.mockResolvedValue(plan([{ ...D1, meals: [rich, M2] }, D2, D3]));
    await openOptions('meal-options-m1');

    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Desayuno' }));
    expect(alert.mock.calls.at(-1)?.[1]).toBe(
      'Se borrará «Desayuno» con sus 3 alimentos. No se puede deshacer.',
    );

    await fireEvent.press(screen.getByTestId('meal-options-m2'));
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Pre-entreno · Merienda' }));
    expect(alert.mock.calls.at(-1)?.[1]).toBe(
      'Se borrará «Pre-entreno · Merienda». No se puede deshacer.',
    );
  });

  it('si el borrado falla avisa con «Reintentar» y reintenta con lo mismo', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    structure.deleteDay.mockRejectedValueOnce(new AppError('network'));
    await openOptions('day-options-d2');
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Día 2' }));

    await confirmDelete(alert);

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.deleteDay).toHaveBeenCalledTimes(2);
    });
    expect(structure.deleteDay).toHaveBeenLastCalledWith('d2');
  });
});

describe('editar el nombre de un día (T4.11)', () => {
  async function openEditDay() {
    await openOptions('day-options-d1');
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Lunes' }));
    return screen.findByTestId('edit-day-form-d1');
  }

  it('«Editar» sustituye las opciones por un formulario con el nombre actual', async () => {
    const form = await openEditDay();

    expect(within(form).getByTestId('edit-day-name-d1').props.value).toBe('Lunes');
    expect(screen.queryByTestId('day-actions-d1')).toBeNull();
  });

  it('guardar manda el día y el nombre (sin espacios sobrantes) y cierra el formulario', async () => {
    await openEditDay();
    await fireEvent.changeText(screen.getByTestId('edit-day-name-d1'), '  Martes  ');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar los cambios de Lunes' }));

    await waitFor(() => {
      expect(structure.updateDay).toHaveBeenCalledWith(
        'd1',
        { name: 'Martes', weekdays: [] },
        DAY_STAMP,
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('edit-day-form-d1')).toBeNull();
    });
  });

  it('vaciar el nombre deja el día sin nombre (null)', async () => {
    await openEditDay();
    await fireEvent.changeText(screen.getByTestId('edit-day-name-d1'), '   ');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar los cambios de Lunes' }));

    await waitFor(() => {
      expect(structure.updateDay).toHaveBeenCalledWith(
        'd1',
        { name: null, weekdays: [] },
        DAY_STAMP,
      );
    });
  });

  it('un nombre demasiado largo se explica y no se envía', async () => {
    await openEditDay();
    await fireEvent.changeText(
      screen.getByTestId('edit-day-name-d1'),
      'x'.repeat(DAY_NAME_MAX_LENGTH + 1),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar los cambios de Lunes' }));

    expect(
      await screen.findByText('El nombre del día es demasiado largo (máximo 80 caracteres).'),
    ).toBeOnTheScreen();
    expect(structure.updateDay).not.toHaveBeenCalled();
  });

  it('«Cancelar» cierra el formulario sin escribir nada', async () => {
    await openEditDay();
    await fireEvent.changeText(screen.getByTestId('edit-day-name-d1'), 'Otro');

    await fireEvent.press(
      within(screen.getByTestId('edit-day-form-d1')).getByRole('button', { name: 'Cancelar' }),
    );

    expect(screen.queryByTestId('edit-day-form-d1')).toBeNull();
    expect(structure.updateDay).not.toHaveBeenCalled();
  });

  it('si el servidor falla avisa con «Reintentar», conserva el formulario y reintenta con lo mismo', async () => {
    structure.updateDay.mockRejectedValueOnce(new AppError('network'));
    await openEditDay();
    await fireEvent.changeText(screen.getByTestId('edit-day-name-d1'), 'Martes');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar los cambios de Lunes' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('edit-day-form-d1')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.updateDay).toHaveBeenCalledTimes(2);
    });
    expect(structure.updateDay).toHaveBeenLastCalledWith(
      'd1',
      { name: 'Martes', weekdays: [] },
      DAY_STAMP,
    );
  });

  it('si otro cambió el día antes (conflict) avisa sin «Reintentar», cierra el formulario y enseña el nombre de ahora; editar de nuevo manda la marca nueva', async () => {
    structure.updateDay.mockRejectedValueOnce(new AppError('conflict'));
    structure.read
      .mockResolvedValueOnce(plan())
      .mockResolvedValue(plan([{ ...D1, name: 'Cambiado fuera', updatedAt: NEWER_STAMP }, D2, D3]));
    await openEditDay();
    await fireEvent.changeText(screen.getByTestId('edit-day-name-d1'), 'Martes');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar los cambios de Lunes' }));

    expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    await waitFor(() => {
      expect(screen.queryByTestId('edit-day-form-d1')).toBeNull();
    });
    expect(await screen.findByText('Cambiado fuera')).toBeOnTheScreen();
    expect(structure.updateDay).toHaveBeenCalledTimes(1);

    // Editar de nuevo parte del nombre de ahora y manda la marca nueva.
    await openOptionsOf('day-options-d1');
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Cambiado fuera' }));
    expect(await screen.findByTestId('edit-day-name-d1')).toHaveDisplayValue('Cambiado fuera');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Cambiado fuera' }),
    );
    await waitFor(() => {
      expect(structure.updateDay).toHaveBeenLastCalledWith(
        'd1',
        { name: 'Cambiado fuera', weekdays: [] },
        NEWER_STAMP,
      );
    });
  });
});

describe('editar una comida (T4.11)', () => {
  async function openEditMeal() {
    await openOptions('meal-options-m2');
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Pre-entreno · Merienda' }));
    return screen.findByTestId('edit-meal-form-m2');
  }

  it('«Editar» enseña el formulario con el tipo y el nombre actuales, y sus identificadores no chocan con los del alta', async () => {
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir comida a Lunes' }));
    await fireEvent.press(screen.getByTestId('meal-options-m2'));
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Pre-entreno · Merienda' }));

    const form = await screen.findByTestId('edit-meal-form-m2');

    expect(within(form).getByTestId('edit-m2-meal-type-snack')).toBeChecked();
    expect(within(form).getByTestId('edit-m2-meal-type-dinner')).not.toBeChecked();
    expect(within(form).getByTestId('edit-m2-meal-label').props.value).toBe('Pre-entreno');
    // El alta de la comida sigue abierta, con sus propios campos.
    expect(screen.getByTestId('meal-label')).toBeOnTheScreen();
    expect(screen.getByTestId('add-meal-form-d1')).toBeOnTheScreen();
  });

  it('guardar manda el tipo y el nombre nuevos de esa comida y cierra el formulario', async () => {
    await openEditMeal();
    await fireEvent.press(screen.getByTestId('edit-m2-meal-type-dinner'));
    await fireEvent.changeText(screen.getByTestId('edit-m2-meal-label'), ' Ligera ');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Pre-entreno · Merienda' }),
    );

    await waitFor(() => {
      expect(structure.updateMeal).toHaveBeenCalledWith(
        'm2',
        { mealType: 'dinner', label: 'Ligera' },
        MEAL_STAMP,
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('edit-meal-form-m2')).toBeNull();
    });
  });

  it('vaciar el nombre lo deja sin nombre (null) y conserva el tipo', async () => {
    await openEditMeal();
    await fireEvent.changeText(screen.getByTestId('edit-m2-meal-label'), '');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Pre-entreno · Merienda' }),
    );

    await waitFor(() => {
      expect(structure.updateMeal).toHaveBeenCalledWith(
        'm2',
        { mealType: 'snack', label: null },
        MEAL_STAMP,
      );
    });
  });

  it('un nombre demasiado largo se explica y no se envía; «Cancelar» cierra sin escribir', async () => {
    await openEditMeal();
    await fireEvent.changeText(screen.getByTestId('edit-m2-meal-label'), 'x'.repeat(81));

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Pre-entreno · Merienda' }),
    );

    expect(
      await screen.findByText('El nombre de la comida es demasiado largo (máximo 80 caracteres).'),
    ).toBeOnTheScreen();
    expect(structure.updateMeal).not.toHaveBeenCalled();
    await fireEvent.press(
      within(screen.getByTestId('edit-meal-form-m2')).getByRole('button', { name: 'Cancelar' }),
    );
    expect(screen.queryByTestId('edit-meal-form-m2')).toBeNull();
    expect(structure.updateMeal).not.toHaveBeenCalled();
  });

  it('si el servidor falla avisa con «Reintentar» y conserva el formulario', async () => {
    structure.updateMeal.mockRejectedValueOnce(new AppError('network'));
    await openEditMeal();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Pre-entreno · Merienda' }),
    );

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('edit-meal-form-m2')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.updateMeal).toHaveBeenCalledTimes(2);
    });
  });

  it('si otro cambió la comida antes (conflict) avisa sin «Reintentar», cierra el formulario y enseña lo de ahora; editar de nuevo manda la marca nueva', async () => {
    structure.updateMeal.mockRejectedValueOnce(new AppError('conflict'));
    structure.read
      .mockResolvedValueOnce(plan())
      .mockResolvedValue(
        plan([
          { ...D1, meals: [M1, { ...M2, label: 'Cambiada fuera', updatedAt: NEWER_STAMP }] },
          D2,
          D3,
        ]),
      );
    await openEditMeal();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Pre-entreno · Merienda' }),
    );

    expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    await waitFor(() => {
      expect(screen.queryByTestId('edit-meal-form-m2')).toBeNull();
    });
    expect(await screen.findByText(/Cambiada fuera/)).toBeOnTheScreen();
    expect(structure.updateMeal).toHaveBeenCalledTimes(1);

    // Editar de nuevo parte de lo de ahora y manda la marca nueva.
    await openOptionsOf('meal-options-m2');
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Cambiada fuera · Merienda' }));
    await fireEvent.press(
      await screen.findByRole('button', {
        name: 'Guardar los cambios de Cambiada fuera · Merienda',
      }),
    );
    await waitFor(() => {
      expect(structure.updateMeal).toHaveBeenLastCalledWith(
        'm2',
        { mealType: 'snack', label: 'Cambiada fuera' },
        NEWER_STAMP,
      );
    });
  });
});

/** Una escritura que no termina hasta que se llame a `resolve`: para ver el estado «en curso». */
function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve: () => resolve() };
}

describe('opciones: espera, reintentos y detalles (T4.11)', () => {
  it('«Opciones» se lee «Opciones» y, abierto, «Cerrar» (el texto visible, no solo la etiqueta accesible)', async () => {
    await openPlan();
    const toggle = await screen.findByTestId('day-options-d2');
    expect(within(toggle).getByText('Opciones')).toBeOnTheScreen();

    await fireEvent.press(toggle);

    const open = screen.getByTestId('day-options-d2');
    expect(within(open).getByText('Cerrar')).toBeOnTheScreen();
    expect(within(open).queryByText('Opciones')).toBeNull();
  });

  it('el mismo botón cierra las opciones de una comida', async () => {
    await openOptions('meal-options-m1');
    expect(screen.getByTestId('meal-actions-m1')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('meal-options-m1'));

    expect(screen.queryByTestId('meal-actions-m1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Opciones de Desayuno' })).toBeOnTheScreen();
  });

  it('«Borrar» es un botón de peligro, distinto de las demás acciones', async () => {
    await openOptions('day-options-d1');

    const remove = flat(screen.getByRole('button', { name: 'Borrar Lunes' }).props.style);
    const copy = flat(screen.getByRole('button', { name: 'Duplicar Lunes' }).props.style);

    expect([
      themeFor('light').color.feedback.danger,
      themeFor('dark').color.feedback.danger,
    ]).toContain(remove.backgroundColor);
    expect(copy.backgroundColor).not.toBe(remove.backgroundColor);
  });

  it.each([
    {
      kind: 'un día',
      options: 'day-options-d1',
      name: 'Lunes',
      write: () => structure.reorderDays,
      move: 'Bajar',
    },
    {
      kind: 'una comida',
      options: 'meal-options-m1',
      name: 'Desayuno',
      write: () => structure.reorderMeals,
      move: 'Bajar',
    },
  ])(
    'mientras se escribe en $kind no se pueden pulsar ni «Duplicar», ni «Editar», ni «Borrar»',
    async ({ options, name, write, move }) => {
      const pending = deferred();
      write().mockReturnValue(pending.promise);
      await openOptions(options);

      await fireEvent.press(screen.getByRole('button', { name: `${move} ${name}` }));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: `Duplicar ${name}` })).toBeDisabled();
      });
      expect(screen.getByRole('button', { name: `Editar ${name}` })).toBeDisabled();
      expect(screen.getByRole('button', { name: `Borrar ${name}` })).toBeDisabled();
      await act(async () => {
        pending.resolve();
      });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: `Editar ${name}` })).toBeEnabled();
      });
    },
  );

  it.each([
    {
      kind: 'un día',
      options: 'day-options-d1',
      name: 'Lunes',
      copy: () => structure.duplicateDay,
      remove: () => structure.deleteDay,
    },
    {
      kind: 'una comida',
      options: 'meal-options-m1',
      name: 'Desayuno',
      copy: () => structure.duplicateMeal,
      remove: () => structure.deleteMeal,
    },
  ])(
    'duplicar $kind marca «Duplicar» como ocupado y borrarlo marca «Borrar», no los otros',
    async ({ options, name, copy, remove }) => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      const copying = deferred();
      copy().mockReturnValue(copying.promise);
      await openOptions(options);

      await fireEvent.press(screen.getByRole('button', { name: `Duplicar ${name}` }));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: `Duplicar ${name}` })).toBeBusy();
      });
      expect(screen.getByRole('button', { name: `Borrar ${name}` })).not.toBeBusy();
      await act(async () => {
        copying.resolve();
      });
      // Al terminar de duplicar se cierran las opciones: se vuelven a abrir para borrar.
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: `Duplicar ${name}` })).toBeNull();
      });
      const removing = deferred();
      remove().mockReturnValue(removing.promise);
      await fireEvent.press(screen.getByTestId(options));
      await fireEvent.press(screen.getByRole('button', { name: `Borrar ${name}` }));

      await confirmDelete(alert);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: `Borrar ${name}` })).toBeBusy();
      });
      expect(screen.getByRole('button', { name: `Duplicar ${name}` })).not.toBeBusy();
      await act(async () => {
        removing.resolve();
      });
    },
  );

  it('si falla mover un día avisa con «Reintentar» y repite ese mismo movimiento', async () => {
    structure.reorderDays.mockRejectedValueOnce(new AppError('network'));
    await openOptions('day-options-d1');

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Lunes' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.reorderDays).toHaveBeenCalledTimes(2);
    });
    expect(structure.reorderDays).toHaveBeenLastCalledWith('p1', ['d2', 'd1', 'd3']);
  });

  it('si falla duplicar una comida avisa con «Reintentar» y la vuelve a duplicar', async () => {
    structure.duplicateMeal.mockRejectedValueOnce(new AppError('network'));
    await openOptions('meal-options-m1');

    await fireEvent.press(screen.getByRole('button', { name: 'Duplicar Desayuno' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('meal-actions-m1')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.duplicateMeal).toHaveBeenCalledTimes(2);
    });
    expect(structure.duplicateMeal).toHaveBeenLastCalledWith('m1');
  });

  it('si falla borrar una comida avisa con «Reintentar» y borra esa misma comida', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    structure.deleteMeal.mockRejectedValueOnce(new AppError('network'));
    await openOptions('meal-options-m2');
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Pre-entreno · Merienda' }));

    await confirmDelete(alert);

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.deleteMeal).toHaveBeenCalledTimes(2);
    });
    expect(structure.deleteMeal).toHaveBeenLastCalledWith('m2');
  });

  it('la confirmación de borrar una comida tiene «Cancelar», que no borra nada', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openOptions('meal-options-m1');

    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Desayuno' }));

    const cancel = alertButtons(alert).find((button) => button.style === 'cancel');
    expect(cancel?.text).toBe('Cancelar');
    expect(cancel?.onPress).toBeUndefined();
    expect(structure.deleteMeal).not.toHaveBeenCalled();
  });
});

describe('días de la semana (ADR 0089)', () => {
  const editDay = async (days: readonly PlanDay[], id: string, title: string) => {
    structure.read.mockResolvedValue(plan(days));
    await openOptions(`day-options-${id}`);
    await fireEvent.press(screen.getByRole('button', { name: `Editar ${title}` }));
    return within(await screen.findByTestId(`edit-day-form-${id}`));
  };
  const save = (title: string) =>
    fireEvent.press(screen.getByRole('button', { name: `Guardar los cambios de ${title}` }));

  it('se marcan y desmarcan al editar el día y se guardan de lunes a domingo, con el nombre y la marca leída', async () => {
    const form = await editDay([{ ...D1, weekdays: [3] }, D2, D3], 'd1', 'Lunes');

    expect(
      form.getAllByRole('checkbox').map((box) => String(box.props.accessibilityLabel)),
    ).toEqual(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']);
    expect(form.getByRole('checkbox', { name: 'Miércoles' })).toBeChecked();
    await fireEvent.press(form.getByRole('checkbox', { name: 'Domingo' }));
    await fireEvent.press(form.getByRole('checkbox', { name: 'Lunes' }));
    await fireEvent.press(form.getByRole('checkbox', { name: 'Miércoles' }));
    expect(form.getByRole('checkbox', { name: 'Miércoles' })).not.toBeChecked();
    await save('Lunes');

    await waitFor(() => {
      expect(structure.updateDay).toHaveBeenCalledWith(
        'd1',
        { name: 'Lunes', weekdays: [1, 7] },
        DAY_STAMP,
      );
    });
  });

  it('quitarlos todos deja el día sin días de la semana', async () => {
    const form = await editDay([{ ...D1, weekdays: [1] }, D2, D3], 'd1', 'Lunes');

    await fireEvent.press(form.getByRole('checkbox', { name: 'Lunes' }));
    await save('Lunes');

    await waitFor(() => {
      expect(structure.updateDay).toHaveBeenCalledWith(
        'd1',
        { name: 'Lunes', weekdays: [] },
        DAY_STAMP,
      );
    });
  });

  it('un día de la semana que ya tiene otro no se puede elegir, y dice cuál', async () => {
    const form = await editDay([D1, { ...D2, weekdays: [2] }, D3], 'd1', 'Lunes');

    const taken = form.getByRole('checkbox', { name: 'Martes' });
    expect(taken).toBeDisabled();
    expect(form.getByText('Ya lo tiene «Día 2».')).toBeOnTheScreen();
    await fireEvent.press(taken);
    expect(taken).not.toBeChecked();
    expect(form.getByRole('checkbox', { name: 'Lunes' })).toBeEnabled();
  });

  it('si dos días tienen el mismo (al duplicar uno), en cualquiera se puede quitar', async () => {
    const form = await editDay(
      [
        { ...D1, weekdays: [1] },
        { ...D2, weekdays: [1] },
      ],
      'd2',
      'Día 2',
    );

    const shared = form.getByRole('checkbox', { name: 'Lunes' });
    expect(shared).toBeEnabled();
    await fireEvent.press(shared);
    expect(shared).not.toBeChecked();
  });

  it('mientras se guarda no se pueden cambiar', async () => {
    structure.updateDay.mockReturnValue(new Promise(() => undefined));
    const form = await editDay([D1, D2, D3], 'd1', 'Lunes');

    await save('Lunes');

    await waitFor(() => {
      expect(form.getByRole('checkbox', { name: 'Lunes' })).toBeDisabled();
    });
  });

  it('sin ninguno en todo el plan no hay avisos; la pista dice que los días se turnan', async () => {
    const form = await editDay([D1, D2, D3], 'd1', 'Lunes');

    expect(screen.queryByTestId(/^day-schedule-/)).toBeNull();
    expect(
      form.getByText(
        'Los días en que toca esta dieta. Si no eliges ninguno en todo el plan, los días se turnan en orden.',
      ),
    ).toBeOnTheScreen();
  });

  it('cada día enseña los suyos; el que no tiene y el que repite uno anterior avisan de lo que verá el cliente', async () => {
    structure.read.mockResolvedValue(
      plan([
        { ...D1, weekdays: [1, 2] },
        { ...D2, weekdays: [2, 5] },
        { ...D3, weekdays: [] },
      ]),
    );
    await openPlan();

    expect(await screen.findByTestId('day-schedule-d1')).toHaveTextContent(
      'Días de la semana: Lunes, Martes',
    );
    const second = within(screen.getByTestId('day-schedule-d2'));
    expect(second.getByText('Días de la semana: Martes, Viernes')).toBeOnTheScreen();
    expect(
      second.getByText(
        'Martes: ya lo tiene «Lunes», que va antes. Ese día el cliente verá «Lunes».',
      ),
    ).toBeOnTheScreen();
    expect(second.queryByText(/^Viernes: ya/)).toBeNull();
    expect(screen.getByTestId('day-schedule-d3')).toHaveTextContent(
      'Al cliente no le saldrá este día: otros días del plan tienen día de la semana y este no.',
    );
  });
});
