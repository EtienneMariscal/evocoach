import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { CONSENT_PURPOSES, POLICY_VERSION } from '@/features/onboarding';

import type { ConsentRecord, RevocablePurpose } from '../domain/consent-status';

/** De dónde viene el consentimiento (uno de los valores que admite `consents_source_valid`). */
const CONSENT_SOURCE = 'settings';

const consentRow = z
  .object({ purpose: z.enum(CONSENT_PURPOSES), granted: z.boolean(), granted_at: z.string() })
  .transform(({ purpose, granted, granted_at }): ConsentRecord => ({
    purpose,
    granted,
    at: granted_at,
  }));

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const reply = schema.safeParse(data);
  if (!reply.success) {
    throw new AppError('unknown');
  }
  return reply.data;
}

/**
 * Los consentimientos de la propia cuenta (T9.2, ADR 0082). Todo lanza `AppError`:
 *   - `current`: lo último que dijo de cada finalidad (`current_consents`, bajo RLS). Solo las que esta versión de la app conoce.
 *   - `record`: da o retira uno (`record_consent`, que solo añade filas) y devuelve cómo queda. Retirar `health_data` termina además el vínculo
 *     del cliente, en la misma transacción (migración 035).
 */
export const consentsRepository = {
  async current(userId: string): Promise<readonly ConsentRecord[]> {
    const data = await execute(() =>
      getSupabase()
        .from('current_consents')
        .select('purpose, granted, granted_at')
        .eq('user_id', userId)
        .in('purpose', [...CONSENT_PURPOSES]),
    );
    return parse(z.array(consentRow), data);
  },

  async record(purpose: RevocablePurpose, granted: boolean): Promise<ConsentRecord> {
    const saved = parse(
      consentRow,
      await execute(() =>
        getSupabase().rpc('record_consent', {
          p_purpose: purpose,
          p_granted: granted,
          p_policy_version: POLICY_VERSION,
          p_source: CONSENT_SOURCE,
        }),
      ),
    );
    // Lo guardado tiene que ser lo pedido: no se da por retirado algo que la base dice que sigue dado (ni al revés).
    if (saved.purpose !== purpose || saved.granted !== granted) {
      throw new AppError('unknown');
    }
    return saved;
  },
};
