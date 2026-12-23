import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button, Card, Text } from '@/ui/primitives';

/** La entrada a los recordatorios desde los ajustes del cliente (T8.10). */
export function RemindersCard() {
  const { t } = useTranslation(['reminders']);
  const router = useRouter();
  return (
    <Card testID="reminders-card">
      <Text variant="heading" accessibilityRole="header">
        {t('reminders:title')}
      </Text>
      <Text tone="secondary">{t('reminders:card.description')}</Text>
      <Button
        testID="reminders-open"
        variant="secondary"
        label={t('reminders:card.open')}
        onPress={() => {
          router.push('/client/reminders');
        }}
      />
    </Card>
  );
}
