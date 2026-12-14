import { useTranslation } from '@/core/i18n';
import { Box, Button, Card, Text } from '@/ui/primitives';

type Props = { onAnother: () => void; onDone: () => void };

/** La foto ya está en la cuenta: qué ha pasado y qué hacer ahora (otra foto, o volver). */
export function PhotoSavedCard({ onAnother, onDone }: Props) {
  const { t } = useTranslation(['photos']);
  return (
    <Card testID="photo-saved">
      <Box accessibilityLiveRegion="polite" gap={2}>
        <Text variant="heading" accessibilityRole="header">
          {t('photos:save.saved.title')}
        </Text>
        <Text>{t('photos:save.saved.body')}</Text>
      </Box>
      <Button
        testID="photo-another"
        variant="secondary"
        label={t('photos:save.saved.another')}
        onPress={onAnother}
        fullWidth
      />
      <Button testID="photo-done" label={t('photos:save.saved.done')} onPress={onDone} fullWidth />
    </Card>
  );
}
