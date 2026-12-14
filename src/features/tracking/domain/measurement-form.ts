import { z } from 'zod';

import { parseDayInput } from '@/core/utils/day-input';
import { parseDecimal } from '@/core/utils/parse-decimal';

import { dayFieldError } from '@/core/utils/day-field';
import {
  MEASUREMENT_DECIMALS,
  MEASUREMENT_RANGES,
  MEASUREMENT_TYPES,
  type MeasurementType,
} from './measurements';

/** Lo que hay en los campos del formulario: el tipo elegido y dos textos (el valor con coma o punto; el día `dd/mm/aaaa`). */
export type MeasurementFormValues = { type: MeasurementType; value: string; date: string };

/** Lo que se guarda: el tipo, el valor (redondeado a centésimas) y el día `YYYY-MM-DD`. */
export type MeasurementInput = {
  readonly type: MeasurementType;
  readonly value: number;
  readonly localDate: string;
};

/** Códigos de validación (no textos): la pantalla los traduce con `tracking:measurements.validation.<código>`. */
export const MEASUREMENT_FORM_ERROR_CODES = [
  'valueRequired',
  'valueInvalid',
  'valueRange',
  'dateInvalid',
  'dateRange',
  'dateFuture',
] as const;
export type MeasurementFormErrorCode = (typeof MEASUREMENT_FORM_ERROR_CODES)[number];

export function isMeasurementFormErrorCode(value: unknown): value is MeasurementFormErrorCode {
  return MEASUREMENT_FORM_ERROR_CODES.some((code) => code === value);
}

/**
 * Valida el formulario de una medida. `today` es el día de hoy (`YYYY-MM-DD`, del dispositivo). El valor admite coma o punto y se
 * redondea a centésimas, como el `numeric(6, 2)` de la base de datos, y el RANGO depende del tipo (`MEASUREMENT_RANGES`): el mismo
 * número puede valer para la cintura y no para el brazo. Los errores del valor cuelgan del campo `value` y los del día de `date`.
 */
export function measurementFormSchema(today: string) {
  return z
    .object({ type: z.enum(MEASUREMENT_TYPES), value: z.string(), date: z.string() })
    .superRefine((values, ctx) => {
      if (values.value.trim() === '') {
        ctx.addIssue({ code: 'custom', path: ['value'], message: 'valueRequired' });
      } else {
        const parsed = parseDecimal(values.value, MEASUREMENT_DECIMALS);
        const range = MEASUREMENT_RANGES[values.type];
        if (parsed === null) {
          ctx.addIssue({ code: 'custom', path: ['value'], message: 'valueInvalid' });
        } else if (parsed < range.min || parsed > range.max) {
          ctx.addIssue({ code: 'custom', path: ['value'], message: 'valueRange' });
        }
      }
      const dateCode = dayFieldError(values.date, today);
      if (dateCode !== null) {
        ctx.addIssue({ code: 'custom', path: ['date'], message: dateCode });
      }
    });
}

/** Los valores del formulario como se guardan, o `null` si no pasan la validación. */
export function toMeasurementInput(
  values: MeasurementFormValues,
  today: string,
): MeasurementInput | null {
  if (!measurementFormSchema(today).safeParse(values).success) {
    return null;
  }
  const value = parseDecimal(values.value, MEASUREMENT_DECIMALS);
  const localDate = parseDayInput(values.date);
  // La validación ya lo comprobó; esto solo estrecha los tipos.
  return value === null || localDate === null ? null : { type: values.type, value, localDate };
}
