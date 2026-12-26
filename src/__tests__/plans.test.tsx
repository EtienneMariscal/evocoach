import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import plansTexts from '@/core/i18n/locales/es/plans.json';
import { formatLongDate } from '@/core/utils/format-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import type { ClientSummary } from '@/features/clients/domain/client-list';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { foodsRepository } from '@/features/library/data/foods-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import type { PlanSummary } from '@/features/plans/domain/plan';
import { PLAN_FORM_ERROR_CODES, PLAN_NAME_MAX_LENGTH } from '@/features/plans/domain/plan-form';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn() },
}));
jest.mock('@/features/library/data/foods-repository', () => ({
  foodsRepository: { search: jest.fn(), get: jest.fn(), create: jest.fn(), update: jest.fn() },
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
const foods = jest.mocked(foodsRepository);
const clients = jest.mocked(clientsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';

const ANA: ClientSummary = {
  linkId: 'link-1',
  clientId: 'cli-1',
  fullName: 'Ana Pérez',
  startedAt: '2026-12-01T10:00:00Z',
};

function plan(id: string, overrides: Partial<PlanSummary> = {}): PlanSummary {
  return {
    id,
    kind: 'diet',
    name: id,
    status: 'draft',
    clientId: 'cli-1',
    updatedAt: '2026-12-03T10:00:00Z',
    ...overrides,
  };
}

async function openProfessional() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
}

/** Abre la pestaña «Planes» de la ficha de Ana. */
async function openClientPlans() {
  await openProfessional();
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  await testRouter.navigate('/professional/client/cli-1');
  await fireEvent.press(await screen.findByTestId('client-tab-plans'));
}

/** Abre la sección «Plantillas» de la Biblioteca. */
async function openTemplates() {
  await openProfessional();
  await testRouter.navigate('/professional/library');
  await fireEvent.press(await screen.findByTestId('library-section-templates'));
}

const nameField = () => screen.getByLabelText('Nombre');

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  plans.create.mockReset().mockResolvedValue(plan('nuevo'));
  foods.search.mockReset().mockResolvedValue([]);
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

describe('pestaña «Planes» de la ficha del cliente (T4.7)', () => {
  it('lee los planes de ESE cliente y los ordena: el activo, los borradores y los archivados', async () => {
    plans.list.mockResolvedValue([
      plan('Antiguo', { status: 'archived', updatedAt: '2026-10-01T10:00:00Z' }),
      plan('Borrador viejo', { updatedAt: '2026-11-01T10:00:00Z' }),
      plan('Vigente', { status: 'active', kind: 'routine', updatedAt: '2026-11-15T10:00:00Z' }),
      plan('Borrador nuevo', { updatedAt: '2026-12-03T10:00:00Z' }),
    ]);

    await openClientPlans();

    await screen.findByText('Vigente');
    expect(plans.list).toHaveBeenCalledWith('cli-1');
    const names = screen.getAllByTestId(/^plan-/).map((row) => row.props.testID as string);
    expect(names).toEqual([
      'plan-Vigente',
      'plan-Borrador nuevo',
      'plan-Borrador viejo',
      'plan-Antiguo',
    ]);
    expect(screen.getByText('4 planes')).toBeOnTheScreen();
  });

  it('cada fila dice el tipo, el estado (con texto, no solo color) y cuándo se actualizó', async () => {
    plans.list.mockResolvedValue([
      plan('Definición', { status: 'active', updatedAt: '2026-12-03T10:00:00Z' }),
      plan('Fuerza', { kind: 'routine', status: 'archived', updatedAt: '2026-12-02T10:00:00Z' }),
    ]);

    await openClientPlans();

    expect(
      await screen.findByText(
        `Dieta · Activo · actualizado el ${formatLongDate('2026-12-03T10:00:00Z')}`,
      ),
    ).toBeOnTheScreen();
    expect(
      screen.getByText(
        `Rutina · Archivado · actualizado el ${formatLongDate('2026-12-02T10:00:00Z')}`,
      ),
    ).toBeOnTheScreen();
  });

  it('un cliente sin planes lo dice y ofrece crear el primero', async () => {
    await openClientPlans();

    expect(
      await screen.findByText(
        'Este cliente todavía no tiene planes. Crea el primero y quedará como borrador.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Nuevo plan' })).toBeOnTheScreen();
  });

  it('mientras carga lo dice, y si no se puede leer dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    plans.list.mockRejectedValue(new AppError('forbidden'));

    await openClientPlans();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    const reads = plans.list.mock.calls.length;
    plans.list.mockResolvedValue([plan('Vigente')]);
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Vigente')).toBeOnTheScreen();
    expect(plans.list).toHaveBeenCalledTimes(reads + 1);
  });

  it('«Nuevo plan» abre el alta pasando el cliente en la ruta', async () => {
    await openClientPlans();
    await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo plan' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/new');
    });
    expect(screen).toHaveSearchParams({ clientId: 'cli-1' });
    expect(await screen.findByText(plansTexts.form.intro.client)).toBeOnTheScreen();
  });
});

describe('alta de un plan vacío para un cliente (T4.7)', () => {
  async function openNewClientPlan() {
    await openClientPlans();
    await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo plan' }));
    await screen.findByRole('button', { name: 'Crear plan' });
  }

  it('crea el borrador con el dueño de la sesión, el cliente, el tipo y el nombre sin espacios de más', async () => {
    await openNewClientPlan();
    plans.list.mockResolvedValue([plan('Definición verano')]);

    await fireEvent.press(screen.getByRole('radio', { name: 'Dieta' }));
    await fireEvent.changeText(nameField(), '  Definición verano ');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear plan' }));

    await waitFor(() => {
      expect(plans.create).toHaveBeenCalledTimes(1);
    });
    expect(plans.create).toHaveBeenCalledWith('pro-1', 'cli-1', {
      kind: 'diet',
      name: 'Definición verano',
    });
    // Vuelve a la ficha, cuya lista se ha vuelto a leer y enseña el plan nuevo.
    expect(await screen.findByText('Definición verano')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Crear plan' })).toBeNull();
  });

  it('el tipo se elige con opciones que dicen cuál está marcada (no solo por color)', async () => {
    await openNewClientPlan();

    expect(screen.getByRole('radio', { name: 'Dieta' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Rutina' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Rutina' }));

    expect(screen.getByRole('radio', { name: 'Rutina' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Dieta' })).not.toBeChecked();
    await fireEvent.changeText(nameField(), 'Fuerza');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear plan' }));

    await waitFor(() => {
      expect(plans.create).toHaveBeenCalledWith('pro-1', 'cli-1', {
        kind: 'routine',
        name: 'Fuerza',
      });
    });
  });

  it('un formulario vacío avisa del tipo y del nombre, y no crea nada', async () => {
    await openNewClientPlan();

    await fireEvent.press(screen.getByRole('button', { name: 'Crear plan' }));

    expect(await screen.findByText('Elige si es una dieta o una rutina.')).toBeOnTheScreen();
    expect(screen.getByText('Escribe un nombre.')).toBeOnTheScreen();
    expect(plans.create).not.toHaveBeenCalled();
  });

  it('un nombre de solo espacios no vale, y uno de más de 120 caracteres tampoco', async () => {
    await openNewClientPlan();
    await fireEvent.press(screen.getByRole('radio', { name: 'Dieta' }));

    await fireEvent.changeText(nameField(), '    ');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear plan' }));
    expect(await screen.findByText('Escribe un nombre.')).toBeOnTheScreen();

    await fireEvent.changeText(nameField(), 'a'.repeat(PLAN_NAME_MAX_LENGTH + 1));
    await fireEvent.press(screen.getByRole('button', { name: 'Crear plan' }));
    expect(
      await screen.findByText('El nombre es demasiado largo (máximo 120 caracteres).'),
    ).toBeOnTheScreen();
    expect(plans.create).not.toHaveBeenCalled();
  });

  it('si el servidor falla avisa con «Reintentar», conserva lo escrito y reintenta con lo mismo', async () => {
    plans.create.mockRejectedValueOnce(new AppError('network'));
    await openNewClientPlan();
    await fireEvent.press(screen.getByRole('radio', { name: 'Rutina' }));
    await fireEvent.changeText(nameField(), 'Fuerza');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear plan' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(nameField()).toHaveDisplayValue('Fuerza');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(plans.create).toHaveBeenCalledTimes(2);
    });
    expect(plans.create).toHaveBeenLastCalledWith('pro-1', 'cli-1', {
      kind: 'routine',
      name: 'Fuerza',
    });
  });
});

describe('plantillas en la Biblioteca (T4.7)', () => {
  it('la Biblioteca tiene tres secciones y la activa lo dice con texto', async () => {
    await openTemplates();

    expect(
      await screen.findByRole('button', { name: 'Plantillas, seleccionado' }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Alimentos' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Ejercicios' })).toBeOnTheScreen();
  });

  it('lee las plantillas (sin cliente) y, vacía, ofrece crear la primera', async () => {
    await openTemplates();

    expect(
      await screen.findByText(
        'Todavía no tienes plantillas. Crea una y podrás asignarla a tus clientes.',
      ),
    ).toBeOnTheScreen();
    expect(plans.list).toHaveBeenCalledWith(null);
    expect(screen.getByRole('button', { name: 'Nueva plantilla' })).toBeOnTheScreen();
  });

  it('crea una plantilla con client_id nulo y vuelve a la sección con la plantilla nueva', async () => {
    await openTemplates();
    await fireEvent.press(await screen.findByRole('button', { name: 'Nueva plantilla' }));
    await screen.findByRole('button', { name: 'Crear plantilla' });
    expect(screen.getByText(plansTexts.form.intro.template)).toBeOnTheScreen();
    expect(screen.queryByText(plansTexts.form.draftHint)).toBeNull();
    plans.list.mockResolvedValue([plan('Base 2000 kcal', { clientId: null })]);

    await fireEvent.press(screen.getByRole('radio', { name: 'Dieta' }));
    await fireEvent.changeText(nameField(), 'Base 2000 kcal');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear plantilla' }));

    await waitFor(() => {
      expect(plans.create).toHaveBeenCalledWith('pro-1', null, {
        kind: 'diet',
        name: 'Base 2000 kcal',
      });
    });
    expect(await screen.findByText('Base 2000 kcal')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Plantillas, seleccionado' })).toBeOnTheScreen();
    // En la base es un borrador, pero una plantilla no se publica: no se la llama así.
    expect(
      screen.getByText(
        `Dieta · Plantilla · actualizado el ${formatLongDate('2026-12-03T10:00:00Z')}`,
      ),
    ).toBeOnTheScreen();
  });

  it('un `clientId` vacío en la ruta es una plantilla, no un cliente sin id', async () => {
    await openProfessional();

    await testRouter.navigate('/professional/plan/new?clientId=');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Rutina' }));
    await fireEvent.changeText(nameField(), 'Base fuerza');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear plantilla' }));

    await waitFor(() => {
      expect(plans.create).toHaveBeenCalledWith('pro-1', null, {
        kind: 'routine',
        name: 'Base fuerza',
      });
    });
  });

  it('crear un plan de un cliente invalida también la lista de plantillas de la cuenta', async () => {
    await openTemplates();
    await screen.findByText(plansTexts.panel.empty.templates);
    const before = plans.list.mock.calls.length;

    await testRouter.navigate('/professional/plan/new?clientId=cli-1');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Dieta' }));
    await fireEvent.changeText(nameField(), 'X');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear plan' }));

    await waitFor(() => {
      expect(plans.create).toHaveBeenCalledWith('pro-1', 'cli-1', { kind: 'diet', name: 'X' });
    });
    await waitFor(() => {
      expect(plans.list.mock.calls.length).toBeGreaterThan(before);
    });
  });
});

describe('textos de validación del formulario', () => {
  it('cada código tiene su texto, y no sobra ninguno (el comprobador de claves no ve las compuestas)', () => {
    expect(Object.keys(plansTexts.form.validation).sort()).toEqual(
      [...PLAN_FORM_ERROR_CODES].sort(),
    );
  });
});
