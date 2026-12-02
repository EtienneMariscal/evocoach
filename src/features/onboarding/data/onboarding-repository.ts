import { z } from 'zod';

import { getSupabase } from '@/core/supabase';

import { CONSENT_SOURCE, POLICY_VERSION, type ConsentPurpose } from '../domain/consents';
import {
  ROLES,
  SPECIALTIES,
  type OnboardingState,
  type ProfessionalPreview,
  type Role,
  type Specialty,
} from '../domain/onboarding';
import {
  OnboardingError,
  classifyResultError,
  classifyRpcError,
  type OnboardingOutcome,
} from '../domain/onboarding-error';

const stateRow = z.object({
  role: z.enum(ROLES).nullable(),
  onboarding_completed_at: z.string().nullable(),
});

const previewReply = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    professional: z.object({
      full_name: z.string(),
      business_name: z.string().nullable(),
      specialties: z.array(z.enum(SPECIALTIES)),
    }),
  }),
  z.object({ ok: z.literal(false), error: z.unknown() }),
]);

const completeReply = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), role: z.enum(ROLES) }),
  z.object({ ok: z.literal(false), error: z.unknown() }),
]);

export type CompleteOnboardingInput = {
  readonly role: Role;
  readonly fullName: string;
  readonly specialties?: readonly Specialty[];
  readonly invitationCode?: string;
  /** Zona horaria IANA del dispositivo. Sin ella la base de datos usa `Europe/Madrid`. */
  readonly timeZone?: string;
};

const UNKNOWN = { ok: false, error: 'unknown' } as const;

/**
 * Ejecuta una RPC y reduce el resultado a «bien» o un código de error. No lanza ni repite jamás el mensaje del servidor:
 * el de una restricción incluye la fila entera (con el nombre de la persona).
 */
async function call<T extends object>(
  run: () => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>,
  parse: (data: unknown) => OnboardingOutcome<T>,
): Promise<OnboardingOutcome<T>> {
  try {
    const { data, error } = await run();
    return error === null ? parse(data) : { ok: false, error: classifyRpcError(error) };
  } catch {
    return UNKNOWN;
  }
}

/** El alta de una persona: lee su estado, comprueba un código de invitación, registra consentimientos y completa el perfil. */
export const onboardingRepository = {
  /** Si la persona ya completó el alta y con qué rol. Lanza `OnboardingError` (para TanStack Query). */
  async readState(userId: string): Promise<OnboardingState> {
    try {
      const { data, error } = await getSupabase()
        .from('profiles')
        .select('role, onboarding_completed_at')
        .eq('id', userId)
        .maybeSingle();
      if (error !== null) {
        throw new OnboardingError(classifyRpcError(error));
      }
      const row = stateRow.safeParse(data);
      if (!row.success) {
        throw new OnboardingError('unknown');
      }
      return {
        completed: row.data.role !== null && row.data.onboarding_completed_at !== null,
        role: row.data.role,
      };
    } catch (error) {
      throw error instanceof OnboardingError ? error : new OnboardingError('unknown');
    }
  },

  /** Quién invita con ese código, para confirmarlo antes de seguir. Cuenta como intento (10 por hora y 30 al día, compartidos con el canje). */
  previewInvitation: (
    code: string,
  ): Promise<OnboardingOutcome<{ professional: ProfessionalPreview }>> =>
    call<{ professional: ProfessionalPreview }>(
      () => getSupabase().rpc('preview_invitation', { p_code: code }),
      (data) => {
        const reply = previewReply.safeParse(data);
        if (!reply.success) {
          return UNKNOWN;
        }
        if (!reply.data.ok) {
          return { ok: false, error: classifyResultError(reply.data.error) };
        }
        const { full_name, business_name, specialties } = reply.data.professional;
        return {
          ok: true,
          professional: { fullName: full_name, businessName: business_name, specialties },
        };
      },
    ),

  /** Fija el rol (una sola vez) y rellena el perfil. El cliente canjea además el código y queda vinculado. */
  completeOnboarding: (
    input: CompleteOnboardingInput,
  ): Promise<OnboardingOutcome<{ role: Role }>> =>
    call<{ role: Role }>(
      () =>
        getSupabase().rpc('complete_onboarding', {
          p_role: input.role,
          p_full_name: input.fullName,
          // `exactOptionalPropertyTypes`: lo que no hay se omite, no se pasa `undefined`.
          ...(input.specialties === undefined ? {} : { p_specialties: [...input.specialties] }),
          ...(input.invitationCode === undefined
            ? {}
            : { p_invitation_code: input.invitationCode }),
          ...(input.timeZone === undefined ? {} : { p_timezone: input.timeZone }),
        }),
      (data) => {
        const reply = completeReply.safeParse(data);
        if (!reply.success) {
          return UNKNOWN;
        }
        return reply.data.ok
          ? { ok: true, role: reply.data.role }
          : { ok: false, error: classifyResultError(reply.data.error) };
      },
    ),

  /** Registra un consentimiento (o su negativa) de la versión de textos vigente. Repetir lo vigente no crea otra fila. */
  recordConsent: (purpose: ConsentPurpose, granted: boolean): Promise<OnboardingOutcome> =>
    call<object>(
      () =>
        getSupabase().rpc('record_consent', {
          p_purpose: purpose,
          p_granted: granted,
          p_policy_version: POLICY_VERSION,
          p_source: CONSENT_SOURCE,
        }),
      () => ({ ok: true }),
    ),
};
