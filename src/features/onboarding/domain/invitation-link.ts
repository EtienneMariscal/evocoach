import { invitationCodeSchema } from './onboarding';

/**
 * El código que trae un enlace de invitación (`/invite/<código>`, T3.2), ya normalizado, o `null` si no es un código válido
 * (distinto tipo, longitud o caracteres). Es lo mismo que acepta el campo de la pantalla del cliente: quien abre el enlace
 * escribiendo a mano o desde un mensaje partido puede traer espacios, guiones o minúsculas, y el servidor los ignora igual.
 * `param` es `unknown` porque viene de la URL: el router entrega un texto, pero un parámetro repetido llega como lista.
 */
export function parseInvitationLinkCode(param: unknown): string | null {
  const result = invitationCodeSchema.shape.code.safeParse(param);
  return result.success ? result.data : null;
}
