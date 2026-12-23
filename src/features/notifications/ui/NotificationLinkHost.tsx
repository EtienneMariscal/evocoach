import type { LinkZone } from '../domain/notification-link';
import { useNotificationLinks } from '../hooks/use-notification-links';

/** Lleva a su pantalla el aviso que se pulsa mientras la zona está abierta, o el que la abrió. No pinta nada. */
export function NotificationLinkHost({ zone }: { readonly zone: LinkZone }): null {
  useNotificationLinks(zone);
  return null;
}
