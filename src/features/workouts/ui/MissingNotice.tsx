import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Text } from '@/ui/primitives';

/** Lo que se enseña cuando el día o el ejercicio que se abrió ya no está en la rutina: el aviso y la vuelta a «Hoy». */
export function MissingNotice({ message }: { message: string }) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  return (
    <Box gap={3}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite">
        {message}
      </Text>
      <Button
        variant="secondary"
        label={t('workouts:missing.back')}
        onPress={() => {
          router.dismissTo('/client');
        }}
      />
    </Box>
  );
}
