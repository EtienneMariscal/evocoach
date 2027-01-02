import { z } from 'zod';

export const ROLES = ['professional', 'client'] as const;
export type Role = (typeof ROLES)[number];

export const SPECIALTIES = ['nutrition', 'training'] as const;
export type Specialty = (typeof SPECIALTIES)[number];

/** Igual que `profiles_full_name_valid` de la base de datos (cuenta caracteres, no unidades UTF-16). */
export const FULL_NAME_MAX_LENGTH = 120;
/** Longitud de un código de invitación sin separadores (8 caracteres Crockford base32). */
export const INVITATION_CODE_LENGTH = 8;
/** Lo máximo que se deja escribir: el código con espacios o guiones de por medio (p. ej. `ABCD-1234`). */
export const INVITATION_CODE_INPUT_MAX_LENGTH = 16;

/** Lo último que contestó la persona a una finalidad, y con qué versión del texto. */
export type ConsentAnswer = {
  /** Tal como está en la base, que guarda alguna que la app ya no pide (`analytics`). */
  readonly purpose: string;
  readonly granted: boolean;
  readonly version: string;
};

/** Lo que dice la base de datos del alta de una persona (el rol y si ya la completó) y si ha pedido borrar la cuenta. */
export type OnboardingState = {
  readonly completed: boolean;
  readonly role: Role | null;
  /** Cuándo se borrará la cuenta, si lo ha pedido (T9.4). Opcional: no lo lleva quien acaba de completar el alta ni una caché de antes. */
  readonly deletesAt?: string | null;
  /** Su nombre, para el saludo de «Hoy». Opcional: no lo lleva una caché de antes. */
  readonly fullName?: string | null;
  /** Lo que ha aceptado, para saber si hay que volver a preguntar (ADR 0114). Opcional: no lo lleva quien acaba de completar el alta ni una caché de antes. */
  readonly consents?: readonly ConsentAnswer[];
};

/**
 * Los mensajes de validación son CÓDIGOS (no textos): el dominio no conoce el idioma. La pantalla los traduce con
 * `onboarding:validation.<código>`.
 */
export const VALIDATION_CODES = [
  'nameRequired',
  'nameInvalid',
  'nameTooLong',
  'specialtiesRequired',
  'codeInvalid',
] as const;
export type ValidationCode = (typeof VALIDATION_CODES)[number];

export function isValidationCode(value: unknown): value is ValidationCode {
  return VALIDATION_CODES.some((code) => code === value);
}

// Lo mismo que rechaza `complete_onboarding` (migración 007): caracteres de control y de dirección del texto, o invisibles.
// Se comprueba aquí para avisar antes de enviar; la base de datos sigue siendo la que manda. Por código de carácter y no con una
// expresión regular: los separadores de línea (U+2028) y los invisibles no se pueden escribir en el fuente sin que se pierdan.
const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x200b, 0x200f], // anchura cero y marcas de dirección
  [0x2028, 0x202e], // separadores de línea y párrafo, y controles de dirección
  [0x2060, 0x2064], // unión de palabras y operadores invisibles
  [0x2066, 0x2069], // aislamientos de dirección
  [0xfeff, 0xfeff], // marca de orden de bytes
];

export function hasInvisibleOrControl(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
    if (control || INVISIBLE_RANGES.some(([from, to]) => code >= from && code <= to)) {
      return true;
    }
  }
  return false;
}

const INVITATION_CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/**
 * El código tal y como lo lee el servidor: sin espacios ni guiones, en mayúsculas y con la lectura de Crockford (I y L son 1,
 * O es 0). Quien lo teclea o lo copia de un mensaje no tiene por qué respetar el formato.
 */
export function normalizeInvitationCode(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0');
}

const fullName = z
  .string()
  .trim()
  .min(1, 'nameRequired')
  .refine((value) => !hasInvisibleOrControl(value), 'nameInvalid')
  .refine((value) => [...value].length <= FULL_NAME_MAX_LENGTH, 'nameTooLong');

const specialties = z
  .array(z.enum(SPECIALTIES))
  .min(1, 'specialtiesRequired')
  .max(SPECIALTIES.length, 'specialtiesRequired');

const invitationCode = z
  .string()
  .transform(normalizeInvitationCode)
  .pipe(z.string().regex(INVITATION_CODE, 'codeInvalid'));

export const professionalProfileSchema = z.object({ fullName, specialties });
export const clientProfileSchema = z.object({ fullName });
export const invitationCodeSchema = z.object({ code: invitationCode });

export type ProfessionalProfileValues = z.infer<typeof professionalProfileSchema>;
export type ClientProfileValues = z.infer<typeof clientProfileSchema>;
export type InvitationCodeValues = z.input<typeof invitationCodeSchema>;

/** Quien invita, tal y como lo enseña `preview_invitation` para confirmar el código antes de canjearlo. */
export type ProfessionalPreview = {
  readonly fullName: string;
  readonly businessName: string | null;
  readonly specialties: readonly Specialty[];
};

/** Lo que la persona va rellenando de pantalla en pantalla (el alta es un solo envío al final). */
export type OnboardingDraft = {
  readonly role: Role | null;
  readonly fullName: string;
  readonly specialties: readonly Specialty[];
  /** El código ya normalizado y comprobado con `preview_invitation`. */
  readonly invitationCode: string | null;
  readonly professional: ProfessionalPreview | null;
};

export const EMPTY_DRAFT: OnboardingDraft = {
  role: null,
  fullName: '',
  specialties: [],
  invitationCode: null,
  professional: null,
};

/** `true` si el borrador tiene lo que pide su rol: el profesional, nombre y especialidades; el cliente, nombre y código. */
export function isDraftComplete(draft: OnboardingDraft): boolean {
  if (draft.role === null || draft.fullName === '') {
    return false;
  }
  return draft.role === 'professional'
    ? draft.specialties.length > 0
    : draft.invitationCode !== null;
}
