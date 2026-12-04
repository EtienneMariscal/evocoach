import { z } from 'zod';

import { formatDecimal } from '@/core/utils/format-number';
import { parseDecimal } from '@/core/utils/parse-decimal';

import { isValidQuantityG, type FoodPer100g } from './nutrition';

/**
 * Un alimento elegido en el selector de la biblioteca, con lo que el constructor necesita: quién es y sus macros por 100 g. Un
 * `Food` de `features/library` ya vale (misma forma): así `plans` no importa de `library` y la ruta los une (ADR 0036).
 */
export type PickedFood = FoodPer100g & {
  readonly id: string;
  readonly name: string;
  readonly brand: string | null;
};

/** La cantidad se guarda en `numeric(7, 2)`: dos decimales como mucho. */
export const QUANTITY_DECIMALS = 2;

/** Lo que hay en el campo de cantidad: siempre texto (la persona escribe «150» o «72,5»). */
export type QuantityFormValues = { quantity: string };

/** Una cantidad por defecto razonable para empezar: los macros del selector van por 100 g. */
export const DEFAULT_QUANTITY_FORM: QuantityFormValues = { quantity: '100' };

/** Códigos de validación (no textos): la pantalla los traduce con `plans:builder.validation.<código>`. */
export const QUANTITY_FORM_ERROR_CODES = [
  'quantityRequired',
  'quantityInvalid',
  'quantityRange',
] as const;
export type QuantityFormErrorCode = (typeof QUANTITY_FORM_ERROR_CODES)[number];

export function isQuantityFormErrorCode(value: unknown): value is QuantityFormErrorCode {
  return QUANTITY_FORM_ERROR_CODES.some((code) => code === value);
}

/** Vacío, no es un número, o fuera de lo que admite la base de datos (de 0,01 a 5000 g: `isValidQuantityG`). */
export const quantityFormSchema = z.object({
  quantity: z.string().superRefine((text, ctx) => {
    if (text.trim() === '') {
      ctx.addIssue({ code: 'custom', message: 'quantityRequired' });
      return;
    }
    const value = parseDecimal(text, QUANTITY_DECIMALS);
    if (value === null) {
      ctx.addIssue({ code: 'custom', message: 'quantityInvalid' });
    } else if (!isValidQuantityG(value)) {
      ctx.addIssue({ code: 'custom', message: 'quantityRange' });
    }
  }),
});

/** La cantidad escrita en gramos, o `null` si no pasa la validación. Los decimales de más se redondean como `numeric(_, 2)`. */
export function toQuantityG(values: QuantityFormValues): number | null {
  if (!quantityFormSchema.safeParse(values).success) {
    return null;
  }
  return parseDecimal(values.quantity, QUANTITY_DECIMALS);
}

/** Una cantidad guardada, en el campo del formulario (con coma decimal, sin ceros de relleno). */
export function quantityToText(quantityG: number): string {
  return formatDecimal(quantityG, QUANTITY_DECIMALS);
}

/** Lo que se guarda al añadir un alimento a una comida: quién y cuánto (el nombre y los macros los copia la base de datos). */
export type ItemInput = { readonly foodId: string; readonly quantityG: number };
