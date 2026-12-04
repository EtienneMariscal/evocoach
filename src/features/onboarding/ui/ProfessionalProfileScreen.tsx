import { zodResolver } from '@hookform/resolvers/zod';
import { Redirect, useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Checkbox, Text } from '@/ui/primitives';

import {
  FULL_NAME_MAX_LENGTH,
  SPECIALTIES,
  professionalProfileSchema,
  type ProfessionalProfileValues,
} from '../domain/onboarding';
import { useOnboardingDraft } from '../hooks/onboarding-draft-store';
import { FormField, ValidationMessage } from './FormField';
import { StepLayout } from './StepLayout';

/** Datos del profesional: nombre y especialidades. */
export function ProfessionalProfileScreen() {
  const { t } = useTranslation(['onboarding']);
  const router = useRouter();
  const role = useOnboardingDraft((state) => state.role);
  const saveProfessionalProfile = useOnboardingDraft((state) => state.saveProfessionalProfile);
  const { control, handleSubmit } = useForm<ProfessionalProfileValues>({
    resolver: zodResolver(professionalProfileSchema),
    defaultValues: {
      fullName: useOnboardingDraft.getState().fullName,
      specialties: [...useOnboardingDraft.getState().specialties],
    },
  });

  if (role !== 'professional') {
    return <Redirect href="/role" />;
  }

  const submit = handleSubmit((values) => {
    saveProfessionalProfile(values);
    router.push('/consents');
  });

  return (
    <StepLayout
      title={t('onboarding:professional.title')}
      description={t('onboarding:professional.description')}
    >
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
      <Controller
        control={control}
        name="specialties"
        render={({ field, fieldState }) => (
          <Box gap={1}>
            <Text variant="label">{t('onboarding:professional.specialties')}</Text>
            {SPECIALTIES.map((specialty) => (
              <Checkbox
                key={specialty}
                label={t(`onboarding:specialties.${specialty}`)}
                checked={field.value.includes(specialty)}
                onCheckedChange={(checked) => {
                  field.onChange(
                    checked
                      ? [...field.value, specialty]
                      : field.value.filter((current) => current !== specialty),
                  );
                }}
              />
            ))}
            <ValidationMessage code={fieldState.error?.message} />
          </Box>
        )}
      />
      <Button label={t('onboarding:professional.submit')} onPress={() => void submit()} fullWidth />
    </StepLayout>
  );
}
