import type { UseQueryResult } from '@tanstack/react-query';
import { ActivityIndicator } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { queryFailureCode } from '@/core/query';
import { Box, Button, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

type Props = {
  /** La consulta, que aún NO tiene datos (quien llama ya miró `data === undefined`). */
  query: UseQueryResult;
  /** «Cargando…» con el sujeto de la pantalla («Cargando el peso…»). */
  loadingMessage: string;
  /** El texto del botón de repetir la lectura. */
  retryLabel: string;
};

/**
 * Lo que se enseña de una consulta SIN datos: el fallo con el texto de su código y «Reintentar» (también «sin red», ADR 0023: la
 * consulta en pausa se reanuda sola al volver la conexión) o «cargando». Nunca un «no hay nada» antes de saber si lo hay.
 */
export function QueryStatus({ query, loadingMessage, retryLabel }: Props) {
  const { t } = useTranslation(['errors']);
  const theme = useTheme();
  const failure = queryFailureCode(query);
  if (failure !== null) {
    return (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${failure}`)}
        </Text>
        <Button
          variant="secondary"
          label={retryLabel}
          onPress={() => {
            void query.refetch();
          }}
        />
      </Box>
    );
  }
  return (
    <Box row align="center" gap={3}>
      <ActivityIndicator color={theme.color.brand.primary} />
      <Text tone="secondary" accessibilityLiveRegion="polite">
        {loadingMessage}
      </Text>
    </Box>
  );
}
