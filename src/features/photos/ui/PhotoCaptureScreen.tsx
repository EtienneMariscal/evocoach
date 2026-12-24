import { Image } from 'expo-image';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import { useTranslation } from '@/core/i18n';
import { usePreventScreenCapture } from '@/core/media/screen-capture';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { PhotoDetails } from '../domain/photo-form';
import { photoKilobytes, type PhotoSource, type PreparedPhoto } from '../domain/photo-rules';
import { usePhotoCapture, type CameraNotice } from '../hooks/use-photo-capture';
import { usePhotoUpload } from '../hooks/use-photo-upload';
import { PhotoSavedCard } from './PhotoSavedCard';
import { PhotoSaveSection } from './PhotoSaveSection';

const useStyles = createStyles((theme) => ({
  image: { width: '100%', borderRadius: theme.radius.md },
}));

/** La foto ya preparada, con lo que mide y pesa: lo que se va a usar es lo que se ve, sin metadatos. Tampoco se puede capturar (ADR 0087). */
function PhotoPreview({ photo }: { photo: PreparedPhoto }) {
  const { t } = useTranslation(['photos']);
  const styles = useStyles();
  usePreventScreenCapture(useIsFocused());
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
 * Hacer una foto de progreso o elegirla de la galería y guardarla en la cuenta (T7.1 y T7.2, ADR 0058 y 0059). El permiso de la
 * cámara se pide al pulsar «Hacer una foto» (la pantalla ya ha dicho para qué); la galería es el selector del sistema y no pide
 * ninguno. La foto sale reducida y sin metadatos (`photoCapture`), se enseña con su tamaño y, con el permiso de las fotos dado, se
 * guarda con su postura y su día (`PhotoSaveSection`) viendo el avance. Si falla, el aviso lleva «Reintentar» y la foto sigue aquí;
 * al guardarla, el fichero del móvil se borra. Salir de la pantalla cancela lo que se esté subiendo y borra la foto.
 */
export function PhotoCaptureScreen() {
  const { t } = useTranslation(['photos']);
  const router = useRouter();
  const { showError } = useToast();
  const { photo, cameraNotice, isPending, capture, discard, openSettings } = usePhotoCapture();
  const upload = usePhotoUpload();
  const uploading = upload.status === 'uploading';

  // El reintento de un aviso lee la foto de AHORA, no la de cuando falló (la pantalla pudo cambiarla); y con la pantalla ya cerrada
  // no hay foto que reintentar, así que el aviso de un fallo tardío sale sin «Reintentar».
  const current = useRef<PreparedPhoto | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    current.current = photo;
  }, [photo]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Al salir, el fichero de la foto se borra: un «Reintentar» tardío no debe intentar subirlo.
      current.current = null;
    };
  }, []);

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

  const save = async (details: PhotoDetails) => {
    const prepared = current.current;
    if (prepared === null) {
      return;
    }
    try {
      if (await upload.save(prepared, details)) {
        // Ya está en la cuenta: el fichero del móvil no hace falta.
        discard();
      }
    } catch (error) {
      showError(
        error,
        mounted.current
          ? {
              onRetry: () => {
                void save(details);
              },
            }
          : undefined,
      );
    }
  };

  const leave = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/client/progress');
    }
  };

  if (upload.status === 'saved') {
    return (
      <>
        <StackHeader title={t('photos:capture.title')} />
        <Screen>
          <PhotoSavedCard onAnother={upload.reset} onDone={leave} />
        </Screen>
      </>
    );
  }

  return (
    <>
      <StackHeader title={t('photos:capture.title')} />
      <Screen>
        <Text tone="secondary">{t('photos:capture.intro')}</Text>
        {photo === null ? null : <PhotoPreview photo={photo} />}
        {photo === null ? null : (
          <PhotoSaveSection onSave={save} percent={uploading ? upload.percent : null} />
        )}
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
            disabled={isPending || uploading}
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
          disabled={isPending || uploading}
          onPress={() => void take('library')}
          fullWidth
        />
        {photo === null ? null : (
          <Button
            testID="photo-discard"
            variant="ghost"
            label={t('photos:capture.discard')}
            disabled={isPending || uploading}
            onPress={discard}
            fullWidth
          />
        )}
      </Screen>
    </>
  );
}
