import { z } from 'zod';

import { formatDayInput, parseDayInput } from '@/core/utils/day-input';

/**
 * Un cliente elegido en el selector de clientes: quién es y el nombre que se le enseña (ya con el texto de relleno si su perfil no
 * tiene nombre). Un `ClientSummary` de `features/clients` no vale tal cual, así que el selector lo traduce a esto: `plans` no
 * importa de `clients` (la ficha del cliente ya importa de `plans`: sería un ciclo) y la ruta los une (ADR 0043).
 */
export type PickedClient = {
  readonly clientId: string;
  readonly name: string;
};

/** Lo mismo que `plans_dates_range` (migración 005): la fecha de inicio va del 1-1-2000 al 31-12-2100. */
export const START_DATE_MIN_YEAR = 2000;
export const START_DATE_MAX_YEAR = 2100;

/** Lo que hay en el campo de la fecha de inicio: siempre texto, `dd/mm/aaaa` o vacío (sin fecha). */
export type AssignFormValues = { startsOn: string };

export const EMPTY_ASSIGN_FORM: AssignFormValues = { startsOn: '' };

/** Lo que se manda a `assign_template`: el día `YYYY-MM-DD` (regla 9: fechas «de día»), o `null` si no se pone fecha. */
export type AssignInput = { readonly startsOn: string | null };

/** Códigos de validación (no textos): la pantalla los traduce con `plans:assign.validation.<código>`. */
export const ASSIGN_FORM_ERROR_CODES = ['dateInvalid', 'dateRange'] as const;
export type AssignFormErrorCode = (typeof ASSIGN_FORM_ERROR_CODES)[number];

export function isAssignFormErrorCode(value: unknown): value is AssignFormErrorCode {
  return ASSIGN_FORM_ERROR_CODES.some((code) => code === value);
}

/** `dd/mm/aaaa` → `YYYY-MM-DD`, o `null` si no es un día que exista. No mira el rango del año (eso es `isStartDateInRange`). */
export function parseStartDate(text: string): string | null {
  return parseDayInput(text);
}

/** El año de un `YYYY-MM-DD` está en el rango que admite la base de datos. */
export function isStartDateInRange(isoDate: string): boolean {
  const year = Number(isoDate.slice(0, 4));
  return year >= START_DATE_MIN_YEAR && year <= START_DATE_MAX_YEAR;
}

/** Vacío vale (sin fecha); lo escrito debe ser un día real dentro del rango de la base de datos. */
export const assignFormSchema = z.object({
  startsOn: z.string().superRefine((text, ctx) => {
    if (text.trim() === '') {
      return;
    }
    const iso = parseStartDate(text);
    if (iso === null) {
      ctx.addIssue({ code: 'custom', message: 'dateInvalid' });
    } else if (!isStartDateInRange(iso)) {
      ctx.addIssue({ code: 'custom', message: 'dateRange' });
    }
  }),
});

/** Los valores del formulario como los guarda la base de datos, o `null` si no pasan la validación. */
export function toAssignInput(values: AssignFormValues): AssignInput | null {
  if (!assignFormSchema.safeParse(values).success) {
    return null;
  }
  return { startsOn: values.startsOn.trim() === '' ? null : parseStartDate(values.startsOn) };
}

/** Un día como se escribe en el campo (`dd/mm/aaaa`): lo que pone el botón «Hoy», con el día del dispositivo. */
export function formatStartDateInput(date: Date): string {
  return formatDayInput(date);
}
