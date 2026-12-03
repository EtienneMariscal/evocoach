import Constants from 'expo-constants';

import { isInviteLinkHost } from './invite-link-host';

/**
 * El dominio de los enlaces de invitación de esta compilación (`extra.inviteLinkHost`, que fija `app.config.ts` desde la
 * variable `INVITE_LINK_HOST` del perfil de EAS), o `null` si no hay: mientras no se confirme el dominio (T0.1) y esté puesto
 * su `assetlinks.json`, la app no comparte enlaces, solo el código. No lanza: un valor que no vale se trata como ausente.
 */
export function readInviteLinkHost(): string | null {
  const raw: unknown = Constants.expoConfig?.extra?.inviteLinkHost;
  return typeof raw === 'string' && isInviteLinkHost(raw) ? raw : null;
}
