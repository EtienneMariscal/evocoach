import { zodResolver } from '@hookform/resolvers/zod';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Card, Text } from '@/ui/primitives';

import {
  INVITATION_CODE_INPUT_MAX_LENGTH,
  invitationCodeSchema,
  normalizeInvitationCode,
  type InvitationCodeValues,
  type ProfessionalPreview,
} from '../domain/onboarding';
import { useOnboardingDraft } from '../hooks/onboarding-draft-store';
import { usePendingInvitation } from '../hooks/pending-invitation-store';
import { usePreviewInvitation } from '../hooks/use-preview-invitation';
import { FormField } from './FormField';
import { OnboardingFormError, StepLayout } from './StepLayout';

type Found = { readonly code: string; readonly professional: ProfessionalPreview };

/** Quien invita, para que la persona confirme que es quien esperaba antes de seguir. */
function ProfessionalCard({ professional }: { professional: ProfessionalPreview }) {
  const { t } = useTranslation(['onboarding']);

  return (
    <Card>
      <Text variant="heading">{professional.fullName}</Text>
      {professional.businessName !== null ? (
        <Text tone="secondary">
          {t('onboarding:invite.businessName', { name: professional.businessName })}
        </Text>
      ) : null}
      {professional.specialties.map((specialty) => (
        <Text key={specialty} tone="secondary">
          {t(`onboarding:specialties.${specialty}`)}
        </Text>
      ))}
    </Card>
  );
}

/**
 * Paso del cliente: el código de invitación. Se comprueba con `preview_invitation` (cuenta como intento: 10 por hora, compartidos con el canje) y se
 * enseña quién invita; el canje real ocurre al terminar el alta, junto con el rol.
 */
export function InviteCodeScreen() {
  const { t } = useTranslation(['onboarding']);
  const router = useRouter();
  const role = useOnboardingDraft((state) => state.role);
  const saveInvitation = useOnboardingDraft((state) => state.saveInvitation);
  const clearInvitation = useOnboardingDraft((state) => state.clearInvitation);
  const clearPendingLink = usePendingInvitation((state) => state.clear);
  const preview = usePreviewInvitation();
  const [found, setFound] = useState<Found | null>(() => {
    const { invitationCode, professional } = useOnboardingDraft.getState();
    return invitationCode !== null && professional !== null
      ? { code: invitationCode, professional }
      : null;
  });
  const { control, handleSubmit, reset } = useForm<InvitationCodeValues>({
    resolver: zodResolver(invitationCodeSchema),
    // El código de un enlace de invitación (T3.2) llega ya escrito; se comprueba como cualquier otro, al pulsar.
    defaultValues: { code: usePendingInvitation.getState().code ?? '' },
  });

  if (role !== 'client') {
    return <Redirect href="/role" />;
  }

  const submit = handleSubmit(async (values) => {
    // El teclado («Ir») puede repetir el envío mientras se comprueba el anterior: cada intento gasta uno de los 10 por hora.
    if (preview.pending) {
      return;
    }
    const code = normalizeInvitationCode(values.code);
    const result = await preview.run(code);
    if (result.ok) {
      // Ya se ha usado: si la persona elige «otro código», el campo no vuelve a salir con el del enlace.
      clearPendingLink();
      setFound({ code, professional: result.professional });
    }
  });

  if (found !== null) {
    return (
      <StepLayout
        title={t('onboarding:invite.confirmTitle')}
        description={t('onboarding:invite.confirmDescription')}
      >
        <ProfessionalCard professional={found.professional} />
        <Button
          label={t('onboarding:invite.confirm')}
          onPress={() => {
            saveInvitation(found.code, found.professional);
            router.push('/client-profile');
          }}
          fullWidth
        />
        <Button
          variant="secondary"
          label={t('onboarding:invite.another')}
          onPress={() => {
            clearInvitation();
            setFound(null);
            reset({ code: '' });
          }}
          fullWidth
        />
      </StepLayout>
    );
  }

  return (
    <StepLayout
      title={t('onboarding:invite.title')}
      description={t('onboarding:invite.description')}
    >
      <Box gap={4}>
        <FormField
          control={control}
          name="code"
          label={t('onboarding:fields.inviteCode')}
          helper={t('onboarding:fields.inviteCodeHint')}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={INVITATION_CODE_INPUT_MAX_LENGTH}
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
        <OnboardingFormError code={preview.error} />
        <Button
          label={t('onboarding:invite.submit')}
          onPress={() => void submit()}
          loading={preview.pending}
          fullWidth
        />
      </Box>
    </StepLayout>
  );
}
