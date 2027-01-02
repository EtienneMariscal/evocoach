import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, type ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { routeParam } from '@/core/utils/route-param';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { ReportPhotoButton } from '@/features/reports';
import { Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';

import type { ProgressPhoto } from '../domain/photo-gallery';
import { useClientPhotos } from '../hooks/use-client-photos';
import { usePhotoAccessUrl, useRefreshPhotoAccessUrl } from '../hooks/use-photo-access-url';
import { PhotoFrame } from './PhotoFrame';
import { usePhotoText } from './use-photo-text';

/**
 * La foto abierta. SOLO existe una vez que se sabe que la foto está en la lista (y por tanto se puede ver): montarla es lo que
 * pide el archivo a `photo-access` (`usePhotoAccessUrl`), es decir, un acceso registrado por cada apertura.
 */
function ClientPhotoViewer({ photo }: { photo: ProgressPhoto }) {
  const { t } = useTranslation(['photos']);
  const text = usePhotoText();
  const result = usePhotoAccessUrl(photo.id);
  const refresh = useRefreshPhotoAccessUrl(photo.id);
  return (
    <Card density="pro" testID="client-photo-viewer">
      <PhotoFrame
        photo={photo}
        result={result}
        onRefresh={refresh}
        fit="contain"
        canRetry
        testID="client-photo-viewer-image"
      />
      <Text>{t('photos:professional.viewer.pose', { pose: text.pose(photo.pose) })}</Text>
      <Text>{t('photos:professional.viewer.date', { date: formatLocalDay(photo.localDate) })}</Text>
    </Card>
  );
}

/**
 * Una foto de progreso de un cliente, a pantalla completa (T7.5, ADR 0062): la ÚNICA pantalla del profesional que enseña el archivo
 * de una foto. Sale de la lista del cliente (`useClientPhotos`): sin ella, la carga o el fallo; si ya no está (el cliente la borró
 * o retiró el permiso) lo dice y no pide nada. Es una pantalla propia, sin copia de la foto en disco (`cachePolicy="memory"`, URL de
 * 60 s que no se guarda ni se registra), y `PhotoFrame` impide capturarla (T9.12).
 */
export function ClientPhotoViewerScreen() {
  const { t } = useTranslation(['photos']);
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; photoId: string }>();
  const clientId = routeParam(params.id);
  const photoId = routeParam(params.photoId);
  const query = useClientPhotos(clientId);
  // Un aviso por racha: `useClientPhotos` repite la lectura sola cada pocos segundos.
  useRefreshErrorToast(query, { oncePerStreak: true });
  const photos = query.data;
  const photo = useMemo(
    () => photos?.find((candidate) => candidate.id === photoId),
    [photos, photoId],
  );

  let body: ReactNode;
  if (photos === undefined) {
    body = (
      <QueryStatus
        query={query}
        loadingMessage={t('photos:professional.loading')}
        retryLabel={t('photos:professional.retry')}
      />
    );
  } else if (photo === undefined) {
    body = (
      <Card density="pro" testID="client-photo-viewer-not-found">
        <Text accessibilityRole="alert">{t('photos:professional.viewer.notFound')}</Text>
        <Button
          variant="secondary"
          label={t('photos:professional.viewer.back')}
          onPress={() => {
            router.back();
          }}
        />
      </Card>
    );
  } else {
    body = (
      <>
        <ClientPhotoViewer photo={photo} />
        <ReportPhotoButton clientId={clientId} photoId={photo.id} />
      </>
    );
  }

  return (
    <>
      <StackHeader title={t('photos:professional.viewer.title')} />
      <Screen density="pro">{body}</Screen>
    </>
  );
}
