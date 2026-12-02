import type { AppErrorCode } from '@/core/errors';

/**
 * El resultado de una acción de autenticación: bien, o el código del fallo. El código es de la app (`errors:<código>` en
 * i18n, ver `@/core/errors`): la pantalla enseña siempre su texto, nunca el mensaje del servidor (que puede repetir lo
 * escrito, p. ej. el correo). Quien traduce los errores de Supabase Auth a códigos es `mapSupabaseError`.
 */
export type AuthResult =
  { readonly ok: true } | { readonly ok: false; readonly error: AppErrorCode };
