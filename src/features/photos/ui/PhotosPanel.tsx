import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { QueryStatus, useToast } from '@/features/feedback';
import { Button, Card, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import {
  PHOTO_LIST_LIMIT,
  countByPose,
  filterByPose,
  sortPhotos,
  type PoseFilter as PoseFilterValue,
  type ProgressPhoto,
} from '../domain/photo-gallery';
import { usePhotos } from '../hooks/use-photos';
import { PhotoThumb } from './PhotoThumb';
import { PoseFilter } from './PoseFilter';

const COLUMNS = 2;

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.client.margin },
  header: { gap: theme.density.client.cardGap, paddingBottom: theme.density.client.cardGap },
  status: { paddingVertical: theme.density.client.cardGap },
}));

/**
 * La sección «Fotos» de Progreso (T7.1, T7.4, ADR 0058 y 0061): el acceso a hacer o elegir una foto y la galería de las ya guardadas,
 * de la más reciente a la más antigua y filtrable por postura. Es una `FlashList` de dos columnas, así que «Progreso» no desplaza
 * por su cuenta (como sus otras secciones). Sin lista leída enseña la carga o el fallo con «Reintentar» (nunca «no tienes fotos»
 * antes de saberlo); con la lista ya leída, una relectura que falla deja la lista y avisa. Tocar una foto la abre.
 */
export function PhotosPanel() {
  const { t } = useTranslation(['photos']);
  const router = useRouter();
  const styles = useStyles();
  const query = usePhotos();
  const { showError } = useToast();
  const { refetch } = query;
  const [pose, setPose] = useState<PoseFilterValue>('all');

  const refreshError = query.isError && query.data !== undefined ? query.error : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, {
        onRetry: () => {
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
      <Button
        testID="photos-add"
        label={t('photos:panel.add')}
        accessibilityHint={t('photos:panel.addHint')}
        onPress={() => {
          router.push('/client/photos/new');
        }}
        fullWidth
      />
      {all.length === 0 ? null : (
        <PoseFilter value={pose} counts={counts} total={all.length} onChange={setPose} />
      )}
      {all.length < PHOTO_LIST_LIMIT ? null : (
        <Text tone="secondary" testID="photos-limit">
          {t('photos:gallery.limit', { count: PHOTO_LIST_LIMIT })}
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
          loadingMessage={t('photos:gallery.loading')}
          retryLabel={t('photos:gallery.retry')}
        />
      </View>
    );
  } else if (all.length === 0) {
    empty = (
      <Card testID="photos-empty">
        <Text variant="heading">{t('photos:gallery.empty.title')}</Text>
        <Text tone="secondary">{t('photos:gallery.empty.description')}</Text>
      </Card>
    );
  } else {
    empty = (
      <Text tone="secondary" testID="photos-filter-empty">
        {t('photos:gallery.filter.empty')}
      </Text>
    );
  }

  return (
    <FlashList<ProgressPhoto>
      testID="photos-panel"
      data={visible}
      numColumns={COLUMNS}
      keyExtractor={(photo) => photo.id}
      renderItem={({ item }) => (
        <PhotoThumb
          photo={item}
          onOpen={(photo) => {
            router.push({ pathname: '/client/photos/[id]', params: { id: photo.id } });
          }}
        />
      )}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      contentContainerStyle={styles.list}
    />
  );
}
