import { daysBetween, isoWeekday } from '@/core/utils/local-date';

/**
 * Qué día de un plan toca en una fecha (T5.11, ADR 0051). TypeScript puro. Es la MISMA regla que usa «Hoy» (`todayView`, ADR 0045:
 * días de la semana fijados o, si no los hay, rotación desde el inicio), aplicada a cualquier día y no solo al de hoy. Una prueba
 * la compara con `todayView` para que no se separen.
 *
 * Difiere en UNA cosa, a propósito: «Hoy» enseña un día de la rotación aunque la fecha sea anterior a la publicación (cuenta desde
 * cero); aquí un día anterior a la publicación NO está planificado, porque el cliente aún no tenía el plan y no puede puntuar contra
 * algo que no conocía.
 */

/** Lo único que la regla pide de un día del plan: los días de la semana en que toca (1 = lunes … 7 = domingo; vacío = sin fijar). */
export type ScheduleDay = {
  readonly weekdays: readonly number[];
};

export type SchedulePlan<D extends ScheduleDay> = {
  /** Día en que empieza (`YYYY-MM-DD`), si el profesional lo fijó. Una fecha que no existe se ignora. */
  readonly startsOn: string | null;
  /** Día (`YYYY-MM-DD`, del dispositivo) en que se publicó. */
  readonly publishedOn: string;
  /** Por `position`: quien llama los ordena (la rotación y «Día N» cuentan por el lugar en la lista). */
  readonly days: readonly D[];
};

export type ScheduledDay<D extends ScheduleDay> =
  /** Ese día no toca nada: antes de empezar, descanso, plan sin días o una fecha que no existe. */
  | { readonly kind: 'none' }
  /** Toca este día; `index` es su lugar en la lista (empieza en 0). */
  | { readonly kind: 'day'; readonly day: D; readonly index: number };

const NONE = { kind: 'none' } as const;

/**
 * El día del plan que toca en `date` (`YYYY-MM-DD`):
 *   1. Sin días, con una fecha que no existe o anterior a la publicación o al inicio: nada.
 *   2. Si algún día tiene días de la semana fijados, manda ese criterio: toca el primer día cuyo `weekdays` incluya el de la fecha;
 *      si ninguno lo incluye, es descanso. Un día sin `weekdays` no toca nunca en ese caso.
 *   3. Si ninguno los tiene, los días ROTAN: el primero toca el día de inicio (o, sin él, el de publicación), el segundo al siguiente
 *      y así, vuelta a empezar al acabar la lista.
 */
export function scheduledDayOn<D extends ScheduleDay>(
  plan: SchedulePlan<D>,
  date: string,
): ScheduledDay<D> {
  if (plan.days.length === 0) {
    return NONE;
  }
  const sincePublished = daysBetween(plan.publishedOn, date);
  if (sincePublished === null || sincePublished < 0) {
    return NONE;
  }
  const sinceStart = plan.startsOn === null ? null : daysBetween(plan.startsOn, date);
  if (sinceStart !== null && sinceStart < 0) {
    return NONE;
  }

  if (plan.days.some((day) => day.weekdays.length > 0)) {
    const weekday = isoWeekday(date);
    const index = plan.days.findIndex((day) => weekday !== null && day.weekdays.includes(weekday));
    const day = plan.days[index];
    return day === undefined ? NONE : { kind: 'day', day, index };
  }

  // Ya se descartaron las fechas anteriores a la publicación y al inicio: `elapsed` no es negativo.
  const elapsed = sinceStart ?? sincePublished;
  const index = elapsed % plan.days.length;
  const day = plan.days[index];
  // `days` no está vacío y `index` es menor que su longitud: `day` existe siempre (lo exige `noUncheckedIndexedAccess`).
  return day === undefined ? NONE : { kind: 'day', day, index };
}

/**
 * Si `date` (`YYYY-MM-DD`) cuenta para el plan (ADR 0056): es una fecha que existe, el plan tiene días y no es anterior a la
 * publicación ni al inicio. Es lo que `scheduledDayOn` pide antes de decidir QUÉ día toca; la cuota semanal de una rutina sin días
 * de la semana solo necesita saber si el día cuenta, no cuál toca.
 */
export function isActiveOn<D extends ScheduleDay>(plan: SchedulePlan<D>, date: string): boolean {
  if (plan.days.length === 0) {
    return false;
  }
  const sincePublished = daysBetween(plan.publishedOn, date);
  if (sincePublished === null || sincePublished < 0) {
    return false;
  }
  const sinceStart = plan.startsOn === null ? null : daysBetween(plan.startsOn, date);
  return sinceStart === null || sinceStart >= 0;
}
