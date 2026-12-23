import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { localTimeFromDb } from '@/core/utils/local-time';

import type { KindPreference, PreferenceKind } from '../domain/notification-preferences';

const COLUMNS = 'kind, enabled, quiet_start, quiet_end';

const time = z
  .string()
  .transform((value, context) => {
    const parsed = localTimeFromDb(value);
    if (parsed === null) {
      context.addIssue({ code: 'custom', message: 'time' });
      return z.NEVER;
    }
    return parsed;
  })
  .nullable();

const row = z.object({
  kind: z.enum(['plan_published', 'checkin_due', 'client_inactive']),
  enabled: z.boolean(),
  quiet_start: time,
  quiet_end: time,
});

function toKindPreferences(data: unknown): readonly KindPreference[] {
  const reply = z.array(row).safeParse(data);
  if (!reply.success) {
    throw new AppError('unknown');
  }
  return reply.data.map((item) => ({
    kind: item.kind,
    enabled: item.enabled,
    quiet:
      item.quiet_start === null || item.quiet_end === null
        ? null
        : { start: item.quiet_start, end: item.quiet_end },
  }));
}

/**
 * Las preferencias de aviso de la propia cuenta (T8.9, ADR 0078), en `notification_preferences` bajo RLS (migración 012: solo las filas
 * propias). Lanza `AppError`, nunca el mensaje del servidor.
 *   - `read`: las filas de los tipos pedidos. Un tipo sin fila no sale: significa «activado y sin horas silenciosas».
 *   - `save`: escribe todas en UNA petición (un `upsert` por usuario y tipo: o se guardan todas o ninguna) y devuelve lo guardado.
 */
export const notificationPreferencesRepository = {
  async read(userId: string, kinds: readonly PreferenceKind[]): Promise<readonly KindPreference[]> {
    const data = await execute(() =>
      getSupabase()
        .from('notification_preferences')
        .select(COLUMNS)
        .eq('user_id', userId)
        .in('kind', [...kinds]),
    );
    return toKindPreferences(data);
  },

  async save(userId: string, rows: readonly KindPreference[]): Promise<readonly KindPreference[]> {
    const data = await execute(() =>
      getSupabase()
        .from('notification_preferences')
        .upsert(
          rows.map(({ kind, enabled, quiet }) => ({
            user_id: userId,
            kind,
            enabled,
            quiet_start: quiet?.start ?? null,
            quiet_end: quiet?.end ?? null,
          })),
          { onConflict: 'user_id,kind' },
        )
        .select(COLUMNS),
    );
    return toKindPreferences(data);
  },
};
