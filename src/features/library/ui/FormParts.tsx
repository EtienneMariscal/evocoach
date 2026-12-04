import { ActivityIndicator } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Screen, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

/** Un mensaje de estado de una pantalla de edición, con «Reintentar» si hay algo que repetir. */
export function EditStatus({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation(['library']);
  return (
    <Screen density="pro">
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {message}
        </Text>
        {onRetry === undefined ? null : (
          <Button variant="secondary" label={t('library:form.retry')} onPress={onRetry} />
        )}
      </Box>
    </Screen>
  );
}

/** «Cargando…» de una pantalla de edición. */
export function EditLoading({ message }: { message: string }) {
  const theme = useTheme();
  return (
    <Screen density="pro">
      <Box row align="center" gap={3}>
        <ActivityIndicator color={theme.color.brand.primary} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {message}
        </Text>
      </Box>
    </Screen>
  );
}
