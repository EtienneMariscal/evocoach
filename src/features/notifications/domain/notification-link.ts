import { z } from 'zod';

/**
 * A qué pantalla lleva pulsar un aviso (T8.11, ADR 0080). TypeScript puro. Hay dos clases:
 *   - el aviso del SERVIDOR trae solo su id (lo que pasa por Expo no dice qué es, ADR 0076): la app lee la fila y de su tipo y de sus
 *     identificadores sale la pantalla;
 *   - el RECORDATORIO de este móvil (T8.10) trae qué recuerda: abre su pantalla sin leer nada, también sin conexión.
 */

/** La zona de la app a la que pertenece una pantalla. */
export type LinkZone = 'client' | 'professional';

/** Lo que recuerda un recordatorio (los mismos tipos que `REMINDER_KINDS`: una prueba comprueba que cada uno abre su pantalla). */
const REMINDERS = ['meal', 'workout', 'weight', 'checkin'] as const;
type RemindedKind = (typeof REMINDERS)[number];

/** Qué se ha pulsado. */
export type NotificationLink =
  | { readonly kind: 'notice'; readonly id: string }
  | { readonly kind: 'reminder'; readonly reminder: RemindedKind };

export type Destination =
  /** Una pestaña: siempre está debajo de lo que haya abierto, así que se VUELVE a ella. */
  | { readonly zone: 'client'; readonly tab: '/client' | '/client/plan' | '/client/check-in' }
  | { readonly zone: 'professional'; readonly tab: '/professional/clients' }
  /** Una pantalla que se abre encima. */
  | { readonly zone: 'client'; readonly screen: '/client/weight/new' }
  | {
      readonly zone: 'client';
      readonly screen: {
        readonly pathname: '/client/checkin/[id]';
        readonly params: { readonly id: string };
      };
    }
  | {
      readonly zone: 'professional';
      readonly screen: {
        readonly pathname: '/professional/client/[id]';
        readonly params: { readonly id: string };
      };
    };

/** Un identificador con la forma que exige la base (`is_valid_notification_payload`). */
const id = z.guid();

const linkData = z.union([
  z
    .object({ notificationId: id })
    .transform((data): NotificationLink => ({ kind: 'notice', id: data.notificationId })),
  z
    .object({ reminder: z.enum(REMINDERS) })
    .transform((data): NotificationLink => ({ kind: 'reminder', reminder: data.reminder })),
]);

/** Lee los datos del aviso pulsado. `null` si no son de evocoach o les falta algo: entonces pulsarlo solo abre la app. */
export function parseNotificationData(data: unknown): NotificationLink | null {
  const parsed = linkData.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export function reminderDestination(reminder: RemindedKind): Destination {
  switch (reminder) {
    case 'meal':
    case 'workout':
      return { zone: 'client', tab: '/client' };
    case 'weight':
      return { zone: 'client', screen: '/client/weight/new' };
    case 'checkin':
      return { zone: 'client', tab: '/client/check-in' };
  }
}

/** Lo que dice la fila de un aviso del servidor: su tipo y sus identificadores. */
export interface Notice {
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

/**
 * La pantalla de un aviso del servidor. `null` si su tipo es de una versión posterior de la app o le falta el identificador: pulsarlo solo
 * abre la app, sin inventar un destino.
 */
export function noticeDestination({ kind, payload }: Notice): Destination | null {
  switch (kind) {
    case 'checkin_due': {
      const checkin = id.safeParse(payload['checkin_id']);
      return checkin.success
        ? {
            zone: 'client',
            screen: { pathname: '/client/checkin/[id]', params: { id: checkin.data } },
          }
        : null;
    }
    case 'plan_published':
      return { zone: 'client', tab: '/client/plan' };
    case 'client_inactive': {
      const client = id.safeParse(payload['client_id']);
      return client.success
        ? {
            zone: 'professional',
            screen: { pathname: '/professional/client/[id]', params: { id: client.data } },
          }
        : null;
    }
    case 'invitation_redeemed':
      return { zone: 'professional', tab: '/professional/clients' };
    default:
      return null;
  }
}
