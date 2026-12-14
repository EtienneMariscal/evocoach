import { z } from 'zod';

import { dayFieldError } from '@/core/utils/day-field';
import { parseDayInput } from '@/core/utils/day-input';

import { PHOTO_POSES, type PhotoPose } from './photo-rules';

/** Lo que hay en el formulario de guardar: la postura (o nada aún) y el día como se escribe (`dd/mm/aaaa`). */
export type PhotoFormValues = { pose: PhotoPose | null; date: string };

/** Lo que se guarda de la foto: su postura y el día `YYYY-MM-DD`. */
export type PhotoDetails = { readonly pose: PhotoPose; readonly localDate: string };

/** Códigos de validación (no textos): la pantalla los traduce con `photos:save.validation.<código>`. */
export const PHOTO_FORM_ERROR_CODES = [
  'poseRequired',
  'dateInvalid',
  'dateRange',
  'dateFuture',
] as const;
export type PhotoFormErrorCode = (typeof PHOTO_FORM_ERROR_CODES)[number];

export function isPhotoFormErrorCode(value: unknown): value is PhotoFormErrorCode {
  return PHOTO_FORM_ERROR_CODES.some((code) => code === value);
}

/**
 * Valida el formulario de guardar una foto. `today` es el día de hoy (`YYYY-MM-DD`, del dispositivo): no se guarda una foto de un
 * día que no ha llegado. La postura se ELIGE (no hay una por defecto: una postura equivocada estropearía el comparador).
 */
export function photoFormSchema(today: string) {
  return z.object({
    pose: z
      .enum(PHOTO_POSES)
      .nullable()
      .superRefine((pose, ctx) => {
        if (pose === null) {
          ctx.addIssue({ code: 'custom', message: 'poseRequired' });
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
export function toPhotoDetails(values: PhotoFormValues, today: string): PhotoDetails | null {
  if (!photoFormSchema(today).safeParse(values).success) {
    return null;
  }
  const localDate = parseDayInput(values.date);
  // La validación ya lo comprobó; esto solo estrecha los tipos.
  return values.pose === null || localDate === null ? null : { pose: values.pose, localDate };
}
