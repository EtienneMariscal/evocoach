import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import type { Role } from '@/features/onboarding';
import { Button, Card, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

/** La entrada a la privacidad desde los ajustes de las dos zonas (T9.2). */
export function PrivacyCard({ density, role }: { density: Density; role: Role }) {
  const { t } = useTranslation(['privacy']);
  const router = useRouter();
  return (
    <Card density={density} testID="privacy-card">
      <Text variant="heading" accessibilityRole="header">
        {t('privacy:title')}
      </Text>
      <Text tone="secondary">
        {role === 'client'
          ? t('privacy:card.client.description')
          : t('privacy:card.professional.description')}
      </Text>
      <Button
        testID="privacy-open"
        variant="secondary"
        label={
          role === 'client' ? t('privacy:card.client.open') : t('privacy:card.professional.open')
        }
        onPress={() => {
          router.push(role === 'client' ? '/client/privacy' : '/professional/privacy');
        }}
      />
    </Card>
  );
}
