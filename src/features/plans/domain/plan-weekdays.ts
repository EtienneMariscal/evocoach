import { WEEKDAYS, type Weekday } from '@/core/utils/local-date';

/**
 * Los días de la semana de un plan (ADR 0089). TypeScript puro. La regla es la que ya aplican «Hoy», la vista semanal y la adherencia (ADR 0045,
 * 0049 y 0051): si algún día del plan tiene días de la semana, mandan ellos (toca el PRIMERO de la lista que tenga el de la fecha) y un día sin
 * ninguno no toca nunca; si ninguno los tiene, en una dieta los días se turnan y en una rutina elige el cliente.
 */
type ScheduledDay = { readonly id: string; readonly weekdays: readonly Weekday[] };

export type DaySchedule =
  /** Ningún día del plan tiene días de la semana. */
  | { readonly kind: 'free' }
  /** Otros días los tienen y este no: al cliente no le saldrá. */
  | { readonly kind: 'never' }
  /** Los suyos, de lunes a domingo, y los que en realidad se lleva un día anterior de la lista (`lost`). */
  | {
      readonly kind: 'fixed';
      readonly weekdays: readonly Weekday[];
      readonly lost: readonly { readonly weekday: Weekday; readonly dayId: string }[];
    };

/** Cuándo toca un día del plan. `days` son todos los del plan, por orden. */
export function daySchedule(days: readonly ScheduledDay[], dayId: string): DaySchedule {
  if (days.every((day) => day.weekdays.length === 0)) {
    return { kind: 'free' };
  }
  const index = days.findIndex((day) => day.id === dayId);
  const own = days[index]?.weekdays ?? [];
  if (own.length === 0) {
    return { kind: 'never' };
  }
  const before = days.slice(0, index);
  return {
    kind: 'fixed',
    weekdays: WEEKDAYS.filter((weekday) => own.includes(weekday)),
    lost: WEEKDAYS.filter((weekday) => own.includes(weekday)).flatMap((weekday) => {
      const owner = before.find((day) => day.weekdays.includes(weekday));
      return owner === undefined ? [] : [{ weekday, dayId: owner.id }];
    }),
  };
}

/** El otro día del plan que ya tiene ese día de la semana (el primero de la lista), o `null` si está libre. */
export function weekdayOwner(
  days: readonly ScheduledDay[],
  dayId: string,
  weekday: Weekday,
): string | null {
  return days.find((day) => day.id !== dayId && day.weekdays.includes(weekday))?.id ?? null;
}

/** Marca o desmarca un día de la semana. Devuelve una lista nueva, de lunes a domingo. */
export function toggleWeekday(
  weekdays: readonly Weekday[],
  weekday: Weekday,
  on: boolean,
): readonly Weekday[] {
  return WEEKDAYS.filter((day) => (day === weekday ? on : weekdays.includes(day)));
}
