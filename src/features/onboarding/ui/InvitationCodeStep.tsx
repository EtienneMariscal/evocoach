import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import type { AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { Box, Button, Card, Text } from '@/ui/primitives';

import {
  INVITATION_CODE_INPUT_MAX_LENGTH,
  invitationCodeSchema,
  normalizeInvitationCode,
  type InvitationCodeValues,
  type ProfessionalPreview,
} from '../domain/onboarding';
import { usePendingInvitation } from '../hooks/pending-invitation-store';
import { usePreviewInvitation } from '../hooks/use-preview-invitation';
import { FormField } from './FormField';
import { OnboardingFormError, StepLayout } from './StepLayout';

/** Un código comprobado y el profesional que lo emitió, a la espera de que la persona confirme que es quien esperaba. */
export type FoundProfessional = {
  readonly code: string;
  readonly professional: ProfessionalPreview;
};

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

type InvitationCodeStepProps = {
  /** Lo que se explica al pedir el código: el alta y el canje posterior no lo dicen igual. */
  description: string;
  /** El profesional ya confirmado antes (al volver atrás en el alta): se enseña directamente. */
  initialFound?: FoundProfessional | null;
  /** El botón que confirma al profesional: su texto, si está en curso y el fallo de la última vez. */
  confirmLabel: string;
  confirming?: boolean;
  confirmError?: AppErrorCode | null;
  onConfirm: (found: FoundProfessional) => void;
  /** La persona pulsó «Es otro código»: lo confirmado antes ya no vale. */
  onAnother?: () => void;
};

/**
 * El paso del código de invitación de un cliente (compartido por el alta, ADR 0016, y por el canje posterior de quien ya
 * tiene cuenta, T3.3 / ADR 0027): pide el código, lo comprueba con `preview_invitation` (cuenta como intento: 10 por hora,
 * compartidos con el canje) y enseña quién invita. Qué se hace al confirmar lo decide quien lo usa: el alta lo guarda en su
 * borrador y el canje posterior llama a `redeem_invitation`. El código de un enlace (T3.2) llega ya escrito.
 */
export function InvitationCodeStep({
  description,
  initialFound = null,
  confirmLabel,
  confirming = false,
  confirmError = null,
  onConfirm,
  onAnother,
}: InvitationCodeStepProps) {
  const { t } = useTranslation(['onboarding']);
  const clearPendingLink = usePendingInvitation((state) => state.clear);
  const preview = usePreviewInvitation();
  const [found, setFound] = useState<FoundProfessional | null>(initialFound);
  const { control, handleSubmit, reset } = useForm<InvitationCodeValues>({
    resolver: zodResolver(invitationCodeSchema),
    // El código de un enlace de invitación (T3.2) llega ya escrito; se comprueba como cualquier otro, al pulsar.
    defaultValues: { code: usePendingInvitation.getState().code ?? '' },
  });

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
        <OnboardingFormError code={confirmError} />
        <Button
          label={confirmLabel}
          onPress={() => {
            onConfirm(found);
          }}
          loading={confirming}
          fullWidth
        />
        <Button
          variant="secondary"
          label={t('onboarding:invite.another')}
          disabled={confirming}
          onPress={() => {
            onAnother?.();
            setFound(null);
            reset({ code: '' });
          }}
          fullWidth
        />
      </StepLayout>
    );
  }

  return (
    <StepLayout title={t('onboarding:invite.title')} description={description}>
      <Box gap={4}>
        <FormField
          control={control}
          name="code"
          testID="onboarding-invite-code"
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
