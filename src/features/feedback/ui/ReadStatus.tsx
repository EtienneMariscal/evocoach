import { ActivityIndicator } from 'react-native';

import type { AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { Box, Button, Icon, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

export type ReadStatusTexts = {
  /** «Cargando…» con el sujeto de la pantalla («Cargando el peso…»). */
  loadingMessage: string;
  /** El texto del botón de repetir la lectura. */
  retryLabel: string;
  retryTestID?: string;
};

type Props = ReadStatusTexts & {
  /** El código del fallo, o `null` si aún se está leyendo. */
  failure: AppErrorCode | null;
  onRetry: () => void;
};

/**
 * Lo que se ve en el sitio de unos datos que aún no hay (ADR 0095): la ÚNICA forma de decir «cargando» y «no se ha podido leer» en la app.
 * Las pantallas con una sola consulta usan `QueryStatus`; esta es para las que juntan varias lecturas o leen de otro sitio.
 */
export function ReadStatus({ failure, onRetry, loadingMessage, retryLabel, retryTestID }: Props) {
  const { t } = useTranslation(['errors']);
  const theme = useTheme();
  if (failure !== null) {
    return (
      <Box gap={3}>
        <Box row gap={2}>
          <Icon name={failure === 'network' ? 'wifioff' : 'alert'} tone="danger" />
          <Box flex={1}>
            <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
              {t(`errors:${failure}`)}
            </Text>
          </Box>
        </Box>
        <Button
          testID={retryTestID}
          variant="secondary"
          icon="refresh"
          label={retryLabel}
          onPress={onRetry}
        />
      </Box>
    );
  }
  return (
    <Box row align="center" gap={3}>
      <ActivityIndicator color={theme.color.brand.primary} />
      <Box flex={1}>
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {loadingMessage}
        </Text>
      </Box>
    </Box>
  );
}
