import { z } from 'zod';

import { formatDecimal } from '@/core/utils/format-number';
import { parseDecimal } from '@/core/utils/parse-decimal';

import type { Food } from './food';

/** Los mismos límites que las restricciones de `foods` (migración 004): la base de datos sigue siendo la que manda. */
export const FOOD_NAME_MAX_LENGTH = 200;
export const FOOD_BRAND_MAX_LENGTH = 100;
export const KCAL_100G_MAX = 1000;
export const MACRO_100G_MAX = 100;
/** `foods_macros_sum_plausible`: 100 g de alimento no pesan más; 1 g de margen por los redondeos. */
export const MACROS_SUM_MAX = 101;
/** Los macros son `numeric(_, 2)`: dos decimales como mucho. */
export const FOOD_DECIMALS = 2;

/** Lo que hay en los campos del formulario: siempre texto (la persona escribe «72,5»). */
export type FoodFormValues = {
  name: string;
  brand: string;
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  fiberG: string;
};

export const EMPTY_FOOD_FORM: FoodFormValues = {
  name: '',
  brand: '',
  kcal: '',
  proteinG: '',
  carbsG: '',
  fatG: '',
  fiberG: '',
};

/** Lo que se guarda: ya con números, sin espacios de más y con la marca vacía como `null`. */
export type FoodInput = {
  readonly name: string;
  readonly brand: string | null;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbsG: number;
  readonly fatG: number;
  /** `null` = sin dato (no es un cero). */
  readonly fiberG: number | null;
};

/**
 * Los mensajes de validación son CÓDIGOS (no textos): el dominio no conoce el idioma. La pantalla los traduce con
 * `library:form.validation.<código>`.
 */
export const FOOD_FORM_ERROR_CODES = [
  'nameRequired',
  'nameTooLong',
  'brandTooLong',
  'required',
  'numberInvalid',
  'kcalRange',
  'macroRange',
  'fiberRange',
  'macrosTooHigh',
] as const;
export type FoodFormErrorCode = (typeof FOOD_FORM_ERROR_CODES)[number];

export function isFoodFormErrorCode(value: unknown): value is FoodFormErrorCode {
  return FOOD_FORM_ERROR_CODES.some((code) => code === value);
}

/** Los caracteres, no las unidades UTF-16: así cuenta `char_length` en la base de datos. */
const lengthOf = (text: string) => [...text].length;

const name = z
  .string()
  .trim()
  .min(1, 'nameRequired')
  .refine((value) => lengthOf(value) <= FOOD_NAME_MAX_LENGTH, 'nameTooLong');

const brand = z
  .string()
  .trim()
  .refine((value) => lengthOf(value) <= FOOD_BRAND_MAX_LENGTH, 'brandTooLong');

/** Un campo numérico del formulario: vacío (si es obligatorio), no es un número, o fuera de rango. */
function numberField(max: number, rangeCode: FoodFormErrorCode, optional = false) {
  return z.string().superRefine((text, ctx) => {
    if (text.trim() === '') {
      if (!optional) {
        ctx.addIssue({ code: 'custom', message: 'required' });
      }
      return;
    }
    const value = parseDecimal(text, FOOD_DECIMALS);
    if (value === null) {
      ctx.addIssue({ code: 'custom', message: 'numberInvalid' });
    } else if (value > max) {
      ctx.addIssue({ code: 'custom', message: rangeCode });
    }
  });
}

const centesimas = (text: string) => Math.round((parseDecimal(text, FOOD_DECIMALS) ?? 0) * 100);

export const foodFormSchema = z
  .object({
    name,
    brand,
    kcal: numberField(KCAL_100G_MAX, 'kcalRange'),
    proteinG: numberField(MACRO_100G_MAX, 'macroRange'),
    carbsG: numberField(MACRO_100G_MAX, 'macroRange'),
    fatG: numberField(MACRO_100G_MAX, 'macroRange'),
    fiberG: numberField(MACRO_100G_MAX, 'fiberRange', true),
  })
  .superRefine((values, ctx) => {
    const macros = [values.proteinG, values.carbsG, values.fatG];
    const parsed = macros.map((text) => parseDecimal(text, FOOD_DECIMALS));
    // Solo si los tres son números dentro de su rango: si no, ya tienen su propio aviso.
    if (parsed.some((value) => value === null || value > MACRO_100G_MAX)) {
      return;
    }
    const sum = macros.reduce((total, text) => total + centesimas(text), 0);
    if (sum > MACROS_SUM_MAX * 100) {
      ctx.addIssue({ code: 'custom', path: ['fatG'], message: 'macrosTooHigh' });
    }
  });

/**
 * Los valores del formulario como los guarda la base de datos, o `null` si no pasan la validación. Los decimales de más se
 * redondean como lo hace `numeric(_, 2)`, y la marca vacía es `null`.
 */
export function toFoodInput(values: FoodFormValues): FoodInput | null {
  if (!foodFormSchema.safeParse(values).success) {
    return null;
  }
  const num = (text: string) => parseDecimal(text, FOOD_DECIMALS) ?? 0;
  const brandText = values.brand.trim();
  return {
    name: values.name.trim(),
    brand: brandText === '' ? null : brandText,
    kcal: num(values.kcal),
    proteinG: num(values.proteinG),
    carbsG: num(values.carbsG),
    fatG: num(values.fatG),
    fiberG: values.fiberG.trim() === '' ? null : num(values.fiberG),
  };
}

/** Un alimento guardado, en los campos del formulario (con coma decimal, sin ceros de relleno). */
export function foodToFormValues(food: Food): FoodFormValues {
  const text = (value: number) => formatDecimal(value, FOOD_DECIMALS);
  return {
    name: food.name,
    brand: food.brand ?? '',
    kcal: text(food.kcal),
    proteinG: text(food.proteinG),
    carbsG: text(food.carbsG),
    fatG: text(food.fatG),
    fiberG: food.fiberG === null ? '' : text(food.fiberG),
  };
}
