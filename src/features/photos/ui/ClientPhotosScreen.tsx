import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { routeParam } from '@/core/utils/route-param';
import { QueryStatus, useToast } from '@/features/feedback';
import { Card, ListItem, Screen, StackHeader, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import {
  PHOTO_LIST_LIMIT,
  countByPose,
  filterByPose,
  sortPhotos,
  type PoseFilter as PoseFilterValue,
  type ProgressPhoto,
} from '../domain/photo-gallery';
import { useClientPhotos } from '../hooks/use-client-photos';
import { PoseFilter } from './PoseFilter';
import { usePhotoText } from './use-photo-text';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.pro.margin },
  header: { gap: theme.density.pro.cardGap, paddingBottom: theme.density.pro.cardGap },
  status: { paddingVertical: theme.density.pro.cardGap },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

/**
 * Las fotos de progreso de un cliente, para su profesional (T7.5, ADR 0062): una LISTA de días y posturas, de la más reciente a la
 * más antigua y filtrable por postura, SIN imágenes. Las imágenes no se piden hasta abrir una foto (`ClientPhotoViewerScreen`):
 * cada archivo que el profesional ve es un acceso registrado a la vista del cliente (`photo-access`, ADR 0060), y una galería de
 * miniaturas dejaría una fila por cada una cada vez que se abre. La lista es de metadatos y la RLS solo los deja leer con vínculo
 * activo y el permiso de fotos vigente del cliente: sin permiso llega vacía, y se dice sin distinguirlo de «sin fotos». Sin lista
 * leída enseña la carga o el fallo con «Reintentar»; con la lista leída, una relectura que falla la deja y avisa.
 */
export function ClientPhotosScreen() {
  const { t } = useTranslation(['photos']);
  const router = useRouter();
  const styles = useStyles();
  const text = usePhotoText();
  const params = useLocalSearchParams<{ id: string }>();
  const clientId = routeParam(params.id);
  const query = useClientPhotos(clientId);
  const { showError } = useToast();
  const { refetch } = query;
  const [pose, setPose] = useState<PoseFilterValue>('all');

  // Un aviso por racha de fallos, no uno por cada relectura (`useClientPhotos` la repite sola cada pocos segundos).
  const refreshError = query.isError && query.data !== undefined ? query.error : null;
  const announced = useRef(false);
  useEffect(() => {
    if (refreshError === null) {
      announced.current = false;
    } else if (!announced.current) {
      announced.current = true;
      showError(refreshError, {
        onRetry: () => {
          // Lo ha pedido la persona: si vuelve a fallar, se le dice.
          announced.current = false;
          void refetch();
        },
      });
    }
  }, [refreshError, showError, refetch]);

  const all = useMemo(() => (query.data === undefined ? [] : sortPhotos(query.data)), [query.data]);
  const counts = useMemo(() => countByPose(all), [all]);
  const visible = useMemo(() => filterByPose(all, pose), [all, pose]);

  const header = (
    <View style={styles.header}>
      <Text tone="secondary" testID="client-photos-intro">
        {t('photos:professional.intro')}
      </Text>
      {all.length === 0 ? null : (
        <PoseFilter value={pose} counts={counts} total={all.length} onChange={setPose} />
      )}
      {all.length < PHOTO_LIST_LIMIT ? null : (
        <Text tone="secondary" testID="client-photos-limit">
          {t('photos:professional.limit', { count: PHOTO_LIST_LIMIT })}
        </Text>
      )}
    </View>
  );

  let empty: ReactNode;
  if (query.data === undefined) {
    empty = (
      <View style={styles.status}>
        <QueryStatus
          query={query}
          loadingMessage={t('photos:professional.loading')}
          retryLabel={t('photos:professional.retry')}
        />
      </View>
    );
  } else if (all.length === 0) {
    empty = (
      <Card density="pro" testID="client-photos-empty">
        <Text variant="heading">{t('photos:professional.empty.title')}</Text>
        <Text tone="secondary">{t('photos:professional.empty.description')}</Text>
      </Card>
    );
  } else {
    empty = (
      <Text tone="secondary" testID="client-photos-filter-empty">
        {t('photos:professional.filterEmpty')}
      </Text>
    );
  }

  return (
    <>
      <StackHeader title={t('photos:professional.title')} />
      <Screen scroll={false} padded={false} density="pro">
        <FlashList<ProgressPhoto>
          testID="client-photos-list"
          data={visible}
          keyExtractor={(photo) => photo.id}
          renderItem={({ item }) => (
            <ListItem
              testID={`client-photo-row-${item.id}`}
              title={formatLocalDay(item.localDate)}
              subtitle={text.pose(item.pose)}
              accessibilityLabel={text.describe(item)}
              accessibilityHint={t('photos:professional.row.hint')}
              onPress={() => {
                router.push({
                  pathname: '/professional/client/[id]/photos/[photoId]',
                  params: { id: clientId, photoId: item.id },
                });
              }}
            />
          )}
          ItemSeparatorComponent={Separator}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          contentContainerStyle={styles.list}
        />
      </Screen>
    </>
  );
}
