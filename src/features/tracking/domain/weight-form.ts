import { z } from 'zod';

import { parseDayInput } from '@/core/utils/day-input';
import { parseDecimal } from '@/core/utils/parse-decimal';

import { DAY_MIN_YEAR, dayFieldError } from '@/core/utils/day-field';
import { WEIGHT_DECIMALS, WEIGHT_MAX_KG, WEIGHT_MIN_KG } from './weight';

/** El primer año que admite la base de datos (`body_measurements_date_range`: del 1-1-2000 al 31-12-2100). */
export const WEIGHT_DATE_MIN_YEAR = DAY_MIN_YEAR;

/** Lo que hay en los campos del formulario: siempre texto (los kilos con coma o punto; el día `dd/mm/aaaa`). */
export type WeightFormValues = { value: string; date: string };

/** Lo que se guarda: los kilos (redondeados a centésimas) y el día `YYYY-MM-DD`. */
export type WeightInput = { readonly valueKg: number; readonly localDate: string };

/** Códigos de validación (no textos): la pantalla los traduce con `tracking:weight.validation.<código>`. */
export const WEIGHT_FORM_ERROR_CODES = [
  'valueRequired',
  'valueInvalid',
  'valueRange',
  'dateInvalid',
  'dateRange',
  'dateFuture',
] as const;
export type WeightFormErrorCode = (typeof WEIGHT_FORM_ERROR_CODES)[number];

export function isWeightFormErrorCode(value: unknown): value is WeightFormErrorCode {
  return WEIGHT_FORM_ERROR_CODES.some((code) => code === value);
}

/**
 * Valida el formulario del peso. `today` es el día de hoy (`YYYY-MM-DD`, del dispositivo): no se registra un peso de un día que
 * no ha llegado. El peso admite coma o punto y se redondea a centésimas, como el `numeric(6, 2)` de la base de datos.
 */
export function weightFormSchema(today: string) {
  return z.object({
    value: z.string().superRefine((text, ctx) => {
      if (text.trim() === '') {
        ctx.addIssue({ code: 'custom', message: 'valueRequired' });
        return;
      }
      const kg = parseDecimal(text, WEIGHT_DECIMALS);
      if (kg === null) {
        ctx.addIssue({ code: 'custom', message: 'valueInvalid' });
      } else if (kg < WEIGHT_MIN_KG || kg > WEIGHT_MAX_KG) {
        ctx.addIssue({ code: 'custom', message: 'valueRange' });
      }
    }),
    date: z.string().superRefine((text, ctx) => {
      const code = dayFieldError(text, today);
      if (code !== null) {
        ctx.addIssue({ code: 'custom', message: code });
      }
    }),
  });
}

/** Los valores del formulario como se guardan, o `null` si no pasan la validación. */
export function toWeightInput(values: WeightFormValues, today: string): WeightInput | null {
  if (!weightFormSchema(today).safeParse(values).success) {
    return null;
  }
  const valueKg = parseDecimal(values.value, WEIGHT_DECIMALS);
  const localDate = parseDayInput(values.date);
  // La validación ya lo comprobó; esto solo estrecha los tipos.
  return valueKg === null || localDate === null ? null : { valueKg, localDate };
}
