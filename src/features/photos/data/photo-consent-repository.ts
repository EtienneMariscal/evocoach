import { z } from 'zod';

import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { CONSENT_VERSIONS } from '@/features/onboarding';

const consentRow = z.object({ granted: z.boolean() }).nullable();

/** De dónde viene este consentimiento (uno de los valores que admite `consents_source_valid`): se pidió dentro de la app. */
const CONSENT_SOURCE = 'app';

/**
 * El consentimiento de las fotos de progreso (T7.2, ADR 0059): lo que el cliente decide sobre que su profesional vea sus fotos. Se
 * lee de `current_consents` (la última fila de la finalidad; bajo RLS, cada uno ve las suyas) y se da con `record_consent` (solo
 * añade filas y es idempotente). El resto de consentimientos y su retirada llegan con T9.2.
 */
export const photoConsentRepository = {
  /** `true` si el último consentimiento de fotos es «concedido»; sin ninguno registrado, `false`. */
  async isGranted(userId: string): Promise<boolean> {
    const data = await execute(() =>
      getSupabase()
        .from('current_consents')
        .select('granted')
        .eq('user_id', userId)
        .eq('purpose', 'progress_photos')
        .maybeSingle(),
    );
    return consentRow.parse(data)?.granted ?? false;
  },

  async grant(): Promise<void> {
    await execute(() =>
      getSupabase().rpc('record_consent', {
        p_purpose: 'progress_photos',
        p_granted: true,
        p_policy_version: CONSENT_VERSIONS.progress_photos,
        p_source: CONSENT_SOURCE,
      }),
    );
  },
};
