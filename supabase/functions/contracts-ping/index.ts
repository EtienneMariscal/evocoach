// Función de prueba del spike T0.11 (ADR 0007). No es parte del producto: se borra de staging al
// terminar el spike. Valida la petición con un esquema que vive FUERA de `supabase/functions`.
import { apiErrorSchema, type ApiError } from '../../../shared/contracts/common.ts';
import {
  pingRequestSchema,
  pingResponseSchema,
  type PingResponse,
} from '../../../shared/contracts/ping.ts';

function json(body: ApiError | PingResponse, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fail(status: number, code: string, message: string): Response {
  return json(apiErrorSchema.parse({ error: { code, message } }), status);
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return fail(405, 'method_not_allowed', 'Solo se admite POST');
  }

  const parsed = pingRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, 'validation', 'Petición no válida');
  }

  const response = pingResponseSchema.parse({
    ok: true,
    echo: parsed.data.message,
    localDate: parsed.data.localDate,
    runtime: `deno ${Deno.version.deno}`,
  });
  return json(response, 200);
});
