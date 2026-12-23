import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { AppError } from '@/core/errors';
import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';
import { useTodayPlan } from '@/features/today';
import { useActiveRoutine } from '@/features/workouts';

import { remindersRepository } from '../data/reminders-repository';
import { sortReminders, type Reminder, type ReminderInput } from '../domain/reminder';
import { reminderDays, type ReminderDays } from '../domain/schedule';

const keys = userQueryKeys('reminders');
const listKey = (userId: string) => keys.scoped(userId, 'list');
const checkinWeekdayKey = (userId: string) => keys.scoped(userId, 'checkin-weekday');

/** Los recordatorios de la cuenta con sesión, por hora. Se guardan en la caché cifrada del móvil: sin conexión también se leen. */
export function useReminders() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: listKey(userId ?? ''),
    queryFn:
      userId === undefined
        ? skipToken
        : async () => sortReminders(await remindersRepository.list(userId)),
  });
}

function useCheckinWeekday() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: checkinWeekdayKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => remindersRepository.checkinWeekday(userId),
  });
}

/**
 * Vuelve a leer los recordatorios (se pudieron cambiar en otro móvil) y el día del check-in (lo pudo cambiar el profesional). El plan no: al
 * volver a primer plano ya lo relee el snapshot (T6.8).
 */
export function useRefreshReminders(): () => void {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useCallback(() => {
    if (userId !== undefined) {
      void queryClient.invalidateQueries({ queryKey: keys.user(userId) });
    }
  }, [queryClient, userId]);
}

/**
 * Los días de la semana en que hay algo que recordar de cada tipo, según el plan vigente en `today`, o `undefined` mientras no se sepa (sin
 * datos del plan no se puede decir que no toca nada).
 */
export function useReminderDays(today: string): ReminderDays | undefined {
  const diet = useTodayPlan().data;
  const routine = useActiveRoutine().data;
  const checkinWeekday = useCheckinWeekday().data;
  return useMemo(() => {
    if (diet === undefined || routine === undefined || checkinWeekday === undefined) {
      return undefined;
    }
    return reminderDays({
      today,
      checkinWeekday,
      diet: diet && {
        startsOn: diet.startsOn,
        days: diet.days.map(({ weekdays, meals }) => ({ weekdays, hasContent: meals.length > 0 })),
      },
      routine: routine && {
        startsOn: routine.startsOn,
        days: routine.days.map(({ weekdays, exercises }) => ({
          weekdays,
          hasContent: exercises.length > 0,
        })),
      },
    });
  }, [checkinWeekday, diet, routine, today]);
}

/**
 * Cambia la lista de la caché con lo que confirmó el servidor (los avisos del móvil se reprograman sin esperar a otra lectura) y la vuelve a
 * leer. Esa lectura nueva descarta la que ya estuviera en marcha, que podría traer la lista de antes del cambio.
 */
function useListUpdate() {
  const queryClient = useQueryClient();
  return (userId: string, change: (list: readonly Reminder[]) => readonly Reminder[]): void => {
    const queryKey = listKey(userId);
    queryClient.setQueryData<readonly Reminder[]>(
      queryKey,
      (list) => list && sortReminders(change(list)),
    );
    void queryClient.invalidateQueries({ queryKey });
  };
}

/** Crea un recordatorio, o cambia el que tiene ese `id`. `save` lanza el `AppError`: el aviso sale aunque la pantalla ya se haya cerrado. */
export function useSaveReminder(id: string | null) {
  const userId = useSessionUser()?.id;
  const updateList = useListUpdate();
  const mutation = useMutation({
    mutationFn: async (input: ReminderInput) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      const reminder =
        id === null
          ? await remindersRepository.create(userId, input)
          : await remindersRepository.update(id, input);
      return { userId, reminder };
    },
    onSuccess: ({ userId: owner, reminder }) => {
      updateList(owner, (list) => [...list.filter((item) => item.id !== reminder.id), reminder]);
    },
  });
  return { save: mutation.mutateAsync, isPending: mutation.isPending };
}

export function useRemoveReminder() {
  const userId = useSessionUser()?.id;
  const updateList = useListUpdate();
  const mutation = useMutation({
    mutationFn: async (id: string) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await remindersRepository.remove(id);
      return { userId, id };
    },
    onSuccess: ({ userId: owner, id }) => {
      updateList(owner, (list) => list.filter((item) => item.id !== id));
    },
  });
  return { remove: mutation.mutateAsync, isPending: mutation.isPending };
}
