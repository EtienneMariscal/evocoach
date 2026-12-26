import { z } from 'zod';

import type { Weekday } from '@/core/utils/local-date';

import {
  DAY_NAME_MAX_LENGTH,
  MEAL_LABEL_MAX_LENGTH,
  MEAL_TYPES,
  type MealType,
} from './plan-structure';

/** Códigos de validación (no textos): la pantalla los traduce con `plans:builder.validation.<código>`. */
export const STRUCTURE_FORM_ERROR_CODES = [
  'dayNameTooLong',
  'mealTypeRequired',
  'mealLabelTooLong',
] as const;
export type StructureFormErrorCode = (typeof STRUCTURE_FORM_ERROR_CODES)[number];

export function isStructureFormErrorCode(value: unknown): value is StructureFormErrorCode {
  return STRUCTURE_FORM_ERROR_CODES.some((code) => code === value);
}

/** Los caracteres, no las unidades UTF-16: así cuenta `char_length` en la base de datos. */
const lengthOf = (text: string) => [...text].length;

export type DayFormValues = { name: string };
export const EMPTY_DAY_FORM: DayFormValues = { name: '' };
export type DayInput = { readonly name: string | null };
/** Lo que cambia al editar un día: su nombre y sus días de la semana (ninguno = lista vacía). */
export type DayEdit = DayInput & { readonly weekdays: readonly Weekday[] };

/** El nombre del día es opcional: vacío (o solo espacios) = sin nombre. */
export const dayFormSchema = z.object({
  name: z
    .string()
    .trim()
    .refine((value) => lengthOf(value) <= DAY_NAME_MAX_LENGTH, 'dayNameTooLong'),
});

export function toDayInput(values: DayFormValues): DayInput | null {
  if (!dayFormSchema.safeParse(values).success) {
    return null;
  }
  const name = values.name.trim();
  return { name: name === '' ? null : name };
}

export type MealFormValues = { mealType: MealType | ''; label: string };
export const EMPTY_MEAL_FORM: MealFormValues = { mealType: '', label: '' };
export type MealInput = { readonly mealType: MealType; readonly label: string | null };

export const mealFormSchema = z.object({
  mealType: z
    .enum(['', ...MEAL_TYPES], 'mealTypeRequired')
    .refine((value) => value !== '', 'mealTypeRequired'),
  label: z
    .string()
    .trim()
    .refine((value) => lengthOf(value) <= MEAL_LABEL_MAX_LENGTH, 'mealLabelTooLong'),
});

export function toMealInput(values: MealFormValues): MealInput | null {
  if (!mealFormSchema.safeParse(values).success || values.mealType === '') {
    return null;
  }
  const label = values.label.trim();
  return { mealType: values.mealType, label: label === '' ? null : label };
}
