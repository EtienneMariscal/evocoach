import { z } from 'zod';

import { PLAN_KINDS, type PlanKind } from './plan';

/** El mismo límite que `plans_name_valid` (migración 005): la base de datos sigue siendo la que manda. */
export const PLAN_NAME_MAX_LENGTH = 120;

/** Lo que hay en los campos del formulario. `kind` vacío = todavía sin elegir. */
export type PlanFormValues = {
  kind: PlanKind | '';
  name: string;
};

export const EMPTY_PLAN_FORM: PlanFormValues = { kind: '', name: '' };

/** Lo que se guarda: el tipo elegido y el nombre sin espacios de más. */
export type PlanInput = {
  readonly kind: PlanKind;
  readonly name: string;
};

/** Códigos de validación (no textos): la pantalla los traduce con `plans:form.validation.<código>`. */
export const PLAN_FORM_ERROR_CODES = ['kindRequired', 'nameRequired', 'nameTooLong'] as const;
export type PlanFormErrorCode = (typeof PLAN_FORM_ERROR_CODES)[number];

export function isPlanFormErrorCode(value: unknown): value is PlanFormErrorCode {
  return PLAN_FORM_ERROR_CODES.some((code) => code === value);
}

/** Los caracteres, no las unidades UTF-16: así cuenta `char_length` en la base de datos. */
const lengthOf = (text: string) => [...text].length;

export const planFormSchema = z.object({
  // `''` (sin elegir) pasa el tipo pero no la validación: así el esquema da `PlanFormValues` y el error es el código.
  kind: z.enum(['', ...PLAN_KINDS], 'kindRequired').refine((value) => value !== '', 'kindRequired'),
  name: z
    .string()
    .trim()
    .min(1, 'nameRequired')
    .refine((value) => lengthOf(value) <= PLAN_NAME_MAX_LENGTH, 'nameTooLong'),
});

/** Los valores del formulario como los guarda la base de datos, o `null` si no pasan la validación. */
export function toPlanInput(values: PlanFormValues): PlanInput | null {
  if (!planFormSchema.safeParse(values).success || values.kind === '') {
    return null;
  }
  return { kind: values.kind, name: values.name.trim() };
}

/** Lo que hay en el campo del formulario de «Guardar como plantilla» (T4.15): solo el nombre de la plantilla. */
export type TemplateNameFormValues = {
  name: string;
};

/** El mismo nombre que el de un plan, con los mismos códigos de validación (`plans:form.validation.<código>`). */
export const templateNameFormSchema = planFormSchema.pick({ name: true });

/** El nombre de la plantilla sin espacios de más, o `null` si no pasa la validación. */
export function toTemplateName(values: TemplateNameFormValues): string | null {
  return templateNameFormSchema.safeParse(values).success ? values.name.trim() : null;
}
