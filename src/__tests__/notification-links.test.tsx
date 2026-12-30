import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter, type RenderRouterResult } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import checkinTexts from '@/core/i18n/locales/es/checkins.json';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import type { NotificationTap } from '@/core/notifications';
import { getPushPermission } from '@/core/notifications/push-device';
import { replaceDeviceReminders } from '@/core/notifications/reminder-device';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientCheckinRepository } from '@/features/checkins/data/client-checkin-repository';
import type { PendingCheckin } from '@/features/checkins/domain/pending-checkin';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { noticesRepository } from '@/features/notifications/data/notices-repository';
import type { Notice } from '@/features/notifications/domain/notification-link';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { remindersRepository } from '@/features/reminders/data/reminders-repository';
import { REMINDER_KINDS } from '@/features/reminders/domain/reminder';
import { clearReminders } from '@/features/reminders/hooks/apply-reminders';
import { todayRepository } from '@/features/today/data/today-repository';
import type { TodayPlan } from '@/features/today/domain/today-plan';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import type { WorkoutPlan } from '@/features/workouts/domain/routine';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

/** El módulo nativo: recuerda la última pulsación hasta que se le dice que la olvide, la mire alguien o no. */
const mockDevice = {
  tap: null as NotificationTap | null,
  cleared: 0,
  listeners: new Set<() => void>(),
  set(tap: NotificationTap | null) {
    mockDevice.tap = tap;
    [...mockDevice.listeners].forEach((listener) => {
      listener();
    });
  },
};
jest.mock('@/core/notifications/notification-tap', () => {
  const { useSyncExternalStore } = jest.requireActual<{
    useSyncExternalStore: <T>(
      subscribe: (listener: () => void) => () => void,
      getSnapshot: () => T,
    ) => T;
  }>('react');
  return {
    useNotificationTap: () =>
      useSyncExternalStore(
        (listener) => {
          mockDevice.listeners.add(listener);
          return () => mockDevice.listeners.delete(listener);
        },
        () => mockDevice.tap,
      ),
    clearNotificationTap: () => {
      mockDevice.cleared += 1;
      mockDevice.set(null);
    },
  };
});
jest.mock('@/core/notifications/push-device', () => ({
  PUSH_CHANNEL_ID: 'default',
  getPushPermission: jest.fn(),
  getPushDevice: () => Promise.reject(new Error('sin token')),
}));
jest.mock('@/core/notifications/reminder-device', () => ({
  replaceDeviceReminders: jest.fn(),
  clearDeviceReminders: () => Promise.resolve(),
}));
jest.mock('@/features/notifications/data/notices-repository', () => ({
  noticesRepository: { read: jest.fn() },
}));
jest.mock('@/features/reminders/data/reminders-repository', () => ({
  remindersRepository: { list: jest.fn(), checkinWeekday: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: { readState: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forPeriod: () => Promise.resolve([]) },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: {
    completedDays: () => Promise.resolve([]),
    forDay: () => Promise.resolve([]),
  },
}));
jest.mock('@/features/checkins/data/client-checkin-repository', () => ({
  clientCheckinRepository: { pending: jest.fn(), submit: jest.fn() },
}));
jest.mock('@/features/checkins/data/checkin-records-repository', () => ({
  checkinRecordsRepository: { forClient: () => Promise.resolve([]) },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: () => Promise.resolve(null) },
}));
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));

const permission = jest.mocked(getPushPermission);
const replace = jest.mocked(replaceDeviceReminders);
const notices = jest.mocked(noticesRepository);
const reminders = jest.mocked(remindersRepository);
const onboarding = jest.mocked(onboardingRepository);
const diet = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);
const checkins = jest.mocked(clientCheckinRepository);
const clients = jest.mocked(clientsRepository);

// Miércoles 9 de diciembre de 2026.
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const NOTICE = '3f1c1a52-6d0e-4a57-9a55-0c5a2f1b7e01';
const OTHER = '3f1c1a52-6d0e-4a57-9a55-0c5a2f1b7e02';
const CHECKIN = '7b0d5d7e-3a53-4d8f-8f0a-2f6f3a9d1c11';
const CLIENT = '9c2e4b1a-5f67-4c3d-b8e9-1a2b3c4d5e6f';

const CHECKIN_DUE: Notice = { kind: 'checkin_due', payload: { checkin_id: CHECKIN } };
const PLAN_PUBLISHED: Notice = { kind: 'plan_published', payload: { plan_id: OTHER } };
const CLIENT_INACTIVE: Notice = { kind: 'client_inactive', payload: { client_id: CLIENT } };

const PENDING: PendingCheckin = {
  id: CHECKIN,
  dueOn: '2026-12-09',
  templateId: 't-1',
  questions: [
    {
      id: 'energy',
      templateId: 't-1',
      position: 0,
      type: 'scale',
      label: 'Energía',
      help: null,
      required: true,
      config: {},
    },
  ],
};

const DIET: TodayPlan = {
  id: 'plan-1',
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
const ROUTINE: WorkoutPlan = {
  id: 'plan-2',
  name: 'Fuerza',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [
    {
      id: 'd1',
      position: 0,
      name: null,
      weekdays: [],
      exercises: [
        {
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
        },
      ],
    },
  ],
};

type Role = 'client' | 'professional';

const signIn = (role: Role) => {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role });
};

async function openApp(role: Role, path: string = `/${role}`) {
  signIn(role);
  const app = await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
  if (path !== `/${role}`) {
    await testRouter.navigate(path);
  }
  return app;
}

async function tap(data: unknown) {
  await act(async () => {
    mockDevice.set({ data });
    await jest.advanceTimersByTimeAsync(0);
  });
}
const tapNotice = (id: string = NOTICE) => tap({ notificationId: id });

const settle = () => act(() => jest.advanceTimersByTimeAsync(50));

/** Cuántas copias de las pestañas hay en la pila de la zona. */
function tabCopies(zone: Role): number {
  type Node = { name: string; state?: { routes: Node[] } };
  const find = (nodes: readonly Node[]): Node | undefined =>
    nodes.find((node) => node.name === zone) ??
    nodes.map((node) => find(node.state?.routes ?? [])).find((node) => node !== undefined);
  const root = (screen as unknown as RenderRouterResult).getRouterState() as unknown as {
    routes: Node[];
  };
  return (find(root.routes)?.state?.routes ?? []).filter((route) => route.name === '(tabs)').length;
}

beforeEach(async () => {
  mockNativeSettings();
  jest.setSystemTime(NOW);
  mockDevice.tap = null;
  mockDevice.cleared = 0;
  mockDevice.listeners.clear();
  permission.mockReset().mockResolvedValue('granted');
  replace.mockReset().mockResolvedValue(undefined);
  await clearReminders();
  notices.read.mockReset().mockResolvedValue(null);
  reminders.list.mockReset().mockResolvedValue([]);
  reminders.checkinWeekday.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  diet.activeDiet.mockReset().mockResolvedValue(DIET);
  routine.activeRoutine.mockReset().mockResolvedValue(ROUTINE);
  checkins.pending.mockReset().mockResolvedValue(PENDING);
  clients.list.mockReset().mockResolvedValue([]);
  clients.get.mockReset().mockResolvedValue({
    clientId: CLIENT,
    linkId: 'l-1',
    fullName: 'Ana',
    startedAt: '2026-11-01',
  });
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('pulsar un aviso del servidor (T8.11)', () => {
  it('el de un check-in abre SU formulario, y atrás vuelve a donde se estaba', async () => {
    notices.read.mockResolvedValue(CHECKIN_DUE);
    await openApp('client', '/client/progress');

    await tapNotice();

    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
    expect(notices.read).toHaveBeenCalledWith('u-1', NOTICE);
    expect(await screen.findByTestId('checkin-send')).toBeOnTheScreen();
    await testRouter.back();
    expect(screen).toHavePathname('/client/progress');
  });

  it('el formulario no dice que ya no está pendiente por lo que hubiera en la caché antes del aviso', async () => {
    checkins.pending.mockResolvedValue(null);
    notices.read.mockResolvedValue(CHECKIN_DUE);
    await openApp('client', '/client/check-in');
    expect(await screen.findByTestId('checkin-none')).toBeOnTheScreen();
    let answer: (value: PendingCheckin) => void = () => undefined;
    checkins.pending.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );

    await tapNotice();

    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
    expect(screen.queryByTestId('checkin-gone')).toBeNull();
    expect(screen.getByText(checkinTexts.client.form.loading)).toBeOnTheScreen();
    await act(async () => {
      answer(PENDING);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(await screen.findByTestId('checkin-send')).toBeOnTheScreen();
  });

  it('si el check-in no se puede leer, el formulario dice el fallo y no que ya no está pendiente', async () => {
    checkins.pending.mockResolvedValue(null);
    notices.read.mockResolvedValue(CHECKIN_DUE);
    await openApp('client', '/client/check-in');
    expect(await screen.findByTestId('checkin-none')).toBeOnTheScreen();
    checkins.pending.mockRejectedValue(new AppError('server'));

    await tapNotice();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-gone')).toBeNull();
    checkins.pending.mockResolvedValue(PENDING);
    await fireEvent.press(screen.getByRole('button', { name: checkinTexts.client.form.retry }));
    expect(await screen.findByTestId('checkin-send')).toBeOnTheScreen();
  });

  it('el de un plan vuelve a la pestaña Plan sin apilar otra copia de las pestañas', async () => {
    notices.read.mockResolvedValue(PLAN_PUBLISHED);
    await openApp('client', '/client/weight/new');
    expect(screen).toHavePathname('/client/weight/new');

    await tapNotice();

    await waitFor(() => {
      expect(screen).toHavePathname('/client/plan');
    });
    expect(tabCopies('client')).toBe(1);
  });

  it('si el tipo basta, abre Plan al momento: sin leer el aviso, y por tanto sin esperar a la red', async () => {
    notices.read.mockReturnValue(new Promise(() => undefined));
    await openApp('client', '/client/progress');

    await tap({ notificationId: NOTICE, type: 'plan_published' });

    expect(screen).toHavePathname('/client/plan');
    expect(notices.read).not.toHaveBeenCalled();
    expect(tabCopies('client')).toBe(1);
  });

  it('y si Plan ya era la que se veía, vuelve a leer el plan', async () => {
    await openApp('client', '/client/plan');
    await settle();
    const before = diet.activeDiet.mock.calls.length;

    await tap({ notificationId: NOTICE, type: 'plan_published' });

    await waitFor(() => {
      expect(diet.activeDiet.mock.calls.length).toBe(before + 1);
    });
  });

  it('si ABRIÓ la app, llega a Plan sin leer el aviso', async () => {
    mockDevice.tap = { data: { notificationId: NOTICE, type: 'plan_published' } };
    signIn('client');

    await renderApp('/');

    await waitFor(() => {
      expect(screen).toHavePathname('/client/plan');
    });
    expect(notices.read).not.toHaveBeenCalled();
  });

  it('un tipo de la otra zona no mueve a la persona', async () => {
    await openApp('client', '/client/progress');

    await tap({ notificationId: NOTICE, type: 'invitation_redeemed' });
    await settle();

    expect(screen).toHavePathname('/client/progress');
  });

  it('el tipo de un check-in no basta: lee la fila para abrir el suyo', async () => {
    notices.read.mockResolvedValue(CHECKIN_DUE);
    await openApp('client');

    await tap({ notificationId: NOTICE, type: 'checkin_due' });

    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
    expect(notices.read).toHaveBeenCalledWith('u-1', NOTICE);
  });

  it('si la pestaña Plan ya era la que se veía, vuelve a leer el plan', async () => {
    notices.read.mockResolvedValue(PLAN_PUBLISHED);
    await openApp('client', '/client/plan');
    await settle();
    const before = diet.activeDiet.mock.calls.length;

    await tapNotice();

    await waitFor(() => {
      expect(diet.activeDiet.mock.calls.length).toBe(before + 1);
    });
    expect(screen).toHavePathname('/client/plan');
    expect(tabCopies('client')).toBe(1);
  });

  it('el de un cliente inactivo abre SU ficha, y atrás vuelve al panel', async () => {
    notices.read.mockResolvedValue(CLIENT_INACTIVE);
    await openApp('professional');

    await tapNotice();

    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT}`);
    });
    expect(clients.get).toHaveBeenCalledWith(CLIENT);
    await testRouter.back();
    expect(screen).toHavePathname('/professional');
  });

  it('al profesional no le vuelve a pedir lo que tuviera abierto (una foto quedaría anotada como vista otra vez)', async () => {
    notices.read.mockResolvedValue(CLIENT_INACTIVE);
    const { queryClient } = await openApp('professional');
    queryClient.setQueryData(['photos', 'u-1', 'access', 'f-1'], 'url');

    await tapNotice();

    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT}`);
    });
    expect(queryClient.getQueryState(['photos', 'u-1', 'access', 'f-1'])?.isInvalidated).toBe(
      false,
    );
  });

  it('estando ya en la ficha de OTRO cliente abre la suya encima; en la misma, no la repite', async () => {
    notices.read.mockResolvedValue(CLIENT_INACTIVE);
    await openApp('professional', `/professional/client/${OTHER}`);

    await tapNotice();
    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT}`);
    });
    await tapNotice();
    await settle();

    expect(screen).toHavePathname(`/professional/client/${CLIENT}`);
    await testRouter.back();
    expect(screen).toHavePathname(`/professional/client/${OTHER}`);
  });

  it('estando en el formulario de un check-in anterior, abre el nuevo y no el que se veía', async () => {
    checkins.pending.mockResolvedValue({ ...PENDING, id: OTHER });
    notices.read.mockResolvedValue(CHECKIN_DUE);
    await openApp('client', `/client/checkin/${OTHER}`);
    expect(await screen.findByTestId('checkin-send')).toBeOnTheScreen();
    const question = PENDING.questions.map((item) => ({ ...item, label: 'Descanso' }));
    checkins.pending.mockResolvedValue({ ...PENDING, questions: question });

    await tapNotice();

    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
    expect(await screen.findByText(/Descanso/)).toBeOnTheScreen();
    expect(screen.queryByText(/Energía/)).toBeNull();
  });

  it('el de un código canjeado abre la lista de clientes', async () => {
    notices.read.mockResolvedValue({ kind: 'invitation_redeemed', payload: {} });
    await openApp('professional');

    await tapNotice();

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/clients');
    });
    expect(tabCopies('professional')).toBe(1);
  });

  it('si el aviso ABRIÓ la app, espera a saber quién es y deja el inicio debajo', async () => {
    notices.read.mockResolvedValue(CHECKIN_DUE);
    mockDevice.tap = { data: { notificationId: NOTICE } };
    signIn('client');

    await renderApp('/');

    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
    await testRouter.back();
    expect(screen).toHavePathname('/client');
  });

  it('sin sesión, espera a que se inicie', async () => {
    notices.read.mockResolvedValue(CHECKIN_DUE);
    mockDevice.tap = { data: { notificationId: NOTICE } };
    useSessionStore.getState().applySession(null);
    await renderApp('/');
    await waitFor(() => {
      expect(screen).toHavePathname('/login');
    });
    expect(notices.read).not.toHaveBeenCalled();
    expect(mockDevice.cleared).toBe(0);

    await act(async () => {
      signIn('client');
      await jest.advanceTimersByTimeAsync(0);
    });

    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
  });

  it('cada pulsación se atiende una vez, y otra pulsación del mismo aviso vuelve a abrirlo', async () => {
    notices.read.mockResolvedValue(CHECKIN_DUE);
    await openApp('client');

    await tapNotice();
    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
    expect(mockDevice.cleared).toBe(1);
    expect(notices.read).toHaveBeenCalledTimes(1);
    await testRouter.back();
    await settle();
    expect(screen).toHavePathname('/client');

    await tapNotice();
    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
    expect(notices.read).toHaveBeenCalledTimes(2);
  });

  it.each<[string, Notice | null]>([
    ['de otra cuenta (la base no lo da)', null],
    ['de un tipo que esta versión no conoce', { kind: 'chat_message', payload: {} }],
    ['de una pantalla de la otra zona', CLIENT_INACTIVE],
    ['de una pestaña de la otra zona', { kind: 'invitation_redeemed', payload: {} }],
  ])('uno %s deja a la persona donde estaba, sin avisos de error', async (_name, notice) => {
    notices.read.mockResolvedValue(notice);
    await openApp('client', '/client/progress');

    await tapNotice();
    await settle();

    expect(notices.read).toHaveBeenCalledTimes(1);
    expect(screen).toHavePathname('/client/progress');
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('si no se puede leer, avisa con el texto del fallo y «Reintentar» lo abre', async () => {
    notices.read.mockRejectedValueOnce(new AppError('network')).mockResolvedValue(CHECKIN_DUE);
    await openApp('client');

    await tapNotice();

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    expect(screen).toHavePathname('/client');
    await act(async () => {
      useToastStore.getState().toast?.onRetry?.();
      await jest.advanceTimersByTimeAsync(0);
    });
    await waitFor(() => {
      expect(screen).toHavePathname(`/client/checkin/${CHECKIN}`);
    });
  });

  it('si se pulsa otro mientras se lee el primero, manda el último', async () => {
    let first: (notice: Notice) => void = () => undefined;
    notices.read.mockImplementation((_userId, id) =>
      id === NOTICE
        ? new Promise((resolve) => {
            first = resolve;
          })
        : Promise.resolve(PLAN_PUBLISHED),
    );
    await openApp('client');

    await tapNotice(NOTICE);
    await tapNotice(OTHER);
    await waitFor(() => {
      expect(screen).toHavePathname('/client/plan');
    });
    await act(async () => {
      first(CHECKIN_DUE);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(screen).toHavePathname('/client/plan');
  });

  it.each<[string, (settleRead: { ok: () => void; fail: () => void }) => void]>([
    ['llega', ({ ok }) => ok()],
    ['falla', ({ fail }) => fail()],
  ])('si la sesión se cierra mientras se lee y luego %s, no pasa nada', async (_name, finish) => {
    let ok: () => void = () => undefined;
    let fail: () => void = () => undefined;
    notices.read.mockReturnValue(
      new Promise((resolve, reject) => {
        ok = () => {
          resolve(CHECKIN_DUE);
        };
        fail = () => {
          reject(new AppError('network'));
        };
      }),
    );
    await openApp('client');
    await tapNotice();

    await act(async () => {
      useSessionStore.getState().applySession(null);
      await jest.advanceTimersByTimeAsync(0);
    });
    await waitFor(() => {
      expect(screen).toHavePathname('/login');
    });
    await act(async () => {
      finish({ ok, fail });
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(screen).toHavePathname('/login');
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('unos datos que no son de evocoach solo abren la app', async () => {
    await openApp('client', '/client/progress');

    await tap({ url: '/client/plan' });
    await settle();

    expect(mockDevice.cleared).toBe(1);
    expect(notices.read).not.toHaveBeenCalled();
    expect(screen).toHavePathname('/client/progress');
  });
});

describe('pulsar un recordatorio de este móvil', () => {
  const TARGETS = {
    meal: '/client',
    workout: '/client',
    weight: '/client/weight/new',
    checkin: '/client/check-in',
  } as const;

  it.each(REMINDER_KINDS)(
    'el de «%s», tal como se programa, abre su pantalla sin leer nada',
    async (kind) => {
      reminders.list.mockResolvedValue([
        { id: 'r1', kind, time: '18:30', weekdays: null, enabled: true },
      ]);
      reminders.checkinWeekday.mockResolvedValue(3);
      await openApp('client', '/client/progress');
      await waitFor(() => {
        expect(replace).toHaveBeenCalled();
      });
      const scheduled = replace.mock.calls.at(-1)?.[0][0];

      await tap(scheduled?.data);

      await waitFor(() => {
        expect(screen).toHavePathname(TARGETS[kind]);
      });
      expect(notices.read).not.toHaveBeenCalled();
      expect(tabCopies('client')).toBe(1);
    },
  );

  it('si abrió la app, lleva a su pantalla con el inicio debajo', async () => {
    mockDevice.tap = { data: { reminder: 'weight' } };
    signIn('client');

    await renderApp('/');

    await waitFor(() => {
      expect(screen).toHavePathname('/client/weight/new');
    });
    await testRouter.back();
    expect(screen).toHavePathname('/client');
  });

  it('uno que quedó en la barra del móvil no hace nada en la zona del profesional', async () => {
    await openApp('professional');

    await tap({ reminder: 'weight' });
    await settle();

    expect(mockDevice.cleared).toBe(1);
    expect(screen).toHavePathname('/professional');
  });
});
