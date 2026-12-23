import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { localTimeFromDb } from '@/core/utils/local-time';

import {
  REMINDER_KINDS,
  WEEKDAYS,
  type Reminder,
  type ReminderInput,
  type Weekday,
} from '../domain/reminder';

const COLUMNS = 'id, kind, local_time, weekdays, enabled';

const weekday = z.literal(WEEKDAYS);

const reminderRow = z.object({
  id: z.string(),
  kind: z.enum(REMINDER_KINDS),
  local_time: z.string(),
  weekdays: z.array(weekday).nullable(),
  enabled: z.boolean(),
});

const linkRow = z.object({ checkin_weekday: weekday.nullable() }).nullable();

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const reply = schema.safeParse(data);
  if (!reply.success) {
    throw new AppError('unknown');
  }
  return reply.data;
}

function toReminder(row: z.infer<typeof reminderRow>): Reminder {
  const time = localTimeFromDb(row.local_time);
  if (time === null) {
    throw new AppError('unknown');
  }
  return {
    id: row.id,
    kind: row.kind,
    time,
    // La base no los ordena.
    weekdays: row.weekdays === null ? null : [...row.weekdays].sort((a, b) => a - b),
    enabled: row.enabled,
  };
}

const toColumns = ({ kind, time, weekdays, enabled }: ReminderInput) => ({
  kind,
  local_time: time,
  weekdays: weekdays === null ? null : [...weekdays],
  enabled,
});

/**
 * Los recordatorios de la propia cuenta (T8.10, ADR 0079), en `reminders` bajo RLS (migración 012: solo las filas propias). Se escriben en
 * línea, sin pasar por la outbox. Lanza `AppError`, nunca el mensaje del servidor.
 *   - `update`: `not_found` si ya no está (se borró desde otro móvil).
 *   - `remove`: borrar lo que ya no está no es un error.
 *   - `checkinWeekday`: el día del check-in que puso el profesional en el vínculo activo, o `null`.
 */
export const remindersRepository = {
  async list(userId: string): Promise<readonly Reminder[]> {
    const data = await execute(() =>
      getSupabase().from('reminders').select(COLUMNS).eq('user_id', userId),
    );
    return parse(z.array(reminderRow), data).map(toReminder);
  },

  async create(userId: string, input: ReminderInput): Promise<Reminder> {
    const data = await execute(() =>
      getSupabase()
        .from('reminders')
        .insert({ user_id: userId, ...toColumns(input) })
        .select(COLUMNS)
        .single(),
    );
    return toReminder(parse(reminderRow, data));
  },

  async update(id: string, input: ReminderInput): Promise<Reminder> {
    const data = await execute(() =>
      getSupabase()
        .from('reminders')
        .update(toColumns(input))
        .eq('id', id)
        .select(COLUMNS)
        .maybeSingle(),
    );
    if (data === null) {
      throw new AppError('not_found');
    }
    return toReminder(parse(reminderRow, data));
  },

  async remove(id: string): Promise<void> {
    await execute(() => getSupabase().from('reminders').delete().eq('id', id));
  },

  async checkinWeekday(userId: string): Promise<Weekday | null> {
    const data = await execute(() =>
      getSupabase()
        .from('client_links')
        .select('checkin_weekday')
        .eq('client_id', userId)
        .eq('status', 'active')
        .maybeSingle(),
    );
    return parse(linkRow, data)?.checkin_weekday ?? null;
  },
};
