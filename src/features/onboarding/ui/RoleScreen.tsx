import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { useSignOut } from '@/features/auth';
import { Button, Card, Text } from '@/ui/primitives';

import type { Role } from '../domain/onboarding';
import { useOnboardingDraft } from '../hooks/onboarding-draft-store';
import { usePendingInvitation } from '../hooks/pending-invitation-store';
import { StepLayout } from './StepLayout';

/** Primer paso del alta: el rol. Se fija una sola vez, al terminar (lo dice la propia pantalla). */
export function RoleScreen() {
  const { t } = useTranslation(['onboarding']);
  const router = useRouter();
  const chooseRole = useOnboardingDraft((state) => state.chooseRole);
  const hasPendingInvitation = usePendingInvitation((state) => state.code !== null);
  const signOut = useSignOut();

  const choose = (role: Role) => {
    chooseRole(role);
    router.push(role === 'professional' ? '/professional-profile' : '/invite-code');
  };

  return (
    <StepLayout
      title={t('onboarding:role.title')}
      description={t('onboarding:role.description')}
      canGoBack={false}
    >
      {hasPendingInvitation ? (
        <Card>
          <Text accessibilityLiveRegion="polite">{t('onboarding:role.pendingInvitation')}</Text>
        </Card>
      ) : null}
      <Card
        accessibilityLabel={t('onboarding:role.professional.title')}
        accessibilityHint={t('onboarding:role.professional.description')}
        onPress={() => {
          choose('professional');
        }}
      >
        <Text variant="heading">{t('onboarding:role.professional.title')}</Text>
        <Text tone="secondary">{t('onboarding:role.professional.description')}</Text>
      </Card>
      <Card
        accessibilityLabel={t('onboarding:role.client.title')}
        accessibilityHint={t('onboarding:role.client.description')}
        onPress={() => {
          choose('client');
        }}
      >
        <Text variant="heading">{t('onboarding:role.client.title')}</Text>
        <Text tone="secondary">{t('onboarding:role.client.description')}</Text>
      </Card>
      <Button
        variant="ghost"
        label={t('onboarding:signOut')}
        onPress={() => void signOut.run()}
        loading={signOut.pending}
      />
    </StepLayout>
  );
}
