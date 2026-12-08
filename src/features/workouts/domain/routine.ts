import { daysBetween, isoWeekday } from '@/core/utils/local-date';

/**
 * Entreno del cliente (T5.3, ADR 0049). TypeScript puro. Lo que el cliente ve de su rutina VIGENTE (la que su profesional publicó)
 * y la decisión de qué día de la rutina le toca hoy. Son tipos propios y más pequeños que los del constructor del profesional:
 * el cliente solo lee, y lo que lee es la copia que guardó la base de datos al montar el plan (el nombre de cada ejercicio).
 */

/** Lo que el cliente puede leer del catálogo sobre un ejercicio de su rutina (la RLS solo le deja los de sus planes publicados). */
export type ExerciseInfo = {
  readonly muscleGroup: string | null;
  readonly equipment: string | null;
  readonly instructions: string | null;
  /** Siempre `https://`: `safeVideoUrl` descarta cualquier otra cosa antes de que llegue a la pantalla. */
  readonly videoUrl: string | null;
};

export type WorkoutExercise = {
  readonly id: string;
  readonly position: number;
  /** La copia del nombre que guardó la base al montar la rutina (sigue ahí si el ejercicio se borra del catálogo). */
  readonly name: string;
  readonly sets: number;
  readonly repsMin: number;
  readonly repsMax: number;
  readonly restSeconds: number | null;
  readonly targetRpe: number | null;
  readonly notes: string | null;
  /** `null` = el ejercicio ya no está en el catálogo (o el cliente no puede leerlo): solo queda lo que lleva la rutina. */
  readonly info: ExerciseInfo | null;
};

export type WorkoutDay = {
  readonly id: string;
  readonly position: number;
  /** Sin nombre = «Día N», que pone la pantalla. */
  readonly name: string | null;
  /** Los días de la semana en que toca (1 = lunes … 7 = domingo). Vacío = el profesional no los fijó. */
  readonly weekdays: readonly number[];
  /** Por `position`: el repositorio los ordena (`sortWorkoutDays`). */
  readonly exercises: readonly WorkoutExercise[];
};

export type WorkoutPlan = {
  readonly id: string;
  readonly name: string;
  /** Día en que empieza (`YYYY-MM-DD`), si el profesional lo fijó. */
  readonly startsOn: string | null;
  /** Día (`YYYY-MM-DD`, del dispositivo) en que se publicó: desde ahí cuenta la adherencia (T5.9, ADR 0056). */
  readonly publishedOn: string;
  /** Por `position`. */
  readonly days: readonly WorkoutDay[];
};

/** Qué enseña «Hoy» del entreno a partir de la rutina vigente y del día de hoy. */
export type WorkoutView =
  /** No tiene rutina vigente. */
  | { readonly kind: 'none' }
  /** Tiene rutina vigente, pero sin ningún día montado. */
  | { readonly kind: 'empty'; readonly plan: WorkoutPlan }
  /** La rutina aún no ha empezado. */
  | { readonly kind: 'not-started'; readonly plan: WorkoutPlan; readonly startsOn: string }
  /** Tiene días con día de la semana fijado y hoy no toca ninguno. */
  | { readonly kind: 'rest'; readonly plan: WorkoutPlan }
  /** Ningún día tiene día de la semana: son sesiones que la persona elige. */
  | { readonly kind: 'choose'; readonly plan: WorkoutPlan }
  /** Le toca este día: `number` es su lugar en la rutina (empieza en 1). */
  | {
      readonly kind: 'day';
      readonly plan: WorkoutPlan;
      readonly day: WorkoutDay;
      readonly number: number;
    };

const byPosition = (a: { readonly position: number }, b: { readonly position: number }) =>
  a.position - b.position;

/** Los días y los ejercicios de cada día por su `position` (la base no garantiza el orden de lo que embebe). */
export function sortWorkoutDays(days: readonly WorkoutDay[]): readonly WorkoutDay[] {
  return [...days]
    .sort(byPosition)
    .map((day) => ({ ...day, exercises: [...day.exercises].sort(byPosition) }));
}

/**
 * El día de la rutina que toca en `today` (`YYYY-MM-DD`, la fecha del dispositivo), con la regla de la ADR 0049:
 *   1. Sin rutina vigente: `none`. Con rutina sin días: `empty`.
 *   2. Si la rutina empieza después de hoy: `not-started`.
 *   3. Si algún día tiene días de la semana fijados, manda ese criterio: toca el primer día cuyo `weekdays` incluya el día de la
 *      semana de hoy, y si ninguno lo incluye, `rest`. Un día sin `weekdays` no toca nunca en ese caso.
 *   4. Si ninguno los tiene, los días NO rotan por el calendario (a diferencia de la dieta, ADR 0045): una rutina de tres días
 *      se entrena tres veces por semana, no cada día. Son sesiones y la persona elige: `choose`.
 */
export function workoutView(plan: WorkoutPlan | null, today: string): WorkoutView {
  if (plan === null) {
    return { kind: 'none' };
  }
  if (plan.days.length === 0) {
    return { kind: 'empty', plan };
  }
  if (plan.startsOn !== null && (daysBetween(today, plan.startsOn) ?? 0) > 0) {
    return { kind: 'not-started', plan, startsOn: plan.startsOn };
  }
  if (!plan.days.some((day) => day.weekdays.length > 0)) {
    return { kind: 'choose', plan };
  }
  const weekday = isoWeekday(today);
  const index = plan.days.findIndex((day) => weekday !== null && day.weekdays.includes(weekday));
  const day = plan.days[index];
  return day === undefined ? { kind: 'rest', plan } : { kind: 'day', plan, day, number: index + 1 };
}

/** Un día de la rutina por su id, con su lugar en la rutina (empieza en 1), o `null` si ya no está. */
export function findWorkoutDay(
  plan: WorkoutPlan,
  dayId: string,
): { readonly day: WorkoutDay; readonly number: number } | null {
  const index = plan.days.findIndex((day) => day.id === dayId);
  const day = plan.days[index];
  return day === undefined ? null : { day, number: index + 1 };
}

/** Un ejercicio de la rutina por su id (el id de la fila de la rutina, no el del catálogo), o `null` si ya no está. */
export function findWorkoutExercise(plan: WorkoutPlan, exerciseId: string): WorkoutExercise | null {
  for (const day of plan.days) {
    const exercise = day.exercises.find((item) => item.id === exerciseId);
    if (exercise !== undefined) {
      return exercise;
    }
  }
  return null;
}

/** Las repeticiones como se leen: «10» si el mínimo y el máximo son iguales, y «8–12» si no. */
export function formatReps(repsMin: number, repsMax: number): string {
  return repsMin === repsMax ? String(repsMin) : `${repsMin}–${repsMax}`;
}

/**
 * Solo se abre un vídeo `https://` sin espacios ni barras invertidas. Es solo una guarda del ESQUEMA antes de abrir un enlace: la
 * restricción `exercises_video_url_https` de la base es más estricta (dominio ASCII con punto, sin `usuario@`) y es la que manda.
 */
const SAFE_VIDEO_URL = /^https:\/\/[^\s\\]+$/;

/** El enlace al vídeo de un ejercicio si es seguro de abrir, o `null`: vacío, otro esquema (`http`, `javascript`…) o con espacios. */
export function safeVideoUrl(value: string | null): string | null {
  return value !== null && SAFE_VIDEO_URL.test(value) ? value : null;
}
