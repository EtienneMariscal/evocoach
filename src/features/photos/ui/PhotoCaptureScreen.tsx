import { Image } from 'expo-image';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { photoKilobytes, type PhotoSource, type PreparedPhoto } from '../domain/photo-rules';
import { usePhotoCapture, type CameraNotice } from '../hooks/use-photo-capture';

const useStyles = createStyles((theme) => ({
  image: { width: '100%', borderRadius: theme.radius.md },
}));

/** La foto ya preparada, con lo que mide y pesa: lo que se va a usar es lo que se ve, sin metadatos. */
function PhotoPreview({ photo }: { photo: PreparedPhoto }) {
  const { t } = useTranslation(['photos']);
  const styles = useStyles();
  return (
    <Card testID="photo-preview">
      <Text variant="heading">{t('photos:capture.ready')}</Text>
      <Image
        source={{ uri: photo.uri }}
        // Sin caché de imágenes: la foto de salud solo existe en su fichero, que se borra al descartarla.
        cachePolicy="none"
        contentFit="contain"
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('photos:capture.previewLabel')}
        style={[styles.image, { aspectRatio: photo.width / photo.height }]}
      />
      <Text tone="secondary" testID="photo-summary">
        {t('photos:capture.summary', {
          width: photo.width,
          height: photo.height,
          kb: photoKilobytes(photo.bytes),
        })}
      </Text>
    </Card>
  );
}

/** Por qué no hay cámara y qué hacer: volver a intentarlo, la galería o (bloqueada) los ajustes del móvil. */
function CameraNoticeCard({
  notice,
  onOpenSettings,
}: {
  notice: CameraNotice;
  onOpenSettings: () => void;
}) {
  const { t } = useTranslation(['photos']);
  return (
    <Card testID="photo-camera-notice">
      <Box accessibilityLiveRegion="polite">
        <Text>
          {notice === 'blocked'
            ? t('photos:capture.notice.blocked')
            : t('photos:capture.notice.denied')}
        </Text>
      </Box>
      {notice === 'blocked' ? (
        <Button
          testID="photo-open-settings"
          variant="secondary"
          label={t('photos:capture.openSettings')}
          accessibilityHint={t('photos:capture.openSettingsHint')}
          onPress={onOpenSettings}
        />
      ) : null}
    </Card>
  );
}

/**
 * Hacer una foto de progreso o elegirla de la galería (T7.1, ADR 0058). El permiso de la cámara se pide al pulsar «Hacer una foto»
 * (la pantalla ya ha dicho para qué); la galería es el selector del sistema y no pide ninguno. La foto sale reducida y sin
 * metadatos (`photoCapture`) y se enseña con su tamaño. Aún no se guarda en la cuenta (T7.2): al salir se borra el fichero.
 */
export function PhotoCaptureScreen() {
  const { t } = useTranslation(['photos']);
  const { showError } = useToast();
  const { photo, cameraNotice, isPending, capture, discard, openSettings } = usePhotoCapture();

  const take = async (source: PhotoSource) => {
    try {
      await capture(source);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void take(source);
        },
      });
    }
  };

  return (
    <>
      <StackHeader title={t('photos:capture.title')} />
      <Screen>
        <Text tone="secondary">{t('photos:capture.intro')}</Text>
        {photo === null ? null : <PhotoPreview photo={photo} />}
        {cameraNotice === null ? null : (
          <CameraNoticeCard
            notice={cameraNotice}
            onOpenSettings={() => {
              void openSettings();
            }}
          />
        )}
        {isPending ? (
          <Box accessibilityLiveRegion="polite" testID="photo-preparing">
            <Text tone="secondary">{t('photos:capture.preparing')}</Text>
          </Box>
        ) : null}
        <Box gap={2}>
          <Button
            testID="photo-camera"
            label={t('photos:capture.camera')}
            disabled={isPending}
            onPress={() => void take('camera')}
            fullWidth
          />
          <Text tone="secondary">{t('photos:capture.cameraReason')}</Text>
        </Box>
        <Button
          testID="photo-library"
          variant="secondary"
          label={t('photos:capture.library')}
          accessibilityHint={t('photos:capture.libraryHint')}
          disabled={isPending}
          onPress={() => void take('library')}
          fullWidth
        />
        {photo === null ? null : (
          <Button
            testID="photo-discard"
            variant="ghost"
            label={t('photos:capture.discard')}
            disabled={isPending}
            onPress={discard}
            fullWidth
          />
        )}
      </Screen>
    </>
  );
}
