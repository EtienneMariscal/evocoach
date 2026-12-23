// Lógica de la Edge Function `send-push` (T8.7, ADR 0076), SIN nada de Deno ni de Supabase: recibe sus dependencias, así que la prueba
// Jest (`__tests__/handler.test.ts`) la ejercita entera y el CI la ejecuta. `index.ts` solo las conecta.
//
// Cada llamada hace dos cosas: (1) envía lo que reclama de la cola, en peticiones de hasta 100 mensajes sin partir los dispositivos de
// un mismo aviso, y anota el resultado petición a petición; (2) pide los recibos de lo enviado hace 15 min o más. Una petición que
// falla entera no se anota: el reclamo vence y la cola la reintenta.
import {
  MAX_MESSAGES_PER_REQUEST,
  type Receipt,
  type ReceiptsOutcome,
  type SendOutcome,
} from './expo.ts';
import { toExpoMessage, type ExpoMessage } from './messages.ts';

export const CLAIM_NOTIFICATIONS = 50;
export const CLAIM_RECEIPTS = 1000;
export const SECRET_HEADER = 'x-send-push-secret';

/** Una fila de `claim_push_messages`: un aviso y uno de sus dispositivos. */
export interface ClaimedMessage {
  notificationId: string;
  kind: string;
  tokenId: string;
  expoToken: string;
}

/** Lo que se anota por mensaje, con las claves que espera `record_push_results`. */
export interface PushResult {
  notification_id: string;
  token_id: string;
  ok: boolean;
  ticket_id: string | null;
  error: string | null;
}

export interface SendPushDeps {
  /** El secreto compartido con el job (`SEND_PUSH_SECRET`); sin él la función no hace nada. */
  secret: string | undefined;
  claimMessages(limit: number): Promise<ClaimedMessage[]>;
  recordResults(results: PushResult[]): Promise<void>;
  claimReceipts(limit: number): Promise<string[]>;
  recordReceipts(receipts: { ticket_id: string; error: string | null }[]): Promise<void>;
  send(messages: ExpoMessage[]): Promise<SendOutcome>;
  receipts(ticketIds: string[]): Promise<ReceiptsOutcome>;
  /** Solo códigos y cuentas: nunca un token, un id de persona ni el texto de un aviso. */
  log(event: string, fields: { code?: string; count?: number }): void;
}

export interface Summary {
  sent: number;
  failed: number;
  receipts: number;
}

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } as const;

function reply(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/** Comparación en tiempo constante (para textos del mismo largo): no delata el secreto carácter a carácter. */
export function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let difference = a.length ^ b.length;
  for (let index = 0; index < b.length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

/** Trocea en peticiones de hasta `max` mensajes sin separar los dispositivos de un aviso (su resultado se anota de una vez). */
export function chunkByNotification(
  rows: ClaimedMessage[],
  max: number = MAX_MESSAGES_PER_REQUEST,
): ClaimedMessage[][] {
  const groups = new Map<string, ClaimedMessage[]>();
  for (const row of rows) {
    const group = groups.get(row.notificationId);
    if (group === undefined) {
      groups.set(row.notificationId, [row]);
    } else {
      group.push(row);
    }
  }
  const chunks: ClaimedMessage[][] = [];
  let current: ClaimedMessage[] = [];
  for (const group of groups.values()) {
    if (current.length > 0 && current.length + group.length > max) {
      chunks.push(current);
      current = [];
    }
    current.push(...group);
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

/** Expo rechaza la petición ENTERA si lleva tokens de dos proyectos (y cualquiera puede registrar un token ajeno). */
const MIXED_PROJECTS = 'PUSH_TOO_MANY_EXPERIENCE_IDS';

/** Envía una petición y anota su resultado. Si falla por tokens de dos proyectos, repite aviso por aviso: solo se pierde el afectado. */
async function sendChunk(
  deps: SendPushDeps,
  chunk: ClaimedMessage[],
  summary: Summary,
): Promise<void> {
  const outcome = await deps.send(chunk.map(toExpoMessage));
  if (!outcome.ok) {
    const groups = chunkByNotification(chunk, 1);
    if (outcome.code === MIXED_PROJECTS && groups.length > 1) {
      for (const group of groups) {
        await sendChunk(deps, group, summary);
      }
      return;
    }
    deps.log('send_push.request_failed', { code: outcome.code, count: chunk.length });
    return;
  }
  const results = chunk.map((row, index): PushResult => {
    const ticket = outcome.tickets[index];
    return ticket?.ok === true
      ? {
          notification_id: row.notificationId,
          token_id: row.tokenId,
          ok: true,
          ticket_id: ticket.ticketId,
          error: null,
        }
      : {
          notification_id: row.notificationId,
          token_id: row.tokenId,
          ok: false,
          ticket_id: null,
          error: ticket?.error ?? 'Unknown',
        };
  });
  await deps.recordResults(results);
  summary.sent += results.filter((result) => result.ok).length;
  summary.failed += results.filter((result) => !result.ok).length;
}

async function sendPending(deps: SendPushDeps, summary: Summary): Promise<void> {
  const rows = await deps.claimMessages(CLAIM_NOTIFICATIONS);
  for (const chunk of chunkByNotification(rows)) {
    await sendChunk(deps, chunk, summary);
  }
}

/** Errores que no son del dispositivo sino de la configuración del proyecto: merecen verse en los registros. */
const CONFIGURATION_ERRORS = ['InvalidCredentials', 'MismatchSenderId', 'InvalidProviderToken'];

async function checkReceipts(deps: SendPushDeps, summary: Summary): Promise<void> {
  const ticketIds = await deps.claimReceipts(CLAIM_RECEIPTS);
  if (ticketIds.length === 0) {
    return;
  }
  const outcome = await deps.receipts(ticketIds);
  if (!outcome.ok) {
    deps.log('send_push.receipts_failed', { code: outcome.code, count: ticketIds.length });
    return;
  }
  for (const code of CONFIGURATION_ERRORS) {
    const count = outcome.receipts.filter((receipt: Receipt) => receipt.error === code).length;
    if (count > 0) {
      deps.log('send_push.configuration_error', { code, count });
    }
  }
  if (outcome.receipts.length === 0) {
    return;
  }
  await deps.recordReceipts(
    outcome.receipts.map((receipt) => ({ ticket_id: receipt.ticketId, error: receipt.error })),
  );
  summary.receipts += outcome.receipts.length;
}

export function createSendPushHandler(deps: SendPushDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== 'POST') {
      return reply({ error: { code: 'validation' } }, 405);
    }
    if (deps.secret === undefined) {
      deps.log('send_push.not_configured', { code: 'server' });
      return reply({ error: { code: 'server' } }, 500);
    }
    if (!sameSecret(req.headers.get(SECRET_HEADER) ?? '', deps.secret)) {
      return reply({ error: { code: 'auth' } }, 401);
    }

    const summary: Summary = { sent: 0, failed: 0, receipts: 0 };
    let broken = false;
    // Los recibos se piden aunque el envío falle, y al revés: son trabajos independientes.
    for (const [event, phase] of [
      ['send_push.send_crashed', sendPending],
      ['send_push.receipts_crashed', checkReceipts],
    ] as const) {
      try {
        await phase(deps, summary);
      } catch {
        // Sin el error: podría llevar un token o el detalle de una fila.
        deps.log(event, { code: 'server' });
        broken = true;
      }
    }
    return broken ? reply({ error: { code: 'server' } }, 500) : reply(summary, 200);
  };
}
