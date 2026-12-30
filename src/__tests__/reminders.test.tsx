import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { mayBlockAutostart } from '@/core/notifications/autostart';
import {
  getPushPermission,
  openNotificationSettings,
  requestPushPermission,
} from '@/core/notifications/push-device';
import { clearDeviceReminders, replaceDeviceReminders } from '@/core/notifications/reminder-device';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { remindersRepository } from '@/features/reminders/data/reminders-repository';
import type { Reminder } from '@/features/reminders/domain/reminder';
import { clearReminders } from '@/features/reminders/hooks/apply-reminders';
import { todayRepository } from '@/features/today/data/today-repository';
import type { TodayPlan } from '@/features/today/domain/today-plan';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import type { WorkoutPlan } from '@/features/workouts/domain/routine';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/core/notifications/push-device', () => ({
  PUSH_CHANNEL_ID: 'default',
  getPushPermission: jest.fn(),
  requestPushPermission: jest.fn(),
  getPushDevice: () => Promise.reject(new Error('sin token')),
  openNotificationSettings: jest.fn(),
}));
jest.mock('@/core/notifications/autostart', () => ({ mayBlockAutostart: jest.fn() }));
jest.mock('@/core/notifications/reminder-device', () => ({
  replaceDeviceReminders: jest.fn(),
  clearDeviceReminders: jest.fn(),
}));
jest.mock('@/features/reminders/data/reminders-repository', () => ({
  remindersRepository: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    checkinWeekday: jest.fn(),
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
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));

const permission = jest.mocked(getPushPermission);
const request = jest.mocked(requestPushPermission);
const blocksAutostart = jest.mocked(mayBlockAutostart);
const openSystemSettings = jest.mocked(openNotificationSettings);
const replace = jest.mocked(replaceDeviceReminders);
const clear = jest.mocked(clearDeviceReminders);
const repository = jest.mocked(remindersRepository);
const onboarding = jest.mocked(onboardingRepository);
const diet = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);

// Un reloj fijo (miércoles 9 de diciembre de 2026): si el plan ha empezado no depende del día en que se ejecutan las pruebas.
const NOW = new Date(2026, 11, 9, 12, 0, 0);

const reminder = (id: string, overrides: Partial<Reminder> = {}): Reminder => ({
  id,
  kind: 'workout',
  time: '18:30',
  weekdays: null,
  enabled: true,
  ...overrides,
});

const EXERCISE = {
  id: 'e1',
  position: 0,
  name: 'Fondos',
  sets: 3,
  repsMin: 10,
  repsMax: 10,
  restSeconds: null,
  targetRpe: null,
  notes: null,
  info: null,
};

/** Una rutina que toca los lunes y los jueves. */
const ROUTINE: WorkoutPlan = {
  id: 'plan-1',
  name: 'Fuerza',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [{ id: 'd1', position: 0, name: null, weekdays: [1, 4], exercises: [EXERCISE] }],
};

/** Una dieta de un solo día sin día de la semana: toca siempre. */
const DIET: TodayPlan = {
  id: 'plan-2',
  name: 'Dieta',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [
    {
      id: 'dd1',
      position: 0,
      name: null,
      weekdays: [],
      meals: [{ id: 'm1', position: 0, mealType: 'lunch', label: null, items: [] }],
    },
  ],
};

let handlers: ((state: AppStateStatus) => void)[] = [];
async function toForeground() {
  await act(async () => {
    [...handlers].forEach((handler) => handler('active'));
    await jest.advanceTimersByTimeAsync(0);
  });
}

/** Los avisos que tiene el móvil: los de la última vez que se programaron. */
const onDevice = () => replace.mock.calls.at(-1)?.[0].map((item) => item.id);

async function openApp(path = '/client', role: 'client' | 'professional' = 'client') {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role });
  await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
  if (path !== `/${role}`) {
    await testRouter.navigate(path);
  }
}

const LIST = '/client/reminders';

beforeEach(async () => {
  mockNativeSettings();
  jest.setSystemTime(NOW);
  handlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    handler: (state: AppStateStatus) => void,
  ) => {
    handlers.push(handler);
    return {
      remove: () => {
        handlers = handlers.filter((candidate) => candidate !== handler);
      },
    };
  }) as never);
  permission.mockReset().mockResolvedValue('granted');
  request.mockReset().mockResolvedValue('granted');
  blocksAutostart.mockReset().mockReturnValue(false);
  openSystemSettings.mockReset().mockResolvedValue(undefined);
  replace.mockReset().mockResolvedValue(undefined);
  clear.mockReset().mockResolvedValue(undefined);
  // Lo ya programado vive en memoria del módulo: cada prueba empieza como recién abierta la app.
  await clearReminders();
  clear.mockClear();
  repository.list.mockReset().mockResolvedValue([]);
  repository.create
    .mockReset()
    .mockImplementation((_userId, input) => Promise.resolve({ id: 'nuevo', ...input }));
  repository.update
    .mockReset()
    .mockImplementation((id, input) => Promise.resolve({ id, ...input }));
  repository.remove.mockReset().mockResolvedValue(undefined);
  repository.checkinWeekday.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  diet.activeDiet.mockReset().mockResolvedValue(DIET);
  routine.activeRoutine.mockReset().mockResolvedValue(ROUTINE);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('los recordatorios en el móvil (T8.10)', () => {
  it('al abrir la app programa los de los días en que toca algo, con un texto genérico', async () => {
    repository.list.mockResolvedValue([
      reminder('r1'),
      reminder('r2', { kind: 'meal', time: '14:05' }),
      reminder('r3', { kind: 'checkin', time: '09:00' }),
    ]);
    repository.checkinWeekday.mockResolvedValue(7);
    await openApp();

    await waitFor(() => {
      expect(onDevice()).toEqual([
        'checkin:09:00:7',
        'meal:14:05:daily',
        'workout:18:30:1',
        'workout:18:30:4',
      ]);
    });
    expect(repository.list).toHaveBeenCalledWith('u-1');
    expect(repository.checkinWeekday).toHaveBeenCalledWith('u-1');
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0]?.[1]).toBe('Recordatorios');
    expect(replace.mock.calls[0]?.[0][1]).toEqual({
      id: 'meal:14:05:daily',
      title: 'Recordatorio de comida',
      body: 'Abre evocoach para ver lo que te toca hoy.',
      hour: 14,
      minute: 5,
      weekday: null,
      data: { reminder: 'meal' },
    });
  });

  it('mientras falte el plan no toca lo que ya estaba programado', async () => {
    repository.list.mockResolvedValue([reminder('r1')]);
    routine.activeRoutine.mockRejectedValue(new AppError('network'));
    await openApp();
    await waitFor(() => {
      expect(routine.activeRoutine).toHaveBeenCalled();
    });
    await toForeground();
    expect(replace).not.toHaveBeenCalled();
  });

  it('una rutina que aún no ha empezado no suena; al llegar el día, sí', async () => {
    repository.list.mockResolvedValue([reminder('r1')]);
    routine.activeRoutine.mockResolvedValue({ ...ROUTINE, startsOn: '2026-12-10' });
    await openApp();
    await waitFor(() => {
      expect(onDevice()).toEqual([]);
    });

    jest.setSystemTime(new Date(2026, 11, 10, 8, 0, 0));
    await toForeground();
    await waitFor(() => {
      expect(onDevice()).toEqual(['workout:18:30:1', 'workout:18:30:4']);
    });
  });

  it('al volver a la app relee el día del check-in y lo que se cambió en otro móvil', async () => {
    repository.list.mockResolvedValue([reminder('r1', { kind: 'checkin', time: '09:00' })]);
    repository.checkinWeekday.mockResolvedValue(3);
    await openApp();
    await waitFor(() => {
      expect(onDevice()).toEqual(['checkin:09:00:3']);
    });

    repository.list.mockResolvedValue([reminder('r1', { kind: 'checkin', time: '10:00' })]);
    repository.checkinWeekday.mockResolvedValue(5);
    await toForeground();
    await waitFor(() => {
      expect(onDevice()).toEqual(['checkin:10:00:5']);
    });
  });

  it('sin permiso no programa; al volver con él, sí', async () => {
    permission.mockResolvedValue('denied');
    repository.list.mockResolvedValue([reminder('r1')]);
    await openApp();
    await waitFor(() => {
      expect(repository.checkinWeekday).toHaveBeenCalled();
    });
    await toForeground();
    expect(replace).not.toHaveBeenCalled();

    permission.mockResolvedValue('granted');
    await toForeground();
    await waitFor(() => {
      expect(onDevice()).toEqual(['workout:18:30:1', 'workout:18:30:4']);
    });
  });

  it('un fallo del sistema no se enseña y se reintenta al volver a la app', async () => {
    replace.mockRejectedValueOnce(new AppError('push_unavailable'));
    repository.list.mockResolvedValue([reminder('r1')]);
    await openApp();
    await waitFor(() => {
      expect(replace).toHaveBeenCalledTimes(1);
    });
    expect(useToastStore.getState().toast).toBeNull();

    await toForeground();
    await waitFor(() => {
      expect(replace).toHaveBeenCalledTimes(2);
    });
  });

  it('en la zona del cliente no se quitan; al cerrarse la sesión, sí', async () => {
    await openApp();
    await waitFor(() => {
      expect(replace).toHaveBeenCalled();
    });
    expect(clear).not.toHaveBeenCalled();

    await act(async () => {
      useSessionStore.getState().applySession(null);
    });
    await waitFor(() => {
      expect(clear).toHaveBeenCalledTimes(1);
    });
  });

  it('al profesional no le suena ninguno', async () => {
    await openApp('/professional', 'professional');
    await waitFor(() => {
      expect(clear).toHaveBeenCalledTimes(1);
    });
    expect(repository.list).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('la pantalla de recordatorios (T8.10)', () => {
  it('se entra desde los ajustes y, sin ninguno, lo dice', async () => {
    await openApp('/client/settings');
    await fireEvent.press(await screen.findByTestId('reminders-open'));
    await waitFor(() => {
      expect(screen).toHavePathname(LIST);
    });
    expect(await screen.findByTestId('reminders-empty')).toBeOnTheScreen();
    expect(screen.queryByTestId('reminders-permission')).toBeNull();
  });

  it('los enseña por hora, con los días en que sonarán de verdad', async () => {
    repository.list.mockResolvedValue([
      reminder('r1', { weekdays: [4, 5] }),
      reminder('r2', { kind: 'meal', time: '14:00' }),
      reminder('r3', { weekdays: [2], time: '20:00' }),
      reminder('r4', { kind: 'weight', time: '08:00', enabled: false }),
      reminder('r5', { kind: 'checkin', time: '09:00' }),
      reminder('r6', { kind: 'weight', time: '07:00', weekdays: [1, 3] }),
    ]);
    await openApp(LIST);
    await screen.findByTestId('reminder-r1');

    expect(
      screen.getAllByTestId(/^reminder-r\d$/).map((row) => row.props['testID'] as string),
    ).toEqual([
      'reminder-r6',
      'reminder-r4',
      'reminder-r5',
      'reminder-r2',
      'reminder-r1',
      'reminder-r3',
    ]);
    const row = (id: string) => screen.getByTestId(`reminder-${id}`);
    await waitFor(() => {
      expect(row('r1')).toHaveTextContent('Entreno · 18:30Jueves');
    });
    expect(row('r2')).toHaveTextContent('Comida · 14:00Todos los días');
    expect(row('r3')).toHaveTextContent(/No sonará: tu rutina no tiene entreno esos días\.$/);
    expect(row('r4')).toHaveTextContent('Peso · 08:00Desactivado');
    expect(row('r5')).toHaveTextContent(
      /No sonará: tu profesional no te ha asignado un check-in\.$/,
    );
    expect(row('r6')).toHaveTextContent('Peso · 07:00Lunes, Miércoles');
  });

  it.each([
    ['la dieta', () => diet.activeDiet.mockRejectedValue(new AppError('network'))],
    ['la rutina', () => routine.activeRoutine.mockRejectedValue(new AppError('network'))],
    ['el check-in', () => repository.checkinWeekday.mockRejectedValue(new AppError('network'))],
  ])('sin saber %s enseña los días elegidos, no que no sonará', async (_name, fail) => {
    fail();
    repository.list.mockResolvedValue([
      reminder('r1', { weekdays: [2] }),
      reminder('r2', { kind: 'meal' }),
      reminder('r3', { kind: 'checkin' }),
    ]);
    await openApp(LIST);

    expect(await screen.findByTestId('reminder-r1')).toHaveTextContent('Entreno · 18:30Martes');
    expect(screen.getByTestId('reminder-r2')).toHaveTextContent('Comida · 18:30Todos los días');
    expect(screen.getByTestId('reminder-r3')).toHaveTextContent(
      'Check-in · 18:30El día de tu check-in',
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it('si no se pueden leer, lo dice y se puede reintentar', async () => {
    repository.list.mockRejectedValue(new AppError('server'));
    await openApp(LIST);
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    repository.list.mockResolvedValue([reminder('r1')]);
    await fireEvent.press(retry);
    expect(await screen.findByTestId('reminder-r1')).toBeOnTheScreen();
  });

  it('con diez no deja añadir más', async () => {
    const ten = Array.from({ length: 10 }, (_, index) => reminder(`r${index}`));
    repository.list.mockResolvedValue(ten);
    await openApp(LIST);
    expect(await screen.findByTestId('reminders-full')).toHaveTextContent(/10 recordatorios/);
    expect(screen.queryByTestId('reminders-add')).toBeNull();
  });

  it('con nueve aún se puede', async () => {
    repository.list.mockResolvedValue(
      Array.from({ length: 9 }, (_, index) => reminder(`r${index}`)),
    );
    await openApp(LIST);
    expect(await screen.findByTestId('reminders-add')).toBeOnTheScreen();
    expect(screen.queryByTestId('reminders-full')).toBeNull();
  });

  it('sin permiso avisa; al activarlo aquí, los programa', async () => {
    permission.mockResolvedValue('denied');
    repository.list.mockResolvedValue([reminder('r1')]);
    await openApp(LIST);
    expect(await screen.findByTestId('reminders-permission')).toHaveTextContent(/no sonarán/);
    // Con los días ya sabidos, el anfitrión ya lo intentó sin permiso: lo que lo programa después es activarlo aquí.
    await waitFor(() => {
      expect(screen.getByTestId('reminder-r1')).toHaveTextContent(/Lunes, Jueves$/);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(replace).not.toHaveBeenCalled();

    permission.mockResolvedValue('granted');
    await fireEvent.press(screen.getByRole('button', { name: 'Activar avisos' }));
    await waitFor(() => {
      expect(screen.queryByTestId('reminders-permission')).toBeNull();
    });
    expect(request).toHaveBeenCalledWith('Avisos de evocoach');
    await waitFor(() => {
      expect(onDevice()).toEqual(['workout:18:30:1', 'workout:18:30:4']);
    });
  });

  it('con el permiso bloqueado manda a los ajustes del móvil, y al volver se da cuenta', async () => {
    permission.mockResolvedValue('blocked');
    await openApp(LIST);
    await fireEvent.press(await screen.findByTestId('reminders-permission-action'));
    expect(openSystemSettings).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();

    permission.mockResolvedValue('granted');
    await toForeground();
    await waitFor(() => {
      expect(screen.queryByTestId('reminders-permission')).toBeNull();
    });
  });

  it('si no lo concede, el aviso sigue; si el sistema falla, lo dice', async () => {
    permission.mockResolvedValue('denied');
    request.mockResolvedValue('denied');
    await openApp(LIST);
    await fireEvent.press(await screen.findByTestId('reminders-permission-action'));
    expect(screen.getByTestId('reminders-permission')).toBeOnTheScreen();
    expect(replace).not.toHaveBeenCalled();

    request.mockRejectedValue(new AppError('push_unavailable'));
    await fireEvent.press(screen.getByTestId('reminders-permission-action'));
    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
  });

  it('en un móvil que no arranca apps cerradas dice cómo activarlo y abre los ajustes', async () => {
    blocksAutostart.mockReturnValue(true);
    await openApp(LIST);

    expect(await screen.findByTestId('reminders-autostart')).toHaveTextContent(/Inicio automático/);
    await fireEvent.press(screen.getByTestId('reminders-autostart-action'));
    expect(openSystemSettings).toHaveBeenCalledTimes(1);
  });

  it('en los demás no lo dice', async () => {
    await openApp(LIST);
    await screen.findByTestId('reminders-empty');
    expect(screen.queryByTestId('reminders-autostart')).toBeNull();
  });

  it('sin permiso, primero el permiso', async () => {
    blocksAutostart.mockReturnValue(true);
    permission.mockResolvedValue('denied');
    await openApp(LIST);
    await screen.findByTestId('reminders-permission');
    expect(screen.queryByTestId('reminders-autostart')).toBeNull();
  });
});

describe('el formulario (T8.10)', () => {
  const save = () => fireEvent.press(screen.getByTestId('reminder-save'));

  it('crea uno, vuelve a la lista y lo programa sin esperar a otra lectura', async () => {
    await openApp(LIST);
    await screen.findByTestId('reminders-add');
    // El formulario vuelve a leer la lista: esa lectura contesta tarde, ya con el recordatorio creado, y trae la de antes.
    let answerLate: (list: readonly Reminder[]) => void = () => undefined;
    repository.list
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerLate = resolve;
        }),
      )
      .mockReturnValue(new Promise(() => undefined));
    await fireEvent.press(screen.getByTestId('reminders-add'));
    await screen.findByTestId('reminder-time');
    const reads = repository.list.mock.calls.length;
    expect(screen.queryByTestId('reminder-enabled')).toBeNull();
    expect(screen.queryByTestId('reminder-remove')).toBeNull();

    await fireEvent.press(screen.getByTestId('reminder-kind-weight'));
    await fireEvent.changeText(screen.getByTestId('reminder-time'), '730');
    for (const day of [1, 2, 3, 4, 5, 6]) {
      await fireEvent.press(screen.getByTestId(`reminder-weekday-${day}`));
    }
    await save();

    await waitFor(() => {
      expect(screen).toHavePathname(LIST);
    });
    expect(repository.create).toHaveBeenCalledWith('u-1', {
      kind: 'weight',
      time: '07:30',
      weekdays: [7],
      enabled: true,
    });
    expect(await screen.findByTestId('reminder-nuevo')).toHaveTextContent('Peso · 07:30Domingo');
    await waitFor(() => {
      expect(onDevice()).toEqual(['weight:07:30:7']);
    });
    await act(async () => {
      answerLate([]);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('reminder-nuevo')).toBeOnTheScreen();
    // Y se vuelve a leer del servidor, por si algo cambió desde otro móvil.
    expect(repository.list.mock.calls.length).toBeGreaterThan(reads);
  });

  it('dice qué falta al intentar guardar, no antes, y no envía nada', async () => {
    await openApp(LIST);
    await fireEvent.press(await screen.findByTestId('reminders-add'));
    await screen.findByTestId('reminder-time');
    for (const day of [1, 2, 3, 4, 5, 6, 7]) {
      await fireEvent.press(screen.getByTestId(`reminder-weekday-${day}`));
    }
    expect(screen.queryByText('Escribe una hora.')).toBeNull();
    expect(screen.queryByText('Elige al menos un día.')).toBeNull();

    await save();
    expect(screen.getByText('Escribe una hora.')).toBeOnTheScreen();
    expect(screen.getByText('Elige al menos un día.')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('reminder-time'), '99');
    expect(screen.getByText('Escribe una hora válida, por ejemplo 18:30.')).toBeOnTheScreen();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('en el check-in no se eligen días', async () => {
    await openApp(LIST);
    await fireEvent.press(await screen.findByTestId('reminders-add'));
    expect(await screen.findByTestId('reminder-weekdays')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('reminder-kind-checkin'));
    expect(screen.queryByTestId('reminder-weekdays')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('reminder-time'), '9');
    await save();
    await waitFor(() => {
      expect(repository.create).toHaveBeenCalledWith('u-1', {
        kind: 'checkin',
        time: '09:00',
        weekdays: null,
        enabled: true,
      });
    });
  });

  it('cambia uno: abre con lo suyo, se puede desactivar y deja de sonar', async () => {
    repository.list.mockResolvedValue([reminder('r1', { weekdays: [1] })]);
    await openApp(LIST);
    await fireEvent.press(await screen.findByTestId('reminder-r1'));
    expect(await screen.findByTestId('reminder-time')).toHaveDisplayValue('18:30');
    expect(screen.getByTestId('reminder-weekday-1')).toBeChecked();
    expect(screen.getByTestId('reminder-weekday-2')).not.toBeChecked();
    expect(screen.getByTestId('reminder-kind-workout')).toBeChecked();
    // La lectura de después no contesta: lo que se ve y lo que suena sale de lo que confirmó el servidor.
    repository.list.mockReturnValue(new Promise(() => undefined));

    await fireEvent.press(screen.getByTestId('reminder-enabled'));
    await save();
    await waitFor(() => {
      expect(screen).toHavePathname(LIST);
    });
    expect(repository.update).toHaveBeenCalledWith('r1', {
      kind: 'workout',
      time: '18:30',
      weekdays: [1],
      enabled: false,
    });
    expect(screen.getAllByTestId(/^reminder-r\d$/)).toHaveLength(1);
    await waitFor(() => {
      expect(onDevice()).toEqual([]);
    });
  });

  it('borra uno', async () => {
    repository.list.mockResolvedValue([reminder('r1'), reminder('r2', { time: '20:00' })]);
    await openApp(LIST);
    await fireEvent.press(await screen.findByTestId('reminder-r1'));
    await screen.findByTestId('reminder-remove');
    repository.list.mockReturnValue(new Promise(() => undefined));
    await fireEvent.press(screen.getByTestId('reminder-remove'));
    await waitFor(() => {
      expect(screen).toHavePathname(LIST);
    });
    expect(repository.remove).toHaveBeenCalledWith('r1');
    await waitFor(() => {
      expect(screen.queryByTestId('reminder-r1')).toBeNull();
    });
    expect(screen.getByTestId('reminder-r2')).toBeOnTheScreen();
  });

  it('si falla, avisa, conserva lo escrito y «Reintentar» lo guarda', async () => {
    repository.create.mockRejectedValueOnce(new AppError('network'));
    await openApp(LIST);
    await fireEvent.press(await screen.findByTestId('reminders-add'));
    await fireEvent.changeText(await screen.findByTestId('reminder-time'), '18:30');
    await save();
    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    expect(screen.getByTestId('reminder-time')).toHaveDisplayValue('18:30');

    await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
    await waitFor(() => {
      expect(screen).toHavePathname(LIST);
    });
    expect(repository.create).toHaveBeenCalledTimes(2);
  });

  it('dos pulsaciones seguidas guardan una sola vez', async () => {
    await openApp(LIST);
    await fireEvent.press(await screen.findByTestId('reminders-add'));
    await fireEvent.changeText(await screen.findByTestId('reminder-time'), '18:30');
    const press = screen.getByTestId('reminder-save').props.onClick as (event: object) => void;
    await act(async () => {
      press({ stopPropagation: jest.fn() });
      press({ stopPropagation: jest.fn() });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen).toHavePathname(LIST);
    });
    expect(repository.create).toHaveBeenCalledTimes(1);
  });

  it('un enlace a uno que ya no existe lo dice', async () => {
    await openApp('/client/reminders/otro');
    expect(await screen.findByTestId('reminder-gone')).toBeOnTheScreen();
    expect(screen.queryByTestId('reminder-save')).toBeNull();
  });
});
