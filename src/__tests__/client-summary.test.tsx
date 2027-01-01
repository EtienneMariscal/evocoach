import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Con la caché de Jest fría, la primera prueba las transformaría y pasaría de su tiempo (ver `client-tracking.test.tsx`).
import '@/features/tracking';
import '@/features/week';
import { AppError } from '@/core/errors';
import { accessRepository } from '@/features/access/data/access-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { checkinRecordsRepository } from '@/features/checkins/data/checkin-records-repository';
import type { CheckinDetail } from '@/features/checkins/domain/records';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import type { PlanSummary } from '@/features/plans/domain/plan';
import { mealCompletionsRepository } from '@/features/today/data/meal-completions-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import type { TodayPlan } from '@/features/today/domain/today-plan';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import type { MeasurementEntry, MeasurementType } from '@/features/tracking/domain/measurements';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/access/data/access-repository', () => ({
  accessRepository: { list: jest.fn(), log: jest.fn() },
}));
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/checkins/data/checkin-records-repository', () => ({
  checkinRecordsRepository: { forClient: jest.fn(), read: jest.fn() },
}));
jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forPeriod: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: {
    weightHistory: jest.fn(),
    measurementHistory: jest.fn(),
    recentMeasurements: jest.fn(),
  },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { history: jest.fn(), completedDays: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: { readState: jest.fn() },
}));

const access = jest.mocked(accessRepository);
const records = jest.mocked(checkinRecordsRepository);
const plans = jest.mocked(plansRepository);
const diets = jest.mocked(todayRepository);
const marks = jest.mocked(mealCompletionsRepository);
const body = jest.mocked(bodyMeasurementsRepository);
const routines = jest.mocked(routineRepository);
const sessions = jest.mocked(workoutSessionsRepository);

// Miércoles 9 de diciembre de 2026: la semana va del lunes 7 al domingo 13.
const NOW = new Date(2026, 11, 9, 12, 0, 0);

const DIET: TodayPlan = {
  id: 'p-diet',
  name: 'Definición',
  startsOn: null,
  publishedOn: '2026-11-30',
  days: [
    {
      id: 'd1',
      position: 0,
      name: null,
      weekdays: [],
      meals: ['m1', 'm2'].map((id, position) => ({
        id,
        position,
        mealType: 'lunch',
        label: null,
        items: [],
      })),
    },
  ],
};
const CHECKIN: CheckinDetail = {
  id: 'c-2',
  clientId: 'cli-1',
  clientName: 'Ana Pérez',
  dueOn: '2026-12-04',
  status: 'submitted',
  submittedAt: '2026-12-04T10:00:00Z',
  reviewedAt: null,
  feedback: null,
  answers: [
    { questionId: 'q1', label: '¿Has comido fuera?', answer: { type: 'yes_no', value: true } },
    { questionId: 'q2', label: 'Ánimo', answer: { type: 'scale', value: 7 } },
    {
      questionId: 'q3',
      label: 'Pasos',
      answer: { type: 'number', value: 8000, unit: 'pasos' },
    },
    { questionId: 'q4', label: 'Comentario', answer: { type: 'text', value: 'Semana buena.' } },
  ],
};
const planOf = (id: string, overrides: Partial<PlanSummary> = {}): PlanSummary => ({
  id,
  kind: 'diet',
  name: `Plan ${id}`,
  status: 'active',
  clientId: 'cli-1',
  updatedAt: '2026-12-03T10:00:00Z',
  ...overrides,
});
const measure = (type: MeasurementType, localDate: string, value: number): MeasurementEntry => ({
  id: `${type}-${localDate}`,
  type,
  localDate,
  value,
});
const meal = (mealId: string, localDate: string) => ({
  mealId,
  localDate,
  status: 'done' as const,
});

async function openSummary() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  jest
    .mocked(onboardingRepository)
    .readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  await testRouter.navigate('/professional/client/cli-1');
  await screen.findByTestId('client-panel-summary');
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockNativeSettings();
  access.log.mockReset().mockResolvedValue(undefined);
  const ana = {
    linkId: 'link-1',
    clientId: 'cli-1',
    fullName: 'Ana Pérez',
    startedAt: '2026-12-01T10:00:00Z',
  };
  jest.mocked(clientsRepository).list.mockReset().mockResolvedValue([ana]);
  jest.mocked(clientsRepository).get.mockReset().mockResolvedValue(ana);
  records.forClient.mockReset().mockResolvedValue([]);
  records.read.mockReset().mockResolvedValue(CHECKIN);
  plans.list.mockReset().mockResolvedValue([]);
  diets.activeDiet.mockReset().mockResolvedValue(null);
  marks.forPeriod.mockReset().mockResolvedValue([]);
  body.weightHistory.mockReset().mockResolvedValue([]);
  body.measurementHistory.mockReset().mockResolvedValue([]);
  body.recentMeasurements.mockReset().mockResolvedValue([]);
  routines.activeRoutine.mockReset().mockResolvedValue(null);
  sessions.history.mockReset().mockResolvedValue([]);
  sessions.completedDays.mockReset().mockResolvedValue([]);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

describe('la semana y la constancia (ADR 0108)', () => {
  it('lee lo del CLIENTE, doce semanas de una vez, y enseña su semana', async () => {
    diets.activeDiet.mockResolvedValue(DIET);
    marks.forPeriod.mockResolvedValue([meal('m1', '2026-12-07'), meal('m2', '2026-12-07')]);
    sessions.completedDays.mockResolvedValue(['2026-12-08', '2026-09-21']);
    await openSummary();

    const days = await screen.findByTestId('week-summary-days');
    expect(days.props.accessibilityLabel).toMatch(
      /^Lunes 7: 2 de 2 comidas\. Martes 8: Entreno hecho, 0 de 2 comidas\./i,
    );
    expect(diets.activeDiet).toHaveBeenCalledWith('cli-1');
    expect(routines.activeRoutine).toHaveBeenCalledWith('cli-1');
    expect(marks.forPeriod.mock.calls).toEqual([['cli-1', '2026-09-21', '2026-12-09']]);
    expect(sessions.completedDays.mock.calls).toEqual([['cli-1', '2026-09-21', '2026-12-09']]);
  });

  it('la constancia dice cuántos días entrenó y cuántos marcó comidas, y los pinta', async () => {
    marks.forPeriod.mockResolvedValue([meal('m1', '2026-12-07')]);
    sessions.completedDays.mockResolvedValue(['2026-12-08', '2026-09-21']);
    await openSummary();

    expect((await screen.findByTestId('activity-grid')).props.accessibilityLabel).toBe(
      'Constancia, Últimas 12 semanas: 2 días con entreno y 1 día con comidas marcadas.',
    );
    expect(screen.getByTestId('activity-2026-12-08-trained')).toBeOnTheScreen();
    expect(screen.getByTestId('activity-2026-12-07-meals')).toBeOnTheScreen();
    expect(screen.getByTestId('activity-2026-12-10-future')).toBeOnTheScreen();
    // Sin plan vigente no hay semana que enseñar.
    expect(screen.queryByTestId('week-summary')).toBeNull();
  });

  it('si no se puede leer lo dice sin tapar el resto, y «Reintentar» lo vuelve a pedir', async () => {
    marks.forPeriod.mockRejectedValueOnce(new AppError('forbidden'));
    body.weightHistory.mockResolvedValue([{ id: 'w', localDate: '2026-12-08', valueKg: 72 }]);
    diets.activeDiet.mockResolvedValue(DIET);
    await openSummary();

    const retry = await screen.findByTestId('client-week-retry');
    expect(await screen.findByText('72 kg')).toBeOnTheScreen();
    await fireEvent.press(retry);

    expect(await screen.findByTestId('week-summary')).toBeOnTheScreen();
  });
});

describe('el peso y las medidas', () => {
  it('enseña el último peso, dicho de quien lo mira, y las medidas que tiene, con lo que cambió cada una', async () => {
    body.weightHistory.mockResolvedValue([
      { id: 'w2', localDate: '2026-12-08', valueKg: 71.5 },
      { id: 'w1', localDate: '2026-12-01', valueKg: 72 },
    ]);
    body.recentMeasurements.mockResolvedValue([
      measure('waist', '2026-12-07', 81.5),
      measure('arm', '2026-12-07', 29.5),
      measure('hip', '2026-12-06', 98),
      measure('waist', '2026-12-01', 83),
      measure('arm', '2026-12-01', 29),
      measure('body_fat_pct', '2026-11-30', 18),
      measure('body_fat_pct', '2026-11-20', 18),
    ]);
    await openSummary();

    const weight = within(await screen.findByTestId('client-weight-summary'));
    expect(await weight.findByText('71,5 kg')).toBeOnTheScreen();
    expect(weight.getByText(/^Ha bajado 0,5 kg/)).toBeOnTheScreen();
    expect(
      screen.getByTestId('client-weight-summary-line', { includeHiddenElements: true }),
    ).toBeOnTheScreen();

    const waist = await screen.findByTestId('client-measurement-waist');
    expect(within(waist).getByText('81,5 cm')).toBeOnTheScreen();
    expect(within(waist).getByText('−1,5 cm')).toBeOnTheScreen();
    expect(waist.props.accessibilityLabel).toMatch(/^Cintura\. 81,5 cm\. .*\. Ha bajado 1,5 cm/);
    expect(screen.getByTestId('client-measurement-arm')).toHaveTextContent(/\+0,5 cm$/);
    expect(screen.getByTestId('client-measurement-body_fat_pct')).toHaveTextContent(/Igual$/);
    // Una sola medida no dice ningún cambio, y un tipo sin medidas no sale.
    expect(screen.getByTestId('client-measurement-hip')).toHaveTextContent(/98 cm$/);
    expect(screen.queryByTestId('client-measurement-chest')).toBeNull();
    expect(body.recentMeasurements).toHaveBeenCalledWith('cli-1');
  });

  it('si una no se puede leer lo dice sin tapar la otra, y «Reintentar» la vuelve a pedir', async () => {
    body.weightHistory.mockResolvedValue([{ id: 'w', localDate: '2026-12-08', valueKg: 72 }]);
    body.recentMeasurements.mockRejectedValueOnce(new AppError('forbidden'));
    await openSummary();

    const retry = await screen.findByTestId('client-measurements-summary-retry');
    expect(await screen.findByText('72 kg')).toBeOnTheScreen();
    body.recentMeasurements.mockResolvedValue([measure('waist', '2026-12-07', 81.5)]);
    await fireEvent.press(retry);

    expect(await screen.findByText('81,5 cm')).toBeOnTheScreen();
  });
});

describe('el último check-in', () => {
  it('enseña el más reciente: si está por revisar, sus cifras y lo que escribió, y lo abre', async () => {
    records.forClient.mockResolvedValue([CHECKIN, { ...CHECKIN, id: 'c-1', dueOn: '2026-11-27' }]);
    await openSummary();

    const card = within(await screen.findByTestId('client-last-checkin'));
    expect(await card.findByText('«Semana buena.»')).toBeOnTheScreen();
    expect(records.read).toHaveBeenCalledWith('c-2');
    expect(card.getByTestId('client-last-checkin-status')).toHaveTextContent('Por revisar');
    expect(card.getByTestId('client-last-checkin-q2')).toHaveTextContent('Ánimo7 de 10');
    expect(card.getByTestId('client-last-checkin-q3')).toHaveTextContent('Pasos8000 pasos');
    // Un sí o no se ve en las respuestas, no aquí.
    expect(card.queryByText('¿Has comido fuera?')).toBeNull();

    await fireEvent.press(card.getByRole('button', { name: 'Ver las respuestas' }));
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkin/c-2');
    });
  });

  it('si fallan las respuestas se reintentan sin perder la fecha', async () => {
    records.forClient.mockResolvedValue([CHECKIN]);
    records.read.mockRejectedValueOnce(new AppError('forbidden'));
    await openSummary();

    await fireEvent.press(await screen.findByTestId('client-last-checkin-retry'));

    expect(await screen.findByText('«Semana buena.»')).toBeOnTheScreen();
  });
});

describe('un cliente que aún no ha registrado nada', () => {
  it('no enseña tarjetas vacías: solo cómo va y sus planes', async () => {
    await openSummary();

    expect(await screen.findByTestId('current-plan-diet')).toBeOnTheScreen();
    await waitFor(() => {
      expect(screen.queryByTestId('client-week-status')).toBeNull();
      expect(screen.queryByTestId('client-weight-summary')).toBeNull();
      expect(screen.queryByTestId('client-measurements-summary')).toBeNull();
      expect(screen.queryByTestId('client-last-checkin')).toBeNull();
    });
    expect(screen.queryByTestId('week-summary')).toBeNull();
    expect(screen.queryByTestId('activity-card')).toBeNull();
    expect(records.read).not.toHaveBeenCalled();
  });
});

describe('lo que se anota a la vista del cliente (ADR 0092)', () => {
  const logged = () =>
    access.log.mock.calls.map(([entry]) =>
      [entry.action, entry.clientId, entry.checkinId].filter(Boolean).join(' '),
    );

  it('abrir la ficha anota también el seguimiento y el check-in que enseña el resumen', async () => {
    records.forClient.mockResolvedValue([CHECKIN]);
    await openSummary();
    await screen.findByText('«Semana buena.»');

    await waitFor(() => {
      expect(logged().sort()).toEqual([
        'view_checkin cli-1 c-2',
        'view_client cli-1',
        'view_measurements cli-1',
      ]);
    });
  });

  it('un check-in que no se ha podido leer no se anota', async () => {
    records.forClient.mockResolvedValue([CHECKIN]);
    records.read.mockRejectedValue(new AppError('forbidden'));
    await openSummary();
    await screen.findByTestId('client-last-checkin-retry');

    expect(logged().filter((entry) => entry.startsWith('view_checkin'))).toEqual([]);
  });
});

describe('el botón de plan fijo abajo', () => {
  const footer = async () => within(await screen.findByTestId('client-plan-footer'));

  it('edita cada plan vigente, diciendo cuál, y está en todas las pestañas menos en Planes', async () => {
    plans.list.mockResolvedValue([planOf('r', { kind: 'routine', name: 'Fuerza' }), planOf('d')]);
    await openSummary();

    expect(
      (await footer()).getAllByRole('button').map((button) => button.props.accessibilityLabel),
    ).toEqual(['Editar dieta: Plan d', 'Editar rutina: Fuerza']);
    await fireEvent.press(screen.getByTestId('client-tab-plans'));
    expect(screen.queryByTestId('client-plan-footer')).toBeNull();
    await fireEvent.press(screen.getByTestId('client-tab-tracking'));
    await fireEvent.press((await footer()).getByText('Editar rutina'));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/r');
    });
  });

  it('sin vigentes sigue con el borrador', async () => {
    plans.list.mockResolvedValue([planOf('b', { status: 'draft' })]);
    await openSummary();

    await fireEvent.press(
      (await footer()).getByRole('button', { name: 'Editar borrador: Plan b' }),
    );

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/b');
    });
  });

  it('sin planes crea uno para ESTE cliente', async () => {
    await openSummary();

    await fireEvent.press((await footer()).getByRole('button', { name: 'Crear plan' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/new');
    });
    expect(screen).toHaveSearchParams({ clientId: 'cli-1' });
  });

  it('si no se sabe qué planes tiene no ofrece nada', async () => {
    plans.list.mockRejectedValue(new AppError('forbidden'));
    await openSummary();
    await screen.findByTestId('current-plans-retry');

    expect(screen.queryByTestId('client-plan-footer')).toBeNull();
  });
});
