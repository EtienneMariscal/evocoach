import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button, Card, Text } from '@/ui/primitives';

/** La entrada del cliente a quién ha visto sus datos, en la pantalla de privacidad (T9.7). */
export function AccessLogCard() {
  const { t } = useTranslation(['access']);
  const router = useRouter();
  return (
    <Card testID="access-log-card">
      <Text variant="heading" accessibilityRole="header">
        {t('access:title')}
      </Text>
      <Text tone="secondary">{t('access:card.description')}</Text>
      <Button
        testID="access-log-open"
        variant="secondary"
        label={t('access:card.open')}
        onPress={() => {
          router.push('/client/access-log');
        }}
      />
    </Card>
  );
}
