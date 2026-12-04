import { z } from 'zod';

import { formatDecimal } from '@/core/utils/format-number';
import { parseDecimal } from '@/core/utils/parse-decimal';

import {
  EXERCISE_NOTES_MAX_LENGTH,
  REPS_MAX,
  REPS_MIN,
  REST_MAX_SECONDS,
  RPE_DECIMALS,
  RPE_MAX,
  RPE_MIN,
  SETS_MAX,
  SETS_MIN,
  type RoutineExercise,
} from './plan-structure';

/**
 * Un ejercicio elegido en el selector de la biblioteca, con lo que el constructor necesita. Un `Exercise` de `features/library` ya
 * vale (misma forma): así `plans` no importa de `library` y la ruta los une (ADR 0039, como ADR 0036 con los alimentos).
 */
export type PickedExercise = {
  readonly id: string;
  readonly name: string;
  readonly muscleGroup: string | null;
  readonly equipment: string | null;
};

/** Lo que se guarda de un ejercicio de rutina, sin quién es: lo que se puede editar después. */
export type RoutineDetails = {
  readonly sets: number;
  readonly repsMin: number;
  readonly repsMax: number;
  readonly restSeconds: number | null;
  readonly targetRpe: number | null;
  readonly notes: string | null;
};

/** Lo que se guarda al añadir un ejercicio a un día: cuál y sus detalles (el nombre lo copia la base de datos). */
export type RoutineExerciseInput = RoutineDetails & { readonly exerciseId: string };

/** Lo que hay en los campos del formulario: siempre texto (la persona escribe «3», «8», «7,5»). */
export type RoutineFormValues = {
  sets: string;
  repsMin: string;
  /** Vacío = las mismas repeticiones que el mínimo (un ejercicio de «10 repeticiones», no de «de 10 a 10»). */
  repsMax: string;
  /** Segundos. Vacío = sin descanso indicado. */
  rest: string;
  /** Vacío = sin RPE objetivo. */
  rpe: string;
  notes: string;
};

/** Un punto de partida razonable: 3 series de 8 a 12. El descanso y el RPE son opcionales y empiezan vacíos. */
export const DEFAULT_ROUTINE_FORM: RoutineFormValues = {
  sets: '3',
  repsMin: '8',
  repsMax: '12',
  rest: '',
  rpe: '',
  notes: '',
};

/** Códigos de validación (no textos): la pantalla los traduce con `plans:builder.validation.<código>`. */
export const ROUTINE_FORM_ERROR_CODES = [
  'setsRequired',
  'setsInvalid',
  'setsRange',
  'repsRequired',
  'repsInvalid',
  'repsRange',
  'repsOrder',
  'restInvalid',
  'restRange',
  'rpeInvalid',
  'rpeRange',
  'notesTooLong',
] as const;
export type RoutineFormErrorCode = (typeof ROUTINE_FORM_ERROR_CODES)[number];

export function isRoutineFormErrorCode(value: unknown): value is RoutineFormErrorCode {
  return ROUTINE_FORM_ERROR_CODES.some((code) => code === value);
}

const FIELDS = ['sets', 'repsMin', 'repsMax', 'rest', 'rpe', 'notes'] as const;
type Field = (typeof FIELDS)[number];

type Parsed = {
  readonly details: RoutineDetails | null;
  /** El primer error de cada campo que lo tiene (puede haber de varios campos a la vez). */
  readonly errors: Partial<Record<Field, RoutineFormErrorCode>>;
};

/** Los caracteres, no las unidades UTF-16: así cuenta `char_length` en la base de datos. */
const lengthOf = (text: string) => [...text].length;

/** Un número entero escrito con dígitos y nada más («3»; ni «3,5» ni «-1» ni «1e2»): un número de series no se redondea. */
function parseWhole(text: string): number | null {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

type WholeResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly code: 'invalid' | 'range' };

function readWhole(text: string, min: number, max: number): WholeResult {
  const value = parseWhole(text);
  if (value === null) {
    return { ok: false, code: 'invalid' };
  }
  return value < min || value > max ? { ok: false, code: 'range' } : { ok: true, value };
}

/**
 * Lee el formulario entero a la vez: así la validación del esquema y el valor que se guarda salen de las MISMAS reglas, y
 * «el máximo no puede ser menor que el mínimo» (`reps_max >= reps_min` de la base de datos) se comprueba con los dos campos.
 */
function parseRoutineForm(values: RoutineFormValues): Parsed {
  const errors: Partial<Record<Field, RoutineFormErrorCode>> = {};

  const sets = values.sets.trim() === '' ? null : readWhole(values.sets, SETS_MIN, SETS_MAX);
  if (sets === null) {
    errors.sets = 'setsRequired';
  } else if (!sets.ok) {
    errors.sets = sets.code === 'invalid' ? 'setsInvalid' : 'setsRange';
  }

  const repsMin =
    values.repsMin.trim() === '' ? null : readWhole(values.repsMin, REPS_MIN, REPS_MAX);
  if (repsMin === null) {
    errors.repsMin = 'repsRequired';
  } else if (!repsMin.ok) {
    errors.repsMin = repsMin.code === 'invalid' ? 'repsInvalid' : 'repsRange';
  }

  const minValue = repsMin?.ok === true ? repsMin.value : null;
  let repsMaxValue: number | null = null;
  if (values.repsMax.trim() === '') {
    repsMaxValue = minValue;
  } else {
    const repsMax = readWhole(values.repsMax, REPS_MIN, REPS_MAX);
    if (!repsMax.ok) {
      errors.repsMax = repsMax.code === 'invalid' ? 'repsInvalid' : 'repsRange';
    } else if (minValue !== null && repsMax.value < minValue) {
      errors.repsMax = 'repsOrder';
    } else {
      repsMaxValue = repsMax.value;
    }
  }

  let restSeconds: number | null = null;
  if (values.rest.trim() !== '') {
    const rest = readWhole(values.rest, 0, REST_MAX_SECONDS);
    if (rest.ok) {
      restSeconds = rest.value;
    } else {
      errors.rest = rest.code === 'invalid' ? 'restInvalid' : 'restRange';
    }
  }

  let targetRpe: number | null = null;
  if (values.rpe.trim() !== '') {
    const rpe = parseDecimal(values.rpe, RPE_DECIMALS);
    if (rpe === null) {
      errors.rpe = 'rpeInvalid';
    } else if (rpe < RPE_MIN || rpe > RPE_MAX) {
      errors.rpe = 'rpeRange';
    } else {
      targetRpe = rpe;
    }
  }

  const notes = values.notes.trim();
  if (lengthOf(notes) > EXERCISE_NOTES_MAX_LENGTH) {
    errors.notes = 'notesTooLong';
  }

  const hasErrors = FIELDS.some((field) => errors[field] !== undefined);
  if (hasErrors || sets === null || !sets.ok || minValue === null || repsMaxValue === null) {
    return { errors, details: null };
  }
  return {
    errors,
    details: {
      sets: sets.value,
      repsMin: minValue,
      repsMax: repsMaxValue,
      restSeconds,
      targetRpe,
      notes: notes === '' ? null : notes,
    },
  };
}

/** Los campos son texto; las reglas (rangos, enteros, orden de las repeticiones) las aplica `parseRoutineForm`. */
export const routineFormSchema = z
  .object({
    sets: z.string(),
    repsMin: z.string(),
    repsMax: z.string(),
    rest: z.string(),
    rpe: z.string(),
    notes: z.string(),
  })
  .superRefine((values, ctx) => {
    const { errors } = parseRoutineForm(values);
    for (const field of FIELDS) {
      const code = errors[field];
      if (code !== undefined) {
        ctx.addIssue({ code: 'custom', path: [field], message: code });
      }
    }
  });

/** Lo que se guarda, o `null` si el formulario no pasa la validación. */
export function toRoutineDetails(values: RoutineFormValues): RoutineDetails | null {
  return parseRoutineForm(values).details;
}

/** Los detalles guardados de un ejercicio, en los campos del formulario de edición (con coma decimal en el RPE). */
export function routineToFormValues(exercise: RoutineExercise): RoutineFormValues {
  return {
    sets: String(exercise.sets),
    repsMin: String(exercise.repsMin),
    repsMax: String(exercise.repsMax),
    rest: exercise.restSeconds === null ? '' : String(exercise.restSeconds),
    rpe: exercise.targetRpe === null ? '' : formatDecimal(exercise.targetRpe, RPE_DECIMALS),
    notes: exercise.notes ?? '',
  };
}

/** Las repeticiones como se leen: «10» si el mínimo y el máximo son iguales, y «8–12» si no. */
export function formatReps(repsMin: number, repsMax: number): string {
  return repsMin === repsMax ? String(repsMin) : `${repsMin}–${repsMax}`;
}
