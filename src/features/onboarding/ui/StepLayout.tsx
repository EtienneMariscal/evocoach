import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Screen, Text } from '@/ui/primitives';

import type { OnboardingErrorCode } from '../domain/onboarding-error';

type StepLayoutProps = {
  title: string;
  description?: string;
  /** Ofrece volver al paso anterior (todos menos el primero). */
  canGoBack?: boolean;
  children: ReactNode;
};

/** Marco común de las pantallas del alta: título, explicación y el contenido debajo. */
export function StepLayout({ title, description, canGoBack = true, children }: StepLayoutProps) {
  const { t } = useTranslation(['onboarding']);
  const router = useRouter();

  return (
    <Screen>
      {canGoBack ? (
        <Box align="flex-start">
          <Button
            variant="ghost"
            label={t('onboarding:back')}
            onPress={() => {
              router.back();
            }}
          />
        </Box>
      ) : null}
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {description !== undefined ? <Text tone="secondary">{description}</Text> : null}
      <Box gap={4}>{children}</Box>
    </Screen>
  );
}

/**
 * El fallo de la última acción. Siempre sale el texto del código de error de la app (`errors:<código>`), nunca el mensaje del
 * servidor. Se anuncia al aparecer y no depende solo del color: es un texto.
 */
export function OnboardingFormError({ code }: { code: OnboardingErrorCode | null }) {
  const { t } = useTranslation(['errors']);
  if (code === null) {
    return null;
  }
  return (
    <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {t(`errors:${code}`)}
    </Text>
  );
}
