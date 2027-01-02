import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Text } from '@/ui/primitives';

import {
  consentsFor,
  hasRequiredConsents,
  type ConsentChoices,
  type ConsentPurpose,
} from '../domain/consents';
import { isDraftComplete } from '../domain/onboarding';
import { isInvitationError } from '../domain/onboarding-outcome';
import { useOnboardingDraft } from '../hooks/onboarding-draft-store';
import { useCompleteOnboarding } from '../hooks/use-complete-onboarding';
import { ConsentCheckbox } from './ConsentCheckbox';
import { OnboardingFormError, StepLayout } from './StepLayout';

/**
 * Último paso: los consentimientos, sin nada premarcado. Sin los obligatorios no se puede terminar. Al pulsar se registran y
 * se completa el alta; si la puerta ve el alta hecha, saca de aquí a la persona sin que esta pantalla haga nada más.
 */
export function ConsentsScreen() {
  const { t } = useTranslation(['onboarding']);
  const router = useRouter();
  const role = useOnboardingDraft((state) => state.role);
  const complete = useOnboardingDraft(isDraftComplete);
  const [choices, setChoices] = useState<ConsentChoices>({});
  const { run, pending, error } = useCompleteOnboarding();

  if (role === null || !complete) {
    return <Redirect href="/role" />;
  }

  const { required, optional } = consentsFor(role);
  const change = (purpose: ConsentPurpose, checked: boolean) => {
    setChoices((current) => ({ ...current, [purpose]: checked }));
  };
  const renderGroup = (purposes: readonly ConsentPurpose[]) =>
    purposes.map((purpose) => (
      <ConsentCheckbox
        key={purpose}
        purpose={purpose}
        checked={choices[purpose] === true}
        disabled={pending}
        onChange={change}
      />
    ));

  return (
    <StepLayout
      title={t('onboarding:consents.title')}
      description={
        role === 'client'
          ? t('onboarding:consents.description.client')
          : t('onboarding:consents.description.professional')
      }
    >
      <Box gap={1}>
        <Text variant="label">{t('onboarding:consents.required')}</Text>
        {renderGroup(required)}
      </Box>
      {optional.length > 0 ? (
        <Box gap={1}>
          <Text variant="label">{t('onboarding:consents.optional')}</Text>
          {renderGroup(optional)}
        </Box>
      ) : null}
      <OnboardingFormError code={error} />
      <Button
        label={t('onboarding:consents.submit')}
        onPress={() => void run(choices)}
        disabled={!hasRequiredConsents(role, choices)}
        loading={pending}
        fullWidth
      />
      {error !== null && isInvitationError(error) ? (
        <Button
          variant="secondary"
          label={t('onboarding:consents.changeCode')}
          onPress={() => {
            useOnboardingDraft.getState().clearInvitation();
            router.replace('/invite-code');
          }}
          fullWidth
        />
      ) : null}
    </StepLayout>
  );
}
