import { daysBetween } from '@/core/utils/local-date';

import { WEEKDAYS, type Reminder, type ReminderKind, type Weekday } from './reminder';

/**
 * Qué días suena cada recordatorio (T8.10, ADR 0079). TypeScript puro. Manda el plan: el de entreno solo suena los días en que toca
 * entrenar, aunque la persona haya elegido más, y si el profesional cambia el plan los días cambian solos.
 */

/** Lo que hace falta de una dieta o de una rutina vigente para saber qué días de la semana tiene algo. */
export interface PlanCalendar {
  /** `YYYY-MM-DD`, si el profesional lo fijó. */
  readonly startsOn: string | null;
  /** Por su orden en el plan. Sin `weekdays`, el profesional no los fijó. */
  readonly days: readonly { readonly weekdays: readonly number[]; readonly hasContent: boolean }[];
}

/** Los días de la semana en que hay algo que recordar de cada tipo. */
export type ReminderDays = Readonly<Record<ReminderKind, readonly Weekday[]>>;

/**
 * Los días de la semana en que el plan tiene algo, con las reglas de «Hoy» (ADR 0045 y 0049): si algún día tiene días de la semana fijados,
 * cada día de la semana es del PRIMERO que lo incluye; si ninguno los tiene (la dieta rota, el entreno se elige), puede tocar cualquiera.
 * Sin plan, o antes de que empiece, ninguno.
 */
export function planWeekdays(plan: PlanCalendar | null, today: string): readonly Weekday[] {
  if (plan === null || (plan.startsOn !== null && (daysBetween(today, plan.startsOn) ?? 0) > 0)) {
    return [];
  }
  if (plan.days.every((day) => day.weekdays.length === 0)) {
    return plan.days.some((day) => day.hasContent) ? WEEKDAYS : [];
  }
  return WEEKDAYS.filter(
    (weekday) => plan.days.find((day) => day.weekdays.includes(weekday))?.hasContent === true,
  );
}

export function reminderDays(input: {
  readonly today: string;
  readonly diet: PlanCalendar | null;
  readonly routine: PlanCalendar | null;
  /** El día del check-in que puso el profesional, o `null` sin cuestionario asignado. */
  readonly checkinWeekday: Weekday | null;
}): ReminderDays {
  return {
    meal: planWeekdays(input.diet, input.today),
    workout: planWeekdays(input.routine, input.today),
    weight: WEEKDAYS,
    checkin: input.checkinWeekday === null ? [] : [input.checkinWeekday],
  };
}

/** Los días en que un recordatorio suena de verdad: los elegidos en que además hay algo que recordar. */
export function soundingDays(reminder: Reminder, days: ReminderDays): readonly Weekday[] {
  return days[reminder.kind].filter(
    (weekday) => reminder.weekdays === null || reminder.weekdays.includes(weekday),
  );
}

/** Un aviso del móvil: cada día a una hora, o cada semana un día. */
export interface ScheduledReminder {
  readonly kind: ReminderKind;
  readonly time: string;
  /** `null` = todos los días. */
  readonly weekday: Weekday | null;
}

/**
 * Los avisos que hay que tener programados. Dos recordatorios del mismo tipo a la misma hora se juntan (no suenan dos veces) y el que cae los
 * siete días es uno solo.
 */
export function buildSchedule(
  reminders: readonly Reminder[],
  days: ReminderDays,
): readonly ScheduledReminder[] {
  const slots = new Map<string, { kind: ReminderKind; time: string; weekdays: Set<Weekday> }>();
  for (const reminder of reminders) {
    if (!reminder.enabled) {
      continue;
    }
    const { kind, time } = reminder;
    const key = `${kind} ${time}`;
    const slot = slots.get(key) ?? { kind, time, weekdays: new Set<Weekday>() };
    soundingDays(reminder, days).forEach((weekday) => slot.weekdays.add(weekday));
    slots.set(key, slot);
  }
  return [...slots.values()].flatMap(({ kind, time, weekdays }): ScheduledReminder[] =>
    weekdays.size === WEEKDAYS.length
      ? [{ kind, time, weekday: null }]
      : WEEKDAYS.filter((weekday) => weekdays.has(weekday)).map((weekday) => ({
          kind,
          time,
          weekday,
        })),
  );
}
