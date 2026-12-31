import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import '@/core/i18n';
import '@/features/today';
import '@/features/tracking';
import '@/features/week';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { mealCompletionsRepository } from '@/features/today/data/meal-completions-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import type { TodayMeal, TodayPlan } from '@/features/today/domain/today-plan';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn(), endLink: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: {
    forDate: jest.fn(),
    forPeriod: jest.fn(),
    markDone: jest.fn(),
    unmark: jest.fn(),
  },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: { weightHistory: jest.fn(), measurementHistory: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: {
    openFor: jest.fn(),
    recentCompleted: jest.fn(),
    completedDays: jest.fn(),
  },
}));

const diet = jest.mocked(todayRepository);
const completions = jest.mocked(mealCompletionsRepository);
const routine = jest.mocked(routineRepository);
const sessions = jest.mocked(workoutSessionsRepository);
const body = jest.mocked(bodyMeasurementsRepository);

const meal = (id: string, mealType: TodayMeal['mealType'], kcal: number): TodayMeal => ({
  id,
  position: 0,
  mealType,
  label: null,
  items: [
    {
      id: `${id}-i`,
      position: 0,
      foodName: `Alimento ${id}`,
      quantityG: 100,
      kcal,
      proteinG: 20,
      carbsG: 50,
      fatG: 10,
      fiberG: 1,
    },
  ],
});
const PLAN: TodayPlan = {
  id: 'plan-1',
  name: 'Definición',
  startsOn: null,
  publishedOn: '2026-11-30',
  days: [
    {
      id: 'd1',
      position: 0,
      name: null,
      weekdays: [],
      meals: [meal('m1', 'breakfast', 300), meal('m2', 'lunch', 700)],
    },
  ],
};

beforeEach(() => {
  // Miércoles 9 de diciembre de 2026.
  jest.useFakeTimers({ now: new Date(2026, 11, 9, 12) });
  mockNativeSettings();
  useSessionStore.setState(LOADING_SESSION);
  jest.mocked(onboardingRepository).readState.mockResolvedValue({
    completed: true,
    role: 'client',
  });
  jest.mocked(linksRepository).myProfessional.mockResolvedValue({
    linkId: 'l1',
    startedAt: '2026-12-01T10:00:00Z',
    fullName: 'Ana Pérez',
    businessName: null,
  });
  diet.activeDiet.mockReset().mockResolvedValue(PLAN);
  completions.forDate.mockReset().mockResolvedValue([]);
  completions.forPeriod
    .mockReset()
    .mockResolvedValue([{ mealId: 'm1', localDate: '2026-12-07', status: 'done' }]);
  completions.markDone.mockReset().mockResolvedValue(undefined);
  routine.activeRoutine.mockReset().mockResolvedValue({
    id: 'r1',
    name: 'Fuerza',
    startsOn: null,
    publishedOn: '2026-11-30',
    days: [1, 5].map((weekday, position) => ({
      id: `w${weekday}`,
      position,
      name: null,
      weekdays: [weekday],
      exercises: [],
    })),
  });
  sessions.openFor.mockReset().mockResolvedValue(null);
  sessions.recentCompleted.mockReset().mockResolvedValue([]);
  sessions.completedDays.mockReset().mockResolvedValue(['2026-12-07']);
  body.weightHistory.mockReset().mockResolvedValue([
    { id: 'p2', localDate: '2026-12-08', valueKg: 72.1 },
    { id: 'p1', localDate: '2026-12-01', valueKg: 72.4 },
  ]);
});

async function openToday() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
}

describe('el resumen de «Hoy» (ADR 0105)', () => {
  it('dice lo que queda del día y cambia al marcar una comida', async () => {
    await openToday();

    const card = within(await screen.findByTestId('day-summary'));
    expect(card.getByLabelText('Te quedan 1000 kcal de la dieta de hoy')).toBeOnTheScreen();
    expect(card.getByText('0 de 2 comidas')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('checkbox', { name: /Desayuno/u }));

    expect(await card.findByLabelText('Te quedan 700 kcal de la dieta de hoy')).toBeOnTheScreen();
    expect(card.getByText('300 de 1000 kcal')).toBeOnTheScreen();
    expect(card.getByText('1 de 2 comidas')).toBeOnTheScreen();
    expect(card.getByLabelText('Proteínas: 20 de 40 gramos')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('checkbox', { name: /«Comida»/u }));
    expect(await card.findByText('Todas las comidas hechas')).toBeOnTheScreen();
  });

  it('dice la semana con palabras y cuenta los entrenos', async () => {
    await openToday();

    const card = within(await screen.findByTestId('week-summary'));
    expect(card.getByText('1 de 2 entrenos')).toBeOnTheScreen();
    const { accessibilityLabel } = card.getByTestId('week-summary-days').props as {
      accessibilityLabel: string;
    };
    expect(accessibilityLabel.split('. ')).toEqual([
      expect.stringMatching(/^Lunes.*7: Entreno hecho, 1 de 2 comidas$/u),
      expect.stringMatching(/^Martes.*8: Descanso, 0 de 2 comidas$/u),
      expect.stringMatching(/^Miércoles.*9: Descanso, 0 de 2 comidas$/u),
      expect.stringMatching(/^Jueves.*10: Descanso, 2 comidas$/u),
      expect.stringMatching(/^Viernes.*11: Entreno por hacer, 2 comidas$/u),
      expect.stringMatching(/^Sábado.*12: Descanso, 2 comidas$/u),
      expect.stringMatching(/^Domingo.*13: Descanso, 2 comidas$/u),
    ]);
  });

  it('enseña el último peso y su cambio', async () => {
    await openToday();

    const card = within(await screen.findByTestId('weight-summary'));
    expect(card.getByText('72,1 kg')).toBeOnTheScreen();
    expect(card.getByText('Has bajado 0,3 kg desde el 1 de diciembre de 2026.')).toBeOnTheScreen();
    expect(
      card.getByTestId('weight-summary-line', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });

  it('el resumen va antes de las comidas y su profesional, al final; sin dieta, el profesional va primero', async () => {
    await openToday();
    await screen.findByTestId('weight-summary');
    await screen.findByText('Ana Pérez');
    const order = (...texts: string[]) => {
      const all = JSON.stringify(screen.toJSON());
      return texts.map((text) => all.indexOf(text));
    };
    const shown = order(
      '"day-summary"',
      '"week-summary"',
      '"weight-summary"',
      'Alimento m1',
      'Ana',
    );
    expect(shown.every((at) => at >= 0)).toBe(true);
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
    await screen.unmount();

    diet.activeDiet.mockResolvedValue(null);
    await openToday();
    await screen.findByText('Todavía no tienes dieta');
    await screen.findByText('Ana Pérez');
    const [professional, none] = order('Ana Pérez', 'Todavía no tienes dieta');
    expect(professional).toBeLessThan(none ?? -1);
    expect(screen.queryByTestId('day-summary')).toBeNull();
  });

  it('sin peso registrado no pide uno', async () => {
    body.weightHistory.mockResolvedValue([]);
    await openToday();
    await screen.findByTestId('week-summary');
    expect(body.weightHistory).toHaveBeenCalled();
    expect(screen.queryByTestId('weight-summary')).toBeNull();
  });

  it('si no se sabe qué hay marcado no dice que quede todo; la semana y el peso que fallan no estorban', async () => {
    completions.forDate.mockRejectedValue(new AppError('forbidden'));
    completions.forPeriod.mockRejectedValue(new AppError('forbidden'));
    body.weightHistory.mockRejectedValue(new AppError('forbidden'));
    await openToday();

    expect(
      await screen.findByText(/No se ha podido leer lo que llevas marcado hoy/u),
    ).toBeOnTheScreen();
    for (const id of ['day-summary', 'week-summary', 'weight-summary']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(screen.getAllByRole('button', { name: 'Reintentar' })).toHaveLength(1);
  });
});
