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
      <Text tone="secondary">{t('privacy:card.description')}</Text>
      <Button
        testID="privacy-open"
        variant="secondary"
        label={t('privacy:card.open')}
        onPress={() => {
          router.push(role === 'client' ? '/client/privacy' : '/professional/privacy');
        }}
      />
    </Card>
  );
}
