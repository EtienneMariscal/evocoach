import type { UseQueryResult } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import type { AppErrorCode } from '@/core/errors';
import { queryFailureCode, useRetryRead } from '@/core/query';
import {
  useClientDiet,
  useClientMealMarks,
  useLocalToday,
  useMealMarks,
  useRefreshClientDayOnFocus,
  useRefreshTodayOnFocus,
  useTodayPlan,
  type MealMark,
  type TodayPlan,
} from '@/features/today';
import {
  useActiveRoutine,
  useClientRoutine,
  useClientWorkoutDays,
  useCompletedWorkoutDays,
  useRefreshClientWorkoutsOnFocus,
  useRefreshCompletedDaysOnFocus,
  useRefreshRoutineOnFocus,
  type WorkoutPlan,
} from '@/features/workouts';

import { activityPeriod, buildActivity } from '../domain/activity';
import { buildWeek, weekPeriods, type WeekView } from '../domain/week';

export type WeekState =
  /** Falta leer algo del plan o de lo registrado, y aún no ha fallado. */
  | { readonly kind: 'loading' }
  /** Falta algo y no se ha podido leer (también sin red: la lectura se reanuda sola al volver la conexión). */
  | { readonly kind: 'failed'; readonly code: AppErrorCode }
  | {
      readonly kind: 'ready';
      readonly week: WeekView;
      readonly hasDiet: boolean;
      readonly hasRoutine: boolean;
      /** El error del último refresco que falló teniendo ya datos (la pantalla enseña los viejos y avisa), o `null`. */
      readonly refreshError: unknown;
    };

type Sources = {
  readonly diet: UseQueryResult<TodayPlan | null>;
  readonly routine: UseQueryResult<WorkoutPlan | null>;
  readonly marks: UseQueryResult<readonly MealMark[]>;
  readonly trained: UseQueryResult<readonly string[]>;
};

/** Reparte en la semana de `today` lo que dan las cuatro lecturas, vengan de quien vengan. */
function useWeekFrom(today: string, { diet, routine, marks, trained }: Sources) {
  const week = useMemo(
    () =>
      diet.data === undefined ||
      routine.data === undefined ||
      marks.data === undefined ||
      trained.data === undefined
        ? undefined
        : buildWeek({
            today,
            diet: diet.data,
            routine: routine.data,
            meals: marks.data,
            workoutDays: trained.data,
          }),
    [today, diet.data, routine.data, marks.data, trained.data],
  );

  // `refetch` es estable: así `retry` también lo es y la pantalla puede ponerlo en las dependencias de sus efectos.
  const retryRead = useRetryRead();
  const { refetch: refetchDiet } = diet;
  const { refetch: refetchRoutine } = routine;
  const { refetch: refetchMarks } = marks;
  const { refetch: refetchTrained } = trained;
  const retry = useCallback(() => {
    for (const refetch of [refetchDiet, refetchRoutine, refetchMarks, refetchTrained]) {
      void retryRead(refetch);
    }
  }, [retryRead, refetchDiet, refetchRoutine, refetchMarks, refetchTrained]);

  let state: WeekState;
  if (week === undefined) {
    // El primer fallo de lo que aún no tiene datos; si ninguno ha fallado, sigue leyendo.
    const code = [diet, routine, marks, trained].reduce<AppErrorCode | null>(
      (found, query) => found ?? queryFailureCode(query),
      null,
    );
    state = code === null ? { kind: 'loading' } : { kind: 'failed', code };
  } else if (week === null) {
    state = { kind: 'failed', code: 'unknown' };
  } else {
    // Las cuatro tienen datos: una que está en error es un refresco que falló sobre datos viejos.
    const failed = [diet, routine, marks, trained].find((query) => query.isError);
    state = {
      kind: 'ready',
      week,
      hasDiet: diet.data !== null,
      hasRoutine: routine.data !== null,
      refreshError: failed === undefined ? null : failed.error,
    };
  }
  return { state, retry };
}

/**
 * La semana del plan del cliente y su adherencia (T5.9, ADR 0056): lee la dieta y la rutina vigentes, lo marcado y los entrenos
 * terminados de los últimos ocho días (los siete de la adherencia, hasta ayer, y hoy) y los reparte con el dominio. Se vuelve a
 * leer todo al recuperar el foco la pestaña (las pestañas siguen montadas) y «hoy» se recalcula con él (`useLocalToday`).
 */
export function useWeek(): { readonly state: WeekState; readonly retry: () => void } {
  const today = useLocalToday();
  const records = weekPeriods(today)?.records ?? { from: today, to: today };

  const diet = useTodayPlan();
  const routine = useActiveRoutine();
  const marks = useMealMarks(records.from, records.to);
  const trained = useCompletedWorkoutDays(records.from, records.to);
  useRefreshTodayOnFocus();
  useRefreshRoutineOnFocus();
  useRefreshCompletedDaysOnFocus();

  return useWeekFrom(today, { diet, routine, marks, trained });
}

/**
 * Lo mismo de un cliente, para su profesional (ADR 0108), y lo que ha registrado en las últimas doce semanas. Lo registrado se lee una sola vez,
 * con el periodo largo: la semana solo cuenta los días que le tocan. «Hoy» es el día del móvil del profesional.
 */
export function useClientWeek(clientId: string) {
  const today = useLocalToday();
  const { from, to } = activityPeriod(today) ?? { from: today, to: today };

  const diet = useClientDiet(clientId);
  const routine = useClientRoutine(clientId);
  const marks = useClientMealMarks(clientId, from, to);
  const trained = useClientWorkoutDays(clientId, from, to);
  useRefreshClientDayOnFocus(clientId);
  useRefreshClientWorkoutsOnFocus(clientId);

  const activity = useMemo(
    () => buildActivity({ today, meals: marks.data ?? [], workoutDays: trained.data ?? [] }),
    [today, marks.data, trained.data],
  );
  // Solo vale con la semana lista (`state.kind === 'ready'`): antes puede faltar algo por leer.
  return { ...useWeekFrom(today, { diet, routine, marks, trained }), activity };
}
