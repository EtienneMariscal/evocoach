import { zodResolver } from '@hookform/resolvers/zod';
import { Redirect, useRouter } from 'expo-router';
import { useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Button, Text } from '@/ui/primitives';

import {
  FULL_NAME_MAX_LENGTH,
  clientProfileSchema,
  type ClientProfileValues,
} from '../domain/onboarding';
import { useOnboardingDraft } from '../hooks/onboarding-draft-store';
import { FormField } from './FormField';
import { StepLayout } from './StepLayout';

/** Datos del cliente: solo el nombre (lo demás es opcional y llega más adelante). */
export function ClientProfileScreen() {
  const { t } = useTranslation(['onboarding']);
  const router = useRouter();
  const role = useOnboardingDraft((state) => state.role);
  const invitationCode = useOnboardingDraft((state) => state.invitationCode);
  const professional = useOnboardingDraft((state) => state.professional);
  const saveClientName = useOnboardingDraft((state) => state.saveClientName);
  const { control, handleSubmit } = useForm<ClientProfileValues>({
    resolver: zodResolver(clientProfileSchema),
    defaultValues: { fullName: useOnboardingDraft.getState().fullName },
  });

  if (role !== 'client') {
    return <Redirect href="/role" />;
  }
  if (invitationCode === null) {
    return <Redirect href="/invite-code" />;
  }

  const submit = handleSubmit((values) => {
    saveClientName(values.fullName);
    router.push('/consents');
  });

  return (
    <StepLayout
      title={t('onboarding:client.title')}
      description={t('onboarding:client.description')}
    >
      {professional !== null ? (
        <Text tone="secondary">
          {t('onboarding:client.invitedBy', { name: professional.fullName })}
        </Text>
      ) : null}
      <FormField
        control={control}
        name="fullName"
        testID="onboarding-full-name"
        label={t('onboarding:fields.fullName')}
        helper={t('onboarding:fields.fullNameHint')}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        maxLength={FULL_NAME_MAX_LENGTH}
      />
      <Button label={t('onboarding:client.submit')} onPress={() => void submit()} fullWidth />
    </StepLayout>
  );
}
