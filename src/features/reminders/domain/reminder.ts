import { parseLocalTime } from '@/core/utils/local-time';

/**
 * Los recordatorios del cliente (T8.10, ADR 0079). TypeScript puro. Cada uno dice qué recuerda, a qué hora y qué días; se guardan en la
 * tabla `reminders` (migración 012) y suenan en el móvil sin conexión.
 */

/** Qué se puede recordar (el `check` de la tabla), en el orden en que se ofrece. */
export const REMINDER_KINDS = ['meal', 'workout', 'weight', 'checkin'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

/** Los días de la semana como en la base: 1 = lunes … 7 = domingo. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * Cuántos se pueden tener. iOS solo guarda 64 avisos locales por app y cada recordatorio puede ocupar seis (uno por día; los de todos los
 * días son uno solo): con diez caben siempre.
 */
export const MAX_REMINDERS = 10;

export interface ReminderInput {
  readonly kind: ReminderKind;
  /** `HH:MM`, hora del móvil. */
  readonly time: string;
  /** Los días elegidos, de lunes a domingo; `null` = todos. */
  readonly weekdays: readonly Weekday[] | null;
  readonly enabled: boolean;
}

export interface Reminder extends ReminderInput {
  readonly id: string;
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Por hora; a la misma hora, en el orden de los tipos. */
export function sortReminders(reminders: readonly Reminder[]): readonly Reminder[] {
  return [...reminders].sort(
    (a, b) =>
      compare(a.time, b.time) ||
      REMINDER_KINDS.indexOf(a.kind) - REMINDER_KINDS.indexOf(b.kind) ||
      compare(a.id, b.id),
  );
}

/** El formulario mientras se rellena: la hora es texto. */
export interface ReminderDraft {
  readonly kind: ReminderKind;
  readonly time: string;
  readonly weekdays: readonly Weekday[];
  readonly enabled: boolean;
}

export const NEW_REMINDER: ReminderDraft = {
  kind: 'workout',
  time: '',
  weekdays: WEEKDAYS,
  enabled: true,
};

export function toReminderDraft(reminder: Reminder): ReminderDraft {
  const { kind, time, weekdays, enabled } = reminder;
  return { kind, time, weekdays: weekdays ?? WEEKDAYS, enabled };
}

/** Si el recordatorio de este tipo deja elegir los días. El check-in no: su día lo pone el profesional. */
export const choosesWeekdays = (kind: ReminderKind): boolean => kind !== 'checkin';

export function toggleWeekday(draft: ReminderDraft, day: Weekday, on: boolean): ReminderDraft {
  const chosen = new Set(draft.weekdays);
  if (on) {
    chosen.add(day);
  } else {
    chosen.delete(day);
  }
  return { ...draft, weekdays: WEEKDAYS.filter((weekday) => chosen.has(weekday)) };
}

export type ReminderErrors = {
  readonly time: 'required' | 'invalid' | undefined;
  readonly weekdays: 'required' | undefined;
};

export type ReminderParse =
  | { readonly ok: true; readonly input: ReminderInput }
  | { readonly ok: false; readonly errors: ReminderErrors };

export function parseReminder(draft: ReminderDraft): ReminderParse {
  const time = parseLocalTime(draft.time);
  const byDay = choosesWeekdays(draft.kind);
  const noDays = byDay && draft.weekdays.length === 0;
  if (time === null || noDays) {
    return {
      ok: false,
      errors: {
        time: time !== null ? undefined : draft.time.trim() === '' ? 'required' : 'invalid',
        weekdays: noDays ? 'required' : undefined,
      },
    };
  }
  const every = !byDay || draft.weekdays.length === WEEKDAYS.length;
  return {
    ok: true,
    input: {
      kind: draft.kind,
      time,
      weekdays: every ? null : draft.weekdays,
      enabled: draft.enabled,
    },
  };
}
