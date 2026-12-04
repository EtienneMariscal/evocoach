import { mapSupabaseError } from '@/core/errors';

/** Ejecuta una petición y devuelve sus datos, o lanza un `AppError` (nunca el mensaje del servidor). */
export async function execute(
  request: () => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<unknown> {
  let reply: { data: unknown; error: unknown };
  try {
    reply = await request();
  } catch (error) {
    throw mapSupabaseError(error);
  }
  if (reply.error !== null) {
    throw mapSupabaseError(reply.error);
  }
  return reply.data;
}
