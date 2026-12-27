import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, type ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Box, Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';

import { comparisonCandidates, type ProgressPhoto } from '../domain/photo-gallery';
import { photoKilobytes } from '../domain/photo-rules';
import { useDeletePhotoFlow } from '../hooks/use-delete-photo';
import { usePhotos } from '../hooks/use-photos';
import { PhotoImage } from './PhotoImage';
import { usePhotoText } from './use-photo-text';

/** La foto abierta: entera, con su postura, su día y lo que pesa, y lo que se puede hacer con ella. */
function PhotoDetail({
  photo,
  others,
  deleting,
  onDelete,
}: {
  photo: ProgressPhoto;
  others: readonly ProgressPhoto[];
  deleting: boolean;
  onDelete: () => void;
}) {
  const { t } = useTranslation(['photos']);
  const router = useRouter();
  const text = usePhotoText();
  const canCompare = comparisonCandidates(photo, others).length > 0;
  return (
    <>
      <Card testID="photo-detail">
        <PhotoImage photo={photo} fit="contain" canRetry testID="photo-detail-image" />
        <Text>{t('photos:detail.pose', { pose: text.pose(photo.pose) })}</Text>
        <Text>{t('photos:detail.date', { date: formatLocalDay(photo.localDate) })}</Text>
        <Text tone="secondary">
          {t('photos:detail.size', {
            width: photo.width,
            height: photo.height,
            kb: photoKilobytes(photo.sizeBytes),
          })}
        </Text>
      </Card>
      <Box gap={3}>
        <Button
          testID="photo-compare"
          variant="secondary"
          label={t('photos:detail.compare')}
          accessibilityHint={t('photos:detail.compareHint')}
          disabled={!canCompare || deleting}
          onPress={() => {
            router.push({ pathname: '/client/photos/compare', params: { photoId: photo.id } });
          }}
          fullWidth
        />
        {canCompare ? null : (
          <Text tone="secondary" testID="photo-compare-none">
            {t('photos:detail.compareNone')}
          </Text>
        )}
        <Button
          testID="photo-delete"
          variant="danger"
          label={t('photos:detail.delete')}
          accessibilityHint={t('photos:detail.deleteHint')}
          loading={deleting}
          disabled={deleting}
          onPress={onDelete}
          fullWidth
        />
      </Box>
    </>
  );
}

/**
 * Una foto de progreso a pantalla completa (T7.4, ADR 0061): la foto entera, su postura, su día y su tamaño, con «Comparar con otra»
 * y «Borrar la foto» (con confirmación nativa: el archivo se va de la cuenta). La foto sale de la lista (`usePhotos`): sin ella
 * enseña la carga o el fallo con «Reintentar», y si ya no está (se borró en otro dispositivo) lo dice y vuelve a la galería. Mientras se borra,
 * la foto desaparece de la lista en cuanto el servidor confirma, así que esta pantalla sigue diciendo «Borrando…» hasta que vuelve
 * sola a la galería.
 */
export function PhotoDetailScreen() {
  const { t } = useTranslation(['photos']);
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const query = usePhotos();
  useRefreshErrorToast(query);
  const flow = useDeletePhotoFlow(() => {
    router.back();
  });
  const photos = query.data;
  const photo = useMemo(
    () => photos?.find((candidate) => candidate.id === params.id),
    [photos, params.id],
  );
  // El borrado es de esta pantalla (un `useMutation` por instancia): lo que se borra es siempre la foto que enseña.
  const deleting = flow.pendingPhotoId !== null;

  let body: ReactNode = null;
  if (photos === undefined) {
    body = (
      <QueryStatus
        query={query}
        loadingMessage={t('photos:gallery.loading')}
        retryLabel={t('photos:gallery.retry')}
      />
    );
  } else if (photo !== undefined) {
    body = (
      <PhotoDetail
        photo={photo}
        others={photos}
        deleting={deleting}
        onDelete={() => {
          flow.confirm(photo.id);
        }}
      />
    );
  } else if (!deleting) {
    // Ya no está y nadie la está borrando desde aquí: se borró en otro dispositivo.
    body = (
      <Card testID="photo-not-found">
        <Text accessibilityRole="alert">{t('photos:detail.notFound')}</Text>
        <Button
          variant="secondary"
          label={t('photos:detail.back')}
          onPress={() => {
            router.back();
          }}
        />
      </Card>
    );
  }

  return (
    <Screen density="client">
      <StackHeader title={t('photos:detail.title')} />
      {deleting ? (
        <Text tone="secondary" accessibilityLiveRegion="polite" testID="photo-deleting">
          {t('photos:detail.deleting')}
        </Text>
      ) : null}
      {body}
    </Screen>
  );
}
