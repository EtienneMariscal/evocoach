import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { usePreventScreenCapture } from '@/core/media/screen-capture';
import { Button, Text } from '@/ui/primitives';
import { createStyles, useFontScale, useTheme } from '@/ui/theme';

import type { ProgressPhoto } from '../domain/photo-gallery';
import type { PhotoUrl } from '../hooks/use-photo-url';
import { usePhotoText } from './use-photo-text';

const useStyles = createStyles((theme) => ({
  frame: { width: '100%', borderRadius: theme.radius.md, overflow: 'hidden' },
  placeholder: {
    backgroundColor: theme.color.bg.subtle,
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.space[2],
    gap: theme.space[2],
  },
}));

/** Desde este tamaño de letra, el aviso de un fallo no cabe en el hueco de la foto (menos aún en media pantalla) y es el hueco el que crece. */
const NOTICE_OUTGROWS_FRAME_FROM = 1.5;

export type PhotoFrameProps = {
  readonly photo: ProgressPhoto;
  /** En qué punto está la URL de la foto: quien la pide (el cliente a Storage, el profesional a `photo-access`) la decide. */
  readonly result: PhotoUrl;
  /** Pide otra URL: lo que hace «Reintentar» cuando la URL llegó pero la imagen no se descargó. */
  readonly onRefresh: () => void;
  /** `cover` recorta (miniaturas), `contain` enseña la foto entera. */
  readonly fit: 'cover' | 'contain';
  /** Ancho entre alto del hueco; por defecto el de la propia foto. */
  readonly aspectRatio?: number;
  /** Con fallo, si se ofrece «Reintentar» aquí. No dentro de una tarjeta pulsable: un botón no va dentro de otro botón. */
  readonly canRetry?: boolean;
  /** La imagen de esa URL no se ha podido descargar. */
  readonly onImageError?: (url: string) => void;
  readonly testID?: string;
};

/**
 * El hueco con una foto de progreso (T7.4 y T7.5, ADR 0061 y 0062): pinta la foto SIN caché de disco (`cachePolicy="memory"`: la URL
 * es una credencial y la foto, un dato de salud que no debe quedarse en el móvil fuera de la app). Mientras llega la URL enseña un hueco
 * con «cargando»; si falla, el texto de su código y, si `canRetry`, «Reintentar». Si la URL llega pero la imagen no se descarga (la red
 * se cae a medias, o la URL caduca con la pantalla abierta), lo dice y «Reintentar» pide otra URL (`onRefresh`).
 *
 * Mientras su pantalla está delante no se puede capturar ni grabar (T9.12, ADR 0087). Va aquí y no en cada pantalla para que una nueva que
 * enseñe fotos no tenga que acordarse.
 */
export function PhotoFrame({
  photo,
  result,
  onRefresh,
  fit,
  aspectRatio,
  canRetry = false,
  onImageError,
  testID,
}: PhotoFrameProps) {
  const { t } = useTranslation(['photos', 'errors']);
  const theme = useTheme();
  const styles = useStyles();
  const fontScale = useFontScale();
  const text = usePhotoText();
  usePreventScreenCapture(useIsFocused());
  // La URL cuya descarga falló: con otra distinta (la que se pide al reintentar) se vuelve a intentar.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const frame = { aspectRatio: aspectRatio ?? photo.width / photo.height };

  if (result.status === 'ready' && result.url !== failedUrl) {
    return (
      <Image
        testID={testID}
        source={{ uri: result.url }}
        cachePolicy="memory"
        contentFit={fit}
        accessible
        accessibilityRole="image"
        accessibilityLabel={text.describe(photo)}
        onError={() => {
          setFailedUrl(result.url);
          onImageError?.(result.url);
        }}
        style={[styles.frame, frame]}
      />
    );
  }
  if (result.status !== 'loading') {
    // `ready` a estas alturas es una URL cuya imagen no se pudo descargar.
    const message =
      result.status === 'failed' ? t(`errors:${result.code}`) : t('photos:image.failed');
    const retry = result.status === 'failed' ? result.retry : onRefresh;
    return (
      <View
        testID={testID}
        style={[
          styles.frame,
          styles.placeholder,
          fontScale >= NOTICE_OUTGROWS_FRAME_FROM ? undefined : frame,
        ]}
      >
        <Text variant="caption" tone="danger" accessibilityRole="alert">
          {message}
        </Text>
        {canRetry ? (
          <Button
            testID="photo-image-retry"
            variant="secondary"
            // En el comparador, cada foto tiene media pantalla.
            oneLine
            label={t('photos:image.retry')}
            accessibilityLabel={t('photos:image.retryFor', { photo: text.describe(photo) })}
            onPress={retry}
          />
        ) : null}
      </View>
    );
  }
  return (
    <View
      testID={testID}
      style={[styles.frame, styles.placeholder, frame]}
      accessible
      accessibilityLabel={t('photos:image.loading')}
    >
      <ActivityIndicator color={theme.color.brand.primary} />
    </View>
  );
}
