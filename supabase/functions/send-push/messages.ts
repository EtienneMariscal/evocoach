// El texto de cada aviso (T8.7, ADR 0076). Se compone aquí, al enviar, a partir del TIPO: nada de lo que hay en la fila viaja al
// proveedor salvo el id del aviso y su tipo, que el propio título ya dice (ADR 0103). Ningún dato de salud, ningún nombre: el aviso se lee en la pantalla bloqueada de cualquiera y pasa
// por Expo y por Google (ADR 0010, regla 4 de CLAUDE.md). Solo hay español (como la app); otro idioma cae en él.

export interface PushText {
  title: string;
  body: string;
}

const ES: Record<string, PushText> = {
  checkin_due: { title: 'Tienes un check-in pendiente', body: 'Abre evocoach para contestarlo.' },
  plan_published: { title: 'Tu plan se ha actualizado', body: 'Abre evocoach para verlo.' },
  client_inactive: { title: 'Revisa tu panel', body: 'Un cliente lleva días sin actividad.' },
  invitation_redeemed: {
    title: 'Nueva vinculación',
    body: 'Alguien ha usado tu código de invitación.',
  },
  reminder: { title: 'Recordatorio', body: 'Abre evocoach.' },
};

/** Si mañana hay un tipo nuevo sin texto, el aviso sale genérico en lugar de no salir. */
const GENERIC: PushText = { title: 'evocoach', body: 'Tienes un aviso nuevo.' };

export function pushText(kind: string): PushText {
  return Object.hasOwn(ES, kind) ? (ES[kind] as PushText) : GENERIC;
}

/** El canal de Android que crea la app (`PUSH_CHANNEL_ID` de `core/notifications`): si no coincide, Android no enseña el aviso. */
export const CHANNEL_ID = 'default';

/** Un aviso que no llega en un día ya no tiene sentido (la cola lo cancela a las 24 h, y Expo también). */
export const TTL_SECONDS = 86_400;

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  channelId: string;
  ttl: number;
  data: { notificationId: string; type: string };
}

export function toExpoMessage(row: {
  notificationId: string;
  kind: string;
  expoToken: string;
}): ExpoMessage {
  const { title, body } = pushText(row.kind);
  return {
    to: row.expoToken,
    title,
    body,
    channelId: CHANNEL_ID,
    ttl: TTL_SECONDS,
    data: { notificationId: row.notificationId, type: row.kind },
  };
}
