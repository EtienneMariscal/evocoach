import {
  dataExportSchema,
  exportDownloadSchema,
  type DataExport,
  type ExportMyDataRequest,
} from '@contracts/export-my-data';
import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

async function call<T>(schema: z.ZodType<T>, body: ExportMyDataRequest): Promise<T> {
  const reply = schema.safeParse(
    await execute(() => getSupabase().functions.invoke('export-my-data', { body })),
  );
  if (!reply.success) {
    throw new AppError('unknown');
  }
  return reply.data;
}

const readyRowsSchema = z.array(
  z
    .object({ files: z.number(), expires_at: z.string() })
    .transform(({ files, expires_at }): DataExport => ({ files, expiresAt: expires_at })),
);

/**
 * La copia de los datos de la propia cuenta (T9.6, ADR 0091). Todo lanza `AppError`:
 *   - `ready`: la que se puede descargar ya, o `null`. Se lee de su tabla (la RLS solo deja ver las propias): no prepara nada;
 *   - `prepare`: prepara UN archivo más y dice por dónde va. Está lista cuando `expiresAt` tiene fecha;
 *   - `downloadUrl`: la dirección para bajar un archivo. Es una credencial de 5 minutos: se abre y no se guarda.
 */
export const dataExportRepository = {
  async ready(): Promise<DataExport | null> {
    const rows = readyRowsSchema.safeParse(
      await execute(() =>
        getSupabase()
          .from('data_exports')
          .select('files,expires_at')
          .gt('expires_at', new Date().toISOString())
          .order('ready_at', { ascending: false })
          .limit(1),
      ),
    );
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data[0] ?? null;
  },

  prepare: (): Promise<DataExport> => call(dataExportSchema, { action: 'prepare' }),

  async downloadUrl(file: number): Promise<string> {
    return (await call(exportDownloadSchema, { action: 'download', file })).url;
  },
};
