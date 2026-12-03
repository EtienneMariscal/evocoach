/**
 * El dominio de los enlaces de invitación (`https://<dominio>/invite/<código>`, T3.2, ADR 0026). TypeScript puro y sin imports:
 * lo comparten `app.config.ts` (que lo valida al compilar y abre los App Links de Android) y la app (que lo lee para compartir).
 *
 * Solo un nombre de dominio en minúsculas, como `evocoach.es` o `invitar.evocoach.es`: sin esquema, puerto ni ruta, y sin
 * comodines, para que el filtro de intents no se abra a más de lo previsto.
 */
const INVITE_LINK_HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function isInviteLinkHost(value: string): boolean {
  return INVITE_LINK_HOST.test(value);
}
