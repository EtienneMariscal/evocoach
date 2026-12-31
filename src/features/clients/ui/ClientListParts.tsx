import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { QueryStatus } from '@/features/feedback';
import { Input, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { ClientList } from '../hooks/use-client-list';

/** Lo que comparten la pantalla de clientes y el selector de «Asignar plantilla»: estilos, separador, buscador y estados vacíos. */
export const useClientListStyles = createStyles((theme) => ({
  list: { padding: theme.density.pro.margin },
  header: { gap: theme.density.pro.cardGap, paddingBottom: theme.density.pro.cardGap },
  separator: { height: theme.space[2] },
}));

export function ClientListSeparator() {
  const styles = useClientListStyles();
  return <View style={styles.separator} />;
}

/** El buscador y el recuento, para dentro de la cabecera de la lista (hijos sueltos, sin envoltorio propio). Entre los dos, los filtros si los hay. */
export function ClientSearchFields({ list, children }: { list: ClientList; children?: ReactNode }) {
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
      {children}
      {list.sorted === null ? null : (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('clients:count', { count: list.visible.length })}
        </Text>
      )}
    </>
  );
}

/** Lo que se ve en lugar de las filas: el fallo con «Reintentar», la carga, y «sin clientes» (`emptyText`) o «sin coincidencias». */
export function ClientListEmpty({
  list,
  emptyText,
  noMatchText,
}: {
  list: ClientList;
  emptyText: string;
  noMatchText?: string;
}) {
  const { t } = useTranslation(['clients']);
  if (list.sorted === null) {
    return (
      <QueryStatus
        query={list.clients}
        loadingMessage={t('clients:loading')}
        retryLabel={t('clients:retry')}
      />
    );
  }
  return (
    <Text tone="secondary">
      {list.sorted.length === 0 ? emptyText : (noMatchText ?? t('clients:noMatch'))}
    </Text>
  );
}
