// Cliente del servicio de Expo Push (T8.7, ADR 0076), sin nada de Deno: recibe su `fetch`, así que la prueba Jest lo ejercita entero.
// De la documentación de Expo: hasta 100 mensajes por envío y 1000 tickets por consulta de recibos; los tickets vuelven en el MISMO
// orden que los mensajes; los recibos sin resultado todavía no vienen. Aquí ninguna respuesta se cree sin comprobar su forma, y de un
// error solo queda su código (nunca el mensaje del proveedor, que trae el token).
import { z } from 'zod';

import type { ExpoMessage } from './messages.ts';

export const MAX_MESSAGES_PER_REQUEST = 100;
export const MAX_RECEIPTS_PER_REQUEST = 1000;
const TIMEOUT_MS = 10_000;

export interface ExpoConfig {
  baseUrl: string;
  /** Solo si el proyecto de Expo tiene activada la «seguridad reforzada» de push. */
  accessToken?: string | undefined;
}

export type Ticket = { ok: true; ticketId: string | null } | { ok: false; error: string };

export type SendOutcome = { ok: true; tickets: Ticket[] } | { ok: false; code: string };

export interface Receipt {
  ticketId: string;
  /** `null` = entregado. */
  error: string | null;
}

export type ReceiptsOutcome = { ok: true; receipts: Receipt[] } | { ok: false; code: string };

const CODE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un código de error del proveedor con forma de identificador; lo demás (podría llevar el token) es `Unknown`. */
export function errorCode(value: unknown): string {
  return typeof value === 'string' && CODE.test(value) ? value : 'Unknown';
}

const detailsSchema = z.object({ error: z.unknown().optional() }).optional();

const ticketSchema = z.union([
  z.object({ status: z.literal('ok'), id: z.string() }),
  z.object({ status: z.literal('error'), details: detailsSchema }),
]);

const errorsSchema = z.array(z.object({ code: z.unknown().optional() })).optional();

const sendResponseSchema = z.object({
  data: z.array(ticketSchema).optional(),
  errors: errorsSchema,
});

const receiptSchema = z.union([
  z.object({ status: z.literal('ok') }),
  z.object({ status: z.literal('error'), details: detailsSchema }),
]);

const receiptsResponseSchema = z.object({
  data: z.record(z.string(), receiptSchema).optional(),
  errors: errorsSchema,
});

type Post = { ok: true; body: unknown } | { ok: false; code: string };

async function post(
  fetchImpl: typeof fetch,
  config: ExpoConfig,
  path: string,
  payload: unknown,
): Promise<Post> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
    'Content-Type': 'application/json',
  };
  if (config.accessToken !== undefined) {
    headers['Authorization'] = `Bearer ${config.accessToken}`;
  }
  let response: Response;
  try {
    response = await fetchImpl(`${config.baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, code: 'network' };
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = z.object({ errors: errorsSchema }).safeParse(body);
    const code = parsed.success ? parsed.data.errors?.[0]?.code : undefined;
    return {
      ok: false,
      code: typeof code === 'string' && CODE.test(code) ? code : `http_${response.status}`,
    };
  }
  return { ok: true, body };
}

export async function sendMessages(
  fetchImpl: typeof fetch,
  config: ExpoConfig,
  messages: ExpoMessage[],
): Promise<SendOutcome> {
  const response = await post(fetchImpl, config, '/--/api/v2/push/send', messages);
  if (!response.ok) {
    return response;
  }
  const parsed = sendResponseSchema.safeParse(response.body);
  if (!parsed.success) {
    return { ok: false, code: 'bad_response' };
  }
  const { data, errors } = parsed.data;
  // Un fallo de la petición entera (p. ej. tokens de dos proyectos) viene con `errors` y sin un ticket por mensaje.
  if (data === undefined || data.length !== messages.length) {
    const code = errors?.[0]?.code;
    return { ok: false, code: typeof code === 'string' && CODE.test(code) ? code : 'bad_response' };
  }
  return {
    ok: true,
    tickets: data.map((ticket): Ticket =>
      ticket.status === 'ok'
        ? { ok: true, ticketId: UUID.test(ticket.id) ? ticket.id : null }
        : { ok: false, error: errorCode(ticket.details?.error) },
    ),
  };
}

export async function fetchReceipts(
  fetchImpl: typeof fetch,
  config: ExpoConfig,
  ticketIds: string[],
): Promise<ReceiptsOutcome> {
  const response = await post(fetchImpl, config, '/--/api/v2/push/getReceipts', { ids: ticketIds });
  if (!response.ok) {
    return response;
  }
  const parsed = receiptsResponseSchema.safeParse(response.body);
  if (!parsed.success || parsed.data.data === undefined) {
    return { ok: false, code: 'bad_response' };
  }
  const data = parsed.data.data;
  return {
    ok: true,
    // Solo lo que se preguntó: un id de más en la respuesta no toca nada.
    receipts: ticketIds.flatMap((ticketId): Receipt[] => {
      const receipt = Object.hasOwn(data, ticketId) ? data[ticketId] : undefined;
      if (receipt === undefined) {
        return [];
      }
      return [
        { ticketId, error: receipt.status === 'ok' ? null : errorCode(receipt.details?.error) },
      ];
    }),
  };
}
