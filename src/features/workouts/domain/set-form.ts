import { z } from 'zod';

import { parseDecimal } from '@/core/utils/parse-decimal';

/** Los límites de la base (`workout_set_logs_*_range`): repeticiones 0–500, carga 0–1000 kg con dos decimales, RPE 1–10 con uno. */
export const SET_REPS_MAX = 500;
export const SET_WEIGHT_MAX_KG = 1000;
export const SET_WEIGHT_DECIMALS = 2;
export const SET_RPE_MIN = 1;
export const SET_RPE_MAX = 10;
export const SET_RPE_DECIMALS = 1;

/** Lo que hay en los campos del formulario de una serie: siempre texto (la carga y el RPE con coma o punto). */
export type SetFormValues = { weight: string; reps: string; rpe: string };

/** Lo que se guarda: las repeticiones, la carga (`null` = sin carga) y el RPE (`null` = sin decir). */
export type SetInput = {
  readonly reps: number;
  readonly weightKg: number | null;
  readonly rpe: number | null;
};

/** Códigos de validación (no textos): la pantalla los traduce con `workouts:session.validation.<código>`. */
export const SET_FORM_ERROR_CODES = [
  'weightInvalid',
  'weightRange',
  'repsRequired',
  'repsInvalid',
  'repsRange',
  'rpeInvalid',
  'rpeRange',
] as const;
export type SetFormErrorCode = (typeof SET_FORM_ERROR_CODES)[number];

export function isSetFormErrorCode(value: unknown): value is SetFormErrorCode {
  return SET_FORM_ERROR_CODES.some((code) => code === value);
}

const WHOLE_NUMBER = /^\d+$/;

/**
 * Valida el formulario de una serie. Las repeticiones son obligatorias y ENTERAS (de 0 a 500: cero es una serie fallida). La
 * carga y el RPE son opcionales (vacío = sin carga / sin RPE), admiten coma o punto y se redondean como `numeric(6, 2)` y
 * `numeric(3, 1)` de la base de datos.
 */
export const setFormSchema = z.object({
  weight: z.string().superRefine((text, ctx) => {
    if (text.trim() === '') {
      return;
    }
    const kg = parseDecimal(text, SET_WEIGHT_DECIMALS);
    if (kg === null) {
      ctx.addIssue({ code: 'custom', message: 'weightInvalid' });
    } else if (kg > SET_WEIGHT_MAX_KG) {
      ctx.addIssue({ code: 'custom', message: 'weightRange' });
    }
  }),
  reps: z.string().superRefine((text, ctx) => {
    const trimmed = text.trim();
    if (trimmed === '') {
      ctx.addIssue({ code: 'custom', message: 'repsRequired' });
    } else if (!WHOLE_NUMBER.test(trimmed)) {
      ctx.addIssue({ code: 'custom', message: 'repsInvalid' });
    } else if (Number(trimmed) > SET_REPS_MAX) {
      ctx.addIssue({ code: 'custom', message: 'repsRange' });
    }
  }),
  rpe: z.string().superRefine((text, ctx) => {
    if (text.trim() === '') {
      return;
    }
    const rpe = parseDecimal(text, SET_RPE_DECIMALS);
    if (rpe === null) {
      ctx.addIssue({ code: 'custom', message: 'rpeInvalid' });
    } else if (rpe < SET_RPE_MIN || rpe > SET_RPE_MAX) {
      ctx.addIssue({ code: 'custom', message: 'rpeRange' });
    }
  }),
});

/** Los valores del formulario como se guardan, o `null` si no pasan la validación. */
export function toSetInput(values: SetFormValues): SetInput | null {
  if (!setFormSchema.safeParse(values).success) {
    return null;
  }
  // La validación ya comprobó que lo no vacío se lee como número: `parseDecimal` no puede dar `null` aquí.
  return {
    reps: Number(values.reps.trim()),
    weightKg: values.weight.trim() === '' ? null : parseDecimal(values.weight, SET_WEIGHT_DECIMALS),
    rpe: values.rpe.trim() === '' ? null : parseDecimal(values.rpe, SET_RPE_DECIMALS),
  };
}

/** Un número como se escribe en un campo: coma decimal y sin separador de miles (`72,5`, `1000`; «1.000» se leería como 1). */
const numberToText = (value: number) => String(value).replace('.', ',');

/** Lo que enseñan los campos para una serie ya registrada (o vacío si aún no lo está). */
export function setToValues(set: SetInput | undefined): SetFormValues {
  if (set === undefined) {
    return { weight: '', reps: '', rpe: '' };
  }
  return {
    weight: set.weightKg === null ? '' : numberToText(set.weightKg),
    reps: String(set.reps),
    rpe: set.rpe === null ? '' : numberToText(set.rpe),
  };
}

/** Si no hay nada escrito en ninguno de los campos. */
export function isBlank(values: SetFormValues): boolean {
  return [values.weight, values.reps, values.rpe].every((text) => text.trim() === '');
}
