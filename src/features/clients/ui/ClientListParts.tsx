import { ActivityIndicator, View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Input, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

import type { ClientList } from '../hooks/use-client-list';

/** Lo que comparten la pantalla de clientes y el selector de «Asignar plantilla»: estilos, separador, buscador y estados vacíos. */
export const useClientListStyles = createStyles((theme) => ({
  list: { padding: theme.density.pro.margin },
  header: { gap: theme.density.pro.cardGap, paddingBottom: theme.density.pro.cardGap },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

export function ClientListSeparator() {
  const styles = useClientListStyles();
  return <View style={styles.separator} />;
}

/** El buscador y el recuento, para dentro de la cabecera de la lista (dos hijos sueltos, sin envoltorio propio). */
export function ClientSearchFields({ list }: { list: ClientList }) {
  const { t } = useTranslation(['clients']);
  return (
    <>
      <Input
        label={t('clients:search.label')}
        helper={t('clients:search.hint')}
        value={list.query}
        onChangeText={list.setQuery}
        inputMode="search"
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {list.sorted === null ? null : (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('clients:count', { count: list.visible.length })}
        </Text>
      )}
    </>
  );
}

/** Lo que se ve en lugar de las filas: el fallo con «Reintentar», la carga, y «sin clientes» (`emptyText`) o «sin coincidencias». */
export function ClientListEmpty({ list, emptyText }: { list: ClientList; emptyText: string }) {
  const { t } = useTranslation(['clients', 'errors']);
  const theme = useTheme();
  if (list.failure !== null) {
    return (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${list.failure}`)}
        </Text>
        <Button
          variant="secondary"
          label={t('clients:retry')}
          onPress={() => {
            void list.clients.refetch();
          }}
        />
      </Box>
    );
  }
  if (list.sorted === null) {
    return (
      <Box row align="center" gap={3}>
        <ActivityIndicator color={theme.color.brand.primary} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('clients:loading')}
        </Text>
      </Box>
    );
  }
  return (
    <Text tone="secondary">{list.sorted.length === 0 ? emptyText : t('clients:noMatch')}</Text>
  );
}
