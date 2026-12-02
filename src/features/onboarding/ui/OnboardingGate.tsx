import { Redirect } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useSignOut } from '@/features/auth';
import { Box, Button, Screen, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { useOnboardingDraft } from '../hooks/onboarding-draft-store';
import { useOnboardingState } from '../hooks/use-onboarding-state';
import type { OnboardingErrorCode } from '../domain/onboarding-error';
import { OnboardingFormError } from './StepLayout';

/**
 *  - `flow`: guarda las pantallas del alta. Quien ya la completó no las ve; quien no tiene sesión va al acceso.
 *  - `app`: guarda el resto de la app. Quien aún no completó el alta va a ella.
 * Provisional: T2.8 pone la navegación por rol y sustituye la parte de `app`.
 */
export type OnboardingGateMode = 'flow' | 'app';

function Loading() {
  const { t } = useTranslation(['onboarding']);
  const theme = useTheme();

  return (
    <Screen scroll={false}>
      <Box flex={1} align="center" justify="center" gap={4}>
        <ActivityIndicator size="large" color={theme.color.brand.primary} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('onboarding:loading')}
        </Text>
      </Box>
    </Screen>
  );
}

/** Sin poder leer el perfil no se sabe a dónde mandar: se ofrece reintentar y, por si la cuenta es otra, cerrar la sesión. */
function LoadFailed({ code, onRetry }: { code: OnboardingErrorCode | null; onRetry: () => void }) {
  const { t } = useTranslation(['onboarding']);
  const signOut = useSignOut();

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        {t('onboarding:loadFailed.title')}
      </Text>
      <OnboardingFormError code={code} />
      <Button label={t('onboarding:loadFailed.retry')} onPress={onRetry} fullWidth />
      <Button
        variant="ghost"
        label={t('onboarding:signOut')}
        onPress={() => void signOut.run()}
        loading={signOut.pending}
      />
    </Screen>
  );
}

export function OnboardingGate({
  mode,
  children,
}: {
  mode: OnboardingGateMode;
  children: ReactNode;
}) {
  const { status, errorCode, retry } = useOnboardingState();
  const resetDraft = useOnboardingDraft((state) => state.reset);

  // El borrador no sobrevive a la sesión ni al alta: se vacía al cerrar sesión y cuando el alta ya está hecha.
  useEffect(() => {
    if (status === 'signed-out' || status === 'done') {
      resetDraft();
    }
  }, [status, resetDraft]);

  switch (status) {
    case 'signed-out':
      return <Redirect href="/login" />;
    case 'loading':
      return <Loading />;
    case 'error':
      return <LoadFailed code={errorCode} onRetry={retry} />;
    case 'needed':
      return mode === 'flow' ? <>{children}</> : <Redirect href="/role" />;
    case 'done':
      return mode === 'flow' ? <Redirect href="/" /> : <>{children}</>;
  }
}
