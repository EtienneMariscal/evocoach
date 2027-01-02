import { z } from 'zod';

import { AppError, mapResultError, mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { CONSENT_SOURCE, CONSENT_VERSIONS, type ConsentPurpose } from '../domain/consents';
import {
  ROLES,
  SPECIALTIES,
  type OnboardingState,
  type ProfessionalPreview,
  type Role,
  type Specialty,
} from '../domain/onboarding';
import type { OnboardingOutcome } from '../domain/onboarding-outcome';

const stateRow = z.object({
  role: z.enum(ROLES).nullable(),
  onboarding_completed_at: z.string().nullable(),
  full_name: z.string().nullable(),
  deletion_requests: z.array(z.object({ execute_after: z.string() })),
  current_consents: z.array(
    z
      .object({ purpose: z.string(), granted: z.boolean(), policy_version: z.string() })
      .transform(({ purpose, granted, policy_version }) => ({
        purpose,
        granted,
        version: policy_version,
      })),
  ),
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
 * El código de un fallo en el alta. Un dato que la base de datos rechaza (una restricción, un nulo) es, aquí, «los datos del
 * alta no son válidos»: tiene su propio texto, que indica qué revisar.
 */
function failureCode(error: unknown): AppErrorCode {
  const { code } = mapSupabaseError(error);
  return code === 'validation' ? 'invalid_onboarding' : code;
}

/**
 * Ejecuta una RPC y reduce el resultado a «bien» o un código de error. No lanza ni repite jamás el mensaje del servidor:
 * el de una restricción incluye la fila entera (con el nombre de la persona).
 */
async function call<T extends object>(
  run: () => PromiseLike<{ data: unknown; error: unknown }>,
  parse: (data: unknown) => OnboardingOutcome<T>,
): Promise<OnboardingOutcome<T>> {
  try {
    const { data, error } = await run();
    return error === null ? parse(data) : { ok: false, error: failureCode(error) };
  } catch (error) {
    return { ok: false, error: failureCode(error) };
  }
}

/** Lee la fila del perfil, con la solicitud de borrado que siga en marcha (como mucho una) y lo último que contestó a cada permiso. Una excepción del cliente se reduce a un `AppError` (nunca su mensaje). */
async function fetchStateRow(userId: string) {
  try {
    return await getSupabase()
      .from('profiles')
      .select(
        'role, onboarding_completed_at, full_name, deletion_requests(execute_after), current_consents(purpose, granted, policy_version)',
      )
      .eq('id', userId)
      .is('deletion_requests.cancelled_at', null)
      .is('deletion_requests.completed_at', null)
      .maybeSingle();
  } catch (error) {
    throw mapSupabaseError(error);
  }
}

/** El alta de una persona: lee su estado, comprueba un código de invitación, registra consentimientos y completa el perfil. */
export const onboardingRepository = {
  /** Si la persona ya completó el alta, con qué rol, si ha pedido borrar la cuenta y qué ha aceptado. Lanza `AppError` (para TanStack Query). */
  async readState(userId: string): Promise<OnboardingState> {
    const { data, error } = await fetchStateRow(userId);
    if (error !== null) {
      throw mapSupabaseError(error);
    }
    const row = stateRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return {
      completed: row.data.role !== null && row.data.onboarding_completed_at !== null,
      role: row.data.role,
      deletesAt: row.data.deletion_requests[0]?.execute_after ?? null,
      fullName: row.data.full_name,
      consents: row.data.current_consents,
    };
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
          return { ok: false, error: mapResultError(reply.data.error).code };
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
          : { ok: false, error: mapResultError(reply.data.error).code };
      },
    ),

  /** Registra un consentimiento (o su negativa) de la versión de textos vigente. Repetir lo vigente no crea otra fila. */
  recordConsent: (purpose: ConsentPurpose, granted: boolean): Promise<OnboardingOutcome> =>
    call<object>(
      () =>
        getSupabase().rpc('record_consent', {
          p_purpose: purpose,
          p_granted: granted,
          p_policy_version: CONSENT_VERSIONS[purpose],
          p_source: CONSENT_SOURCE,
        }),
      () => ({ ok: true }),
    ),
};
