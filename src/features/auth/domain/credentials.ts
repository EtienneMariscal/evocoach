import { z } from 'zod';

/**
 * Longitudes que admite Supabase para el código por correo (`auth.email.otp_length`, de 6 a 10). La fija el servidor, no la
 * app: en local son 6 (`supabase/config.jsonc`) y Supabase alojado manda 8 salvo que se cambie en su panel (ADR 0046). Por
 * eso el cliente acepta todo el rango y no adivina una longitud.
 */
export const OTP_MIN_LENGTH = 6;
export const OTP_MAX_LENGTH = 10;
/** Igual que `auth.minimum_password_length` del servidor: la longitud pesa más que las reglas de composición (ADR 0012). */
export const PASSWORD_MIN_LENGTH = 10;
/** Límite de bcrypt, que es lo que acepta el servidor. Se cuenta en BYTES de UTF-8 (comprobado en local): la «ñ» o una tilde valen 2. */
export const PASSWORD_MAX_BYTES = 72;
/** Espera antes de poder pedir otro código; coincide con `auth.email.max_frequency` (60 s). */
export const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Los mensajes de validación son CÓDIGOS (no textos): el dominio no conoce el idioma. La pantalla los traduce con
 * `auth:validation.<código>`.
 */
export const VALIDATION_CODES = [
  'emailInvalid',
  'passwordRequired',
  'passwordTooShort',
  'passwordTooLong',
  'codeInvalid',
] as const;

export type ValidationCode = (typeof VALIDATION_CODES)[number];

export function isValidationCode(value: unknown): value is ValidationCode {
  return VALIDATION_CODES.some((code) => code === value);
}

/** Bytes que ocupa un texto en UTF-8 (sin `TextEncoder`, para que el dominio no dependa de globales de la plataforma). */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (codePoint < 0x80) {
      bytes += 1;
    } else if (codePoint < 0x800) {
      bytes += 2;
    } else if (codePoint < 0x10000) {
      bytes += 3;
    } else {
      bytes += 4;
    }
  }
  return bytes;
}

const email = z.string().trim().pipe(z.email('emailInvalid'));
const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, 'passwordTooShort')
  .refine((value) => utf8ByteLength(value) <= PASSWORD_MAX_BYTES, 'passwordTooLong');
const code = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${OTP_MIN_LENGTH},${OTP_MAX_LENGTH}}$`), 'codeInvalid');

export const loginSchema = z.object({ email, password: z.string().min(1, 'passwordRequired') });
export const registerSchema = z.object({ email, password: newPassword });
export const emailOnlySchema = z.object({ email });
export const verifyCodeSchema = z.object({ code });
export const resetPasswordSchema = z.object({ code, password: newPassword });

export type LoginValues = z.infer<typeof loginSchema>;
export type RegisterValues = z.infer<typeof registerSchema>;
export type EmailOnlyValues = z.infer<typeof emailOnlySchema>;
export type VerifyCodeValues = z.infer<typeof verifyCodeSchema>;
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

/** El correo tal y como se envía al servidor (sin espacios alrededor y en minúsculas). */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** `true` si es un correo válido (para los parámetros de ruta, que pueden venir de cualquier sitio). */
export function isValidEmail(value: unknown): value is string {
  return emailOnlySchema.safeParse({ email: value }).success;
}
