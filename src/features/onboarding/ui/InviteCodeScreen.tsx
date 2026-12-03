import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';

import { useTranslation } from '@/core/i18n';

import { useOnboardingDraft } from '../hooks/onboarding-draft-store';
import { InvitationCodeStep, type FoundProfessional } from './InvitationCodeStep';

/**
 * Paso del cliente: el código de invitación. Se comprueba con `preview_invitation` y se enseña quién invita
 * (`InvitationCodeStep`); el canje real ocurre al terminar el alta, junto con el rol.
 */
export function InviteCodeScreen() {
  const { t } = useTranslation(['onboarding']);
  const router = useRouter();
  const role = useOnboardingDraft((state) => state.role);
  const saveInvitation = useOnboardingDraft((state) => state.saveInvitation);
  const clearInvitation = useOnboardingDraft((state) => state.clearInvitation);
  const [initialFound] = useState<FoundProfessional | null>(() => {
    const { invitationCode, professional } = useOnboardingDraft.getState();
    return invitationCode !== null && professional !== null
      ? { code: invitationCode, professional }
      : null;
  });

  if (role !== 'client') {
    return <Redirect href="/role" />;
  }

  return (
    <InvitationCodeStep
      description={t('onboarding:invite.description')}
      initialFound={initialFound}
      confirmLabel={t('onboarding:invite.confirm')}
      onConfirm={(found) => {
        saveInvitation(found.code, found.professional);
        router.push('/client-profile');
      }}
      onAnother={clearInvitation}
    />
  );
}
