import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { deviceTimeZone } from '@/core/utils/time-zone';
import { useSessionUser } from '@/features/auth';

import { onboardingRepository, type CompleteOnboardingInput } from '../data/onboarding-repository';
import { consentsToRecord, hasRequiredConsents, type ConsentChoices } from '../domain/consents';
import { isDraftComplete, type OnboardingDraft, type Role } from '../domain/onboarding';
import type { OnboardingOutcome } from '../domain/onboarding-outcome';
import { useOnboardingDraft } from './onboarding-draft-store';
import { useOnboardingAction } from './use-onboarding-action';
import { onboardingStateKey } from './use-onboarding-state';

function toInput(
  draft: OnboardingDraft,
  timeZone: string | undefined,
): CompleteOnboardingInput | null {
  if (!isDraftComplete(draft) || draft.role === null) {
    return null;
  }
  return {
    role: draft.role,
    fullName: draft.fullName,
    ...(draft.role === 'professional' ? { specialties: draft.specialties } : {}),
    ...(draft.role === 'client' && draft.invitationCode !== null
      ? { invitationCode: draft.invitationCode }
      : {}),
    ...(timeZone === undefined ? {} : { timeZone }),
  };
}

/**
 * El envío final del alta, en este orden:
 *  1. los consentimientos (cada finalidad, una sola vez aunque se reintente);
 *  2. `complete_onboarding`, que fija el rol (y canjea el código del cliente). Es el punto sin retorno: va el último para que
 *     un fallo antes deje la cuenta sin rol y se pueda repetir entero.
 * Si la base de datos rechaza la zona horaria del dispositivo (`invalid_onboarding`), se reintenta sin ella y manda la de
 * por defecto. Al terminar, el estado del alta pasa a «hecho»; la puerta de las pantallas del alta vacía entonces el
 * borrador y saca a la persona de ellas.
 */
export function useCompleteOnboarding() {
  const user = useSessionUser();
  const queryClient = useQueryClient();
  const userId = user?.id;

  const submit = useCallback(
    async (choices: ConsentChoices): Promise<OnboardingOutcome<{ role: Role }>> => {
      if (userId === undefined) {
        return { ok: false, error: 'auth' };
      }
      const draft = useOnboardingDraft.getState();
      if (draft.role === null) {
        return { ok: false, error: 'invalid_onboarding' };
      }
      if (!hasRequiredConsents(draft.role, choices)) {
        return { ok: false, error: 'consent_missing' };
      }
      const timeZone = deviceTimeZone();
      const input = toInput(draft, timeZone);
      if (input === null) {
        return { ok: false, error: 'invalid_onboarding' };
      }

      for (const { purpose, granted } of consentsToRecord(draft.role, choices)) {
        if (useOnboardingDraft.getState().recordedConsents[purpose] === granted) {
          continue;
        }
        const recorded = await onboardingRepository.recordConsent(purpose, granted);
        if (!recorded.ok) {
          return recorded;
        }
        useOnboardingDraft.getState().markConsentRecorded(purpose, granted);
      }

      let result = await onboardingRepository.completeOnboarding(input);
      const withoutZone = timeZone === undefined ? null : toInput(draft, undefined);
      if (!result.ok && result.error === 'invalid_onboarding' && withoutZone !== null) {
        result = await onboardingRepository.completeOnboarding(withoutZone);
      }

      if (result.ok) {
        // El borrador NO se vacía aquí: la pantalla sigue pintada hasta que la puerta (que lo vacía al ver «hecho») la
        // reemplaza; vaciarlo antes la mandaría un instante a la elección del rol.
        queryClient.setQueryData(onboardingStateKey(userId), {
          completed: true,
          role: result.role,
          fullName: input.fullName,
        });
      } else if (result.error === 'already_onboarded') {
        // Otro dispositivo ya la completó: se vuelve a leer el estado y la puerta manda a la pantalla de inicio.
        void queryClient.invalidateQueries({ queryKey: onboardingStateKey(userId) });
      }
      return result;
    },
    [userId, queryClient],
  );

  return useOnboardingAction(submit);
}
