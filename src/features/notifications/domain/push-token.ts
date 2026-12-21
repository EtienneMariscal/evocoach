/**
 * El token de Expo de un dispositivo (T8.5, ADR 0074). TypeScript puro. La misma forma que la restricción `push_tokens_expo_token_format`
 * de la base y que la comprobación de `register_push_token` (migración 031): `ExponentPushToken[...]` o `ExpoPushToken[...]`, y dentro de los
 * corchetes de 10 a 100 letras, cifras, guiones y guiones bajos. Se comprueba aquí antes de llamar al servidor.
 */
export const EXPO_PUSH_TOKEN_PATTERN =
  /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,100}\]$/;

export function isExpoPushToken(value: unknown): value is string {
  return typeof value === 'string' && EXPO_PUSH_TOKEN_PATTERN.test(value);
}
