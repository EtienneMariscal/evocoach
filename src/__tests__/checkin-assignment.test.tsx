import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { checkinAssignmentRepository } from '@/features/checkins/data/assignment-repository';
import { checkinsRepository } from '@/features/checkins/data/checkins-repository';
import type { CheckinAssignment } from '@/features/checkins/domain/assignment';
import type { CheckinTemplateSummary } from '@/features/checkins/domain/question';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import type { ClientSummary } from '@/features/clients/domain/client-list';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/checkins/data/assignment-repository', () => ({
  checkinAssignmentRepository: { read: jest.fn(), assign: jest.fn(), clear: jest.fn() },
}));
jest.mock('@/features/checkins/data/checkins-repository', () => ({
  checkinsRepository: {
    list: jest.fn(),
    read: jest.fn(),
    create: jest.fn(),
    rename: jest.fn(),
    archive: jest.fn(),
    addQuestion: jest.fn(),
    replaceQuestion: jest.fn(),
    archiveQuestion: jest.fn(),
    reorderQuestions: jest.fn(),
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

const assignments = jest.mocked(checkinAssignmentRepository);
const templatesRepo = jest.mocked(checkinsRepository);
const clients = jest.mocked(clientsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const CONFLICT_TEXT = 'Esto ya ha cambiado. Actualiza e inténtalo de nuevo.';
const NOT_LINKED_TEXT = 'No tienes un vínculo activo con este cliente.';
const CLIENT_ID = 'cli-1';
const HINT_INCOMPLETE = 'Elige un cuestionario y un día de la semana.';
const HINT_UNCHANGED = 'Así es como lo tiene asignado ahora.';

const ANA: ClientSummary = {
  linkId: 'link-1',
  clientId: CLIENT_ID,
  fullName: 'Ana Pérez',
  startedAt: '2026-12-01T10:00:00Z',
};

const SEMANAL: CheckinTemplateSummary = {
  id: 't-semanal',
  name: 'Semanal',
  questionCount: 5,
  createdAt: '2026-12-01T10:00:00Z',
};
const QUINCENAL: CheckinTemplateSummary = {
  id: 't-quincenal',
  name: 'Quincenal',
  questionCount: 1,
  createdAt: '2026-12-02T10:00:00Z',
};

// El primer `renderApp` de la suite carga todo el árbol de rutas y, con la pasada completa de Jest en paralelo, los 5 s por defecto se
// quedan justos: ese primer test caduca y los siguientes heredan una navegación a medio montar.
jest.setTimeout(20_000);

const MONDAY: CheckinAssignment = { templateId: 't-semanal', templateName: 'Semanal', weekday: 1 };

async function openProfessional() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  const app = await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  return app;
}

/** Entra a una ruta de la zona (un enlace en frío a ella pierde el destino: ADR 0017). */
async function openRoute(path: string) {
  const app = await openProfessional();
  await testRouter.navigate(path);
  return app;
}

/** La ficha de Ana con la pestaña «Check-ins» abierta. */
async function openCheckinsTab() {
  await openRoute(`/professional/client/${CLIENT_ID}`);
  await fireEvent.press(await screen.findByTestId('client-tab-checkins'));
  await screen.findByTestId('checkin-assignment-card');
}

const openAssignScreen = () => openRoute(`/professional/client/${CLIENT_ID}/checkin`);

function alertButtons(alert: jest.SpyInstance) {
  const buttons = alert.mock.calls.at(-1)?.[2];
  if (!Array.isArray(buttons)) {
    throw new Error('No se abrió ninguna confirmación.');
  }
  return buttons as { text: string; style?: string; onPress?: () => void }[];
}

async function confirm(alert: jest.SpyInstance) {
  await act(async () => {
    alertButtons(alert)
      .find((button) => button.style === 'destructive')
      ?.onPress?.();
  });
}

const never = () => new Promise<never>(() => undefined);

beforeEach(() => {
  mockNativeSettings();
  for (const fn of [...Object.values(assignments), ...Object.values(templatesRepo)]) {
    fn.mockReset();
  }
  assignments.read.mockResolvedValue(null);
  assignments.assign.mockResolvedValue(undefined);
  assignments.clear.mockResolvedValue(undefined);
  templatesRepo.list.mockResolvedValue([SEMANAL, QUINCENAL]);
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

describe('el check-in semanal en la ficha del cliente (T7.7)', () => {
  it('un cliente sin cuestionario lo dice por su nombre y ofrece asignar uno', async () => {
    await openCheckinsTab();

    expect(await screen.findByTestId('checkin-assignment-none')).toHaveTextContent(
      'Ana Pérez aún no tiene un cuestionario de check-in. Asígnale uno y elige el día de la semana en que lo recibirá.',
    );
    expect(assignments.read).toHaveBeenCalledWith(CLIENT_ID);
    expect(screen.getByRole('header', { name: 'Check-in semanal' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Asignar un cuestionario' })).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-assignment-remove')).toBeNull();
  });

  it('con cuestionario enseña su nombre y el día, y ofrece cambiarlo o quitarlo', async () => {
    assignments.read.mockResolvedValue({ ...MONDAY, weekday: 3 });
    await openCheckinsTab();

    const current = await screen.findByTestId('checkin-assignment-current');

    expect(within(current).getByText('Semanal')).toBeOnTheScreen();
    expect(within(current).getByText('Cada miércoles')).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-assignment-open').props.accessibilityLabel).toBe(
      'Cambiar el cuestionario de check-in de Ana Pérez',
    );
    expect(screen.getByTestId('checkin-assignment-remove').props.accessibilityLabel).toBe(
      'Quitar el cuestionario de check-in de Ana Pérez',
    );
    expect(screen.queryByTestId('checkin-assignment-none')).toBeNull();
  });

  it.each([
    [1, 'Cada lunes'],
    [2, 'Cada martes'],
    [4, 'Cada jueves'],
    [5, 'Cada viernes'],
    [6, 'Cada sábado'],
    [7, 'Cada domingo'],
  ])('el día %i se lee «%s»', async (weekday, text) => {
    assignments.read.mockResolvedValue({ ...MONDAY, weekday: weekday as 1 });
    await openCheckinsTab();

    expect(await screen.findByText(text)).toBeOnTheScreen();
  });

  it('mientras se lee lo dice, y si no se puede leer dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    assignments.read.mockRejectedValueOnce(new AppError('forbidden'));
    await openCheckinsTab();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-assignment-none')).toBeNull();
    assignments.read.mockResolvedValue(MONDAY);
    await fireEvent.press(
      within(screen.getByTestId('checkin-assignment-card')).getByRole('button', {
        name: 'Reintentar',
      }),
    );

    expect(await screen.findByTestId('checkin-assignment-current')).toBeOnTheScreen();
    expect(assignments.read).toHaveBeenCalledTimes(2);
  });

  it('«Cargando el check-in…» mientras se lee', async () => {
    assignments.read.mockReturnValue(never());
    await openCheckinsTab();

    expect(await screen.findByText('Cargando el check-in…')).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-assignment-none')).toBeNull();
  });

  it('si al volver a la pestaña la relectura falla, los datos se quedan y sale un aviso con «Reintentar»', async () => {
    assignments.read.mockResolvedValueOnce(MONDAY);
    await openCheckinsTab();
    await screen.findByTestId('checkin-assignment-current');
    await fireEvent.press(screen.getByTestId('client-tab-summary'));
    assignments.read.mockRejectedValue(new AppError('network'));

    await fireEvent.press(await screen.findByTestId('client-tab-checkins'));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-assignment-current')).toBeOnTheScreen();
    assignments.read.mockResolvedValue({ ...MONDAY, templateName: 'Quincenal', weekday: 5 });
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    expect(await screen.findByText('Cada viernes')).toBeOnTheScreen();
  });

  it('«Asignar un cuestionario» abre la pantalla de elegir, con el cliente', async () => {
    await openCheckinsTab();

    await fireEvent.press(await screen.findByRole('button', { name: 'Asignar un cuestionario' }));

    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT_ID}/checkin`);
    });
    expect(screen).toHaveSearchParams({ id: CLIENT_ID });
  });

  it('«Cambiar» abre la misma pantalla', async () => {
    assignments.read.mockResolvedValue(MONDAY);
    await openCheckinsTab();

    await fireEvent.press(await screen.findByTestId('checkin-assignment-open'));

    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT_ID}/checkin`);
    });
  });

  describe('quitar', () => {
    it('pide confirmación diciendo qué pasa y no quita nada todavía', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      assignments.read.mockResolvedValue(MONDAY);
      await openCheckinsTab();

      await fireEvent.press(await screen.findByTestId('checkin-assignment-remove'));

      expect(alert).toHaveBeenCalledTimes(1);
      expect(alert.mock.calls[0]?.[0]).toBe('¿Quitar el cuestionario?');
      expect(alert.mock.calls[0]?.[1]).toBe(
        'Ana Pérez dejará de recibir el check-in semanal. Lo que ya respondió se conserva.',
      );
      const cancel = alertButtons(alert).find((button) => button.style === 'cancel');
      expect(cancel?.text).toBe('Cancelar');
      expect(cancel?.onPress).toBeUndefined();
      expect(assignments.clear).not.toHaveBeenCalled();
    });

    it('al confirmar lo quita de ESE cliente y la tarjeta se vuelve a leer', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      assignments.read.mockResolvedValueOnce(MONDAY).mockResolvedValue(null);
      await openCheckinsTab();
      await fireEvent.press(await screen.findByTestId('checkin-assignment-remove'));

      await confirm(alert);

      await waitFor(() => {
        expect(assignments.clear).toHaveBeenCalledWith(CLIENT_ID);
      });
      expect(assignments.clear).toHaveBeenCalledTimes(1);
      expect(await screen.findByTestId('checkin-assignment-none')).toBeOnTheScreen();
    });

    it('mientras se quita, «Quitar» sale ocupado y «Cambiar» bloqueado', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      assignments.read.mockResolvedValue(MONDAY);
      assignments.clear.mockReturnValue(never());
      await openCheckinsTab();
      await fireEvent.press(await screen.findByTestId('checkin-assignment-remove'));
      expect(screen.getByTestId('checkin-assignment-open')).toBeEnabled();

      await confirm(alert);

      await waitFor(() => {
        expect(screen.getByTestId('checkin-assignment-remove')).toBeBusy();
      });
      expect(screen.getByTestId('checkin-assignment-open')).toBeDisabled();
    });

    it('si falla avisa con el texto de su código y «Reintentar» repite sin volver a preguntar', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      assignments.read.mockResolvedValue(MONDAY);
      assignments.clear.mockRejectedValueOnce(new AppError('network'));
      await openCheckinsTab();
      await fireEvent.press(await screen.findByTestId('checkin-assignment-remove'));
      await confirm(alert);
      expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();

      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );

      await waitFor(() => {
        expect(assignments.clear).toHaveBeenCalledTimes(2);
      });
      expect(alert).toHaveBeenCalledTimes(1);
    });

    it('si el vínculo ya no es suyo lo dice con el texto de not_linked', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      assignments.read.mockResolvedValue(MONDAY);
      assignments.clear.mockRejectedValue(new AppError('not_linked'));
      await openCheckinsTab();
      await fireEvent.press(await screen.findByTestId('checkin-assignment-remove'));

      await confirm(alert);

      expect(await screen.findByText(NOT_LINKED_TEXT)).toBeOnTheScreen();
    });
  });
});

describe('elegir cuestionario y día (T7.7)', () => {
  const save = () => screen.getByTestId('assign-checkin-save');
  const template = (id: string) => screen.getByTestId(`assign-checkin-template-${id}`);
  const weekday = (day: number) => screen.getByTestId(`assign-checkin-weekday-${day}`);

  it('ofrece los cuestionarios vigentes por nombre, con cuántas preguntas tienen, y los siete días', async () => {
    await openAssignScreen();

    expect(await screen.findByTestId('assign-checkin-templates')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Cuestionario' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Día de la semana' })).toBeOnTheScreen();
    expect(
      screen.getAllByTestId(/^assign-checkin-template-t-/).map((row) => row.props.testID as string),
    ).toEqual(['assign-checkin-template-t-quincenal', 'assign-checkin-template-t-semanal']);
    expect(within(template('t-semanal')).getByText('Semanal')).toBeOnTheScreen();
    expect(within(template('t-semanal')).getByText('5 preguntas')).toBeOnTheScreen();
    expect(within(template('t-quincenal')).getByText('1 pregunta')).toBeOnTheScreen();
    for (const [day, name] of [
      [1, 'Lunes'],
      [2, 'Martes'],
      [3, 'Miércoles'],
      [4, 'Jueves'],
      [5, 'Viernes'],
      [6, 'Sábado'],
      [7, 'Domingo'],
    ] as const) {
      expect(within(weekday(day)).getByText(name)).toBeOnTheScreen();
    }
    expect(
      screen.getByText(
        'El cliente recibe el check-in ese día de cada semana, desde las 08:00 de su hora.',
      ),
    ).toBeOnTheScreen();
  });

  it('sin asignación no hay nada elegido, «Guardar» está desactivado y dice qué falta', async () => {
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');

    expect(template('t-semanal')).not.toBeChecked();
    expect(weekday(1)).not.toBeChecked();
    expect(save()).toBeDisabled();
    expect(screen.getByTestId('assign-checkin-hint')).toHaveTextContent(HINT_INCOMPLETE);
  });

  it('con solo la plantilla, o solo el día, sigue sin poder guardar', async () => {
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');

    await fireEvent.press(template('t-semanal'));
    expect(save()).toBeDisabled();
    await fireEvent.press(weekday(3));
    expect(save()).toBeEnabled();
  });

  it('elegir es de una en una: la nueva sustituye a la anterior en cada grupo', async () => {
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');

    await fireEvent.press(template('t-semanal'));
    await fireEvent.press(template('t-quincenal'));
    await fireEvent.press(weekday(2));
    await fireEvent.press(weekday(6));

    expect(template('t-quincenal')).toBeChecked();
    expect(template('t-semanal')).not.toBeChecked();
    expect(weekday(6)).toBeChecked();
    expect(weekday(2)).not.toBeChecked();
  });

  it('guarda ESA plantilla y ESE día para ESE cliente y vuelve', async () => {
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');
    await fireEvent.press(template('t-quincenal'));
    await fireEvent.press(weekday(5));
    expect(screen.queryByTestId('assign-checkin-hint')).toBeNull();

    await fireEvent.press(save());

    await waitFor(() => {
      expect(assignments.assign).toHaveBeenCalledWith(CLIENT_ID, {
        templateId: 't-quincenal',
        weekday: 5,
      });
    });
    expect(assignments.assign).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen).toHavePathname('/professional');
    });
  });

  it('con una asignación abre con ella marcada y «Guardar» desactivado: no hay nada que cambiar', async () => {
    assignments.read.mockResolvedValue({ ...MONDAY, weekday: 4 });
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');

    expect(template('t-semanal')).toBeChecked();
    expect(weekday(4)).toBeChecked();
    expect(save()).toBeDisabled();
    expect(screen.getByTestId('assign-checkin-hint')).toHaveTextContent(HINT_UNCHANGED);
  });

  it('cambiar solo el día, o solo el cuestionario, activa «Guardar»', async () => {
    assignments.read.mockResolvedValue(MONDAY);
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');

    await fireEvent.press(weekday(7));
    expect(save()).toBeEnabled();
    await fireEvent.press(weekday(1));
    expect(save()).toBeDisabled();
    await fireEvent.press(template('t-quincenal'));
    expect(save()).toBeEnabled();
    await fireEvent.press(save());

    await waitFor(() => {
      expect(assignments.assign).toHaveBeenCalledWith(CLIENT_ID, {
        templateId: 't-quincenal',
        weekday: 1,
      });
    });
  });

  it('sin cuestionarios que ofrecer lo dice y lleva a crear uno; no se puede guardar', async () => {
    templatesRepo.list.mockResolvedValue([]);
    await openAssignScreen();

    expect(await screen.findByTestId('assign-checkin-no-templates')).toBeOnTheScreen();
    expect(screen.queryByTestId('assign-checkin-templates')).toBeNull();
    expect(
      screen.getByText('Aún no tienes ningún cuestionario que asignar. Crea el primero.'),
    ).toBeOnTheScreen();
    expect(save()).toBeDisabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Crear un cuestionario' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkin-template/new');
    });
  });

  it('mientras guarda, «Guardar» sale ocupado, las opciones se bloquean y no se envía dos veces', async () => {
    assignments.assign.mockReturnValue(never());
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');
    await fireEvent.press(template('t-semanal'));
    await fireEvent.press(weekday(2));
    expect(save()).not.toBeBusy();

    await fireEvent.press(save());

    await waitFor(() => {
      expect(save()).toBeBusy();
    });
    expect(template('t-quincenal')).toBeDisabled();
    expect(weekday(5)).toBeDisabled();
    await fireEvent.press(save());
    expect(assignments.assign).toHaveBeenCalledTimes(1);
  });

  it('si falla avisa, se queda con lo elegido y «Reintentar» envía lo mismo', async () => {
    assignments.assign.mockRejectedValueOnce(new AppError('network'));
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');
    await fireEvent.press(template('t-semanal'));
    await fireEvent.press(weekday(2));

    await fireEvent.press(save());

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen).toHavePathname(`/professional/client/${CLIENT_ID}/checkin`);
    expect(template('t-semanal')).toBeChecked();
    expect(weekday(2)).toBeChecked();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(assignments.assign).toHaveBeenCalledTimes(2);
    });
    expect(assignments.assign).toHaveBeenLastCalledWith(CLIENT_ID, {
      templateId: 't-semanal',
      weekday: 2,
    });
  });

  it('si el cuestionario ya estaba archivado (conflict) avisa y deja de ofrecerlo y de poder guardar', async () => {
    assignments.assign.mockRejectedValueOnce(new AppError('conflict'));
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');
    await fireEvent.press(template('t-semanal'));
    await fireEvent.press(weekday(2));
    // Al fallar se vuelve a leer la lista, y «Semanal» ya no está (se archivó desde otro dispositivo).
    templatesRepo.list.mockResolvedValue([QUINCENAL]);

    await fireEvent.press(save());

    expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    await waitFor(() => {
      expect(screen.queryByTestId('assign-checkin-template-t-semanal')).toBeNull();
    });
    expect(save()).toBeDisabled();
    expect(screen.getByTestId('assign-checkin-hint')).toHaveTextContent(HINT_INCOMPLETE);
    expect(weekday(2)).toBeChecked();
  });

  it('si el vínculo ya no es suyo lo dice con el texto de not_linked', async () => {
    assignments.assign.mockRejectedValue(new AppError('not_linked'));
    await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');
    await fireEvent.press(template('t-semanal'));
    await fireEvent.press(weekday(2));

    await fireEvent.press(save());

    expect(await screen.findByText(NOT_LINKED_TEXT)).toBeOnTheScreen();
  });

  it('«Cargando el check-in…» mientras se lee la asignación, sin ofrecer nada todavía', async () => {
    assignments.read.mockReturnValue(never());
    await openAssignScreen();
    expect(await screen.findByText('Cargando el check-in…')).toBeOnTheScreen();
    expect(screen.queryByTestId('assign-checkin-templates')).toBeNull();
  });

  it('si no se pueden leer los cuestionarios dice por qué y «Reintentar» los vuelve a pedir', async () => {
    templatesRepo.list.mockRejectedValueOnce(new AppError('forbidden'));
    await openAssignScreen();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('assign-checkin-templates')).toBeOnTheScreen();
    expect(templatesRepo.list).toHaveBeenCalledTimes(2);
  });

  it('si la relectura de la asignación falla con el formulario a la vista, se queda y sale un aviso con «Reintentar»', async () => {
    const { queryClient } = await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');
    await fireEvent.press(template('t-semanal'));
    assignments.read.mockRejectedValue(new AppError('network'));

    await act(async () => {
      await queryClient.invalidateQueries();
    });

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('assign-checkin-templates')).toBeOnTheScreen();
    expect(template('t-semanal')).toBeChecked();
    assignments.read.mockResolvedValue(MONDAY);
    const readsBefore = assignments.read.mock.calls.length;
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(assignments.read.mock.calls.length).toBeGreaterThan(readsBefore);
    });
  });

  it('si la relectura de los cuestionarios falla con el formulario a la vista, se queda y sale un aviso con «Reintentar»', async () => {
    const { queryClient } = await openAssignScreen();
    await screen.findByTestId('assign-checkin-templates');
    await fireEvent.press(template('t-semanal'));
    templatesRepo.list.mockRejectedValue(new AppError('network'));

    await act(async () => {
      await queryClient.invalidateQueries();
    });

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('assign-checkin-templates')).toBeOnTheScreen();
    expect(template('t-semanal')).toBeChecked();
    templatesRepo.list.mockResolvedValue([SEMANAL, QUINCENAL]);
    const readsBefore = templatesRepo.list.mock.calls.length;
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(templatesRepo.list.mock.calls.length).toBeGreaterThan(readsBefore);
    });
  });

  it('«Cargando los cuestionarios…» mientras se leen', async () => {
    templatesRepo.list.mockReturnValue(never());
    await openAssignScreen();

    expect(await screen.findByText('Cargando los cuestionarios…')).toBeOnTheScreen();
  });

  it('si no se puede leer la asignación dice por qué y «Reintentar» la vuelve a pedir', async () => {
    assignments.read.mockRejectedValueOnce(new AppError('network'));
    await openAssignScreen();

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('assign-checkin-templates')).toBeOnTheScreen();
    expect(assignments.read).toHaveBeenCalledTimes(2);
  });
});
