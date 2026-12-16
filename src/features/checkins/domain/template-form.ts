import { z } from 'zod';

import { lengthOf } from './text';

/** El mismo límite que `checkin_templates_name_valid` (migración 009): la base de datos sigue siendo la que manda. */
export const TEMPLATE_NAME_MAX_LENGTH = 120;

/** Lo que hay en el campo del formulario del nombre de un cuestionario. */
export type TemplateFormValues = {
  name: string;
};

export const EMPTY_TEMPLATE_FORM: TemplateFormValues = { name: '' };

/** Códigos de validación (no textos): la pantalla los traduce con `checkins:form.validation.<código>`. */
export const TEMPLATE_FORM_ERROR_CODES = ['nameRequired', 'nameTooLong'] as const;
export type TemplateFormErrorCode = (typeof TEMPLATE_FORM_ERROR_CODES)[number];

export function isTemplateFormErrorCode(value: unknown): value is TemplateFormErrorCode {
  return TEMPLATE_FORM_ERROR_CODES.some((code) => code === value);
}

export const templateFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'nameRequired')
    .refine((value) => lengthOf(value) <= TEMPLATE_NAME_MAX_LENGTH, 'nameTooLong'),
});

/** El nombre sin espacios de más, o `null` si no pasa la validación. */
export function toTemplateName(values: TemplateFormValues): string | null {
  return templateFormSchema.safeParse(values).success ? values.name.trim() : null;
}
