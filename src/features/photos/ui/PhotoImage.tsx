import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Button, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

import type { ProgressPhoto } from '../domain/photo-gallery';
import { usePhotoUrl, useRefreshPhotoUrl } from '../hooks/use-photo-url';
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

type Props = {
  readonly photo: ProgressPhoto;
  /** `cover` recorta (miniaturas), `contain` enseña la foto entera. */
  readonly fit: 'cover' | 'contain';
  /** Ancho entre alto del hueco; por defecto el de la propia foto. */
  readonly aspectRatio?: number;
  /** Con fallo, si se ofrece «Reintentar» aquí. No dentro de una tarjeta pulsable: un botón no va dentro de otro botón. */
  readonly canRetry?: boolean;
  readonly testID?: string;
};

/**
 * Una foto de progreso propia (T7.4, ADR 0061): pide su URL firmada cuando aparece (`usePhotoUrl`) y la pinta SIN caché de disco
 * (`cachePolicy="memory"`: la URL es una credencial y la foto, un dato de salud que no debe quedarse en el móvil fuera de la app).
 * Mientras llega la URL enseña un hueco con «cargando»; si falla, el texto de su código y, si `canRetry`, «Reintentar». Si la URL llega
 * pero la imagen no se descarga (la red se cae a medias, o la URL caduca con la pantalla abierta), lo dice y «Reintentar» pide otra URL.
 */
export function PhotoImage({ photo, fit, aspectRatio, canRetry = false, testID }: Props) {
  const { t } = useTranslation(['photos', 'errors']);
  const theme = useTheme();
  const styles = useStyles();
  const text = usePhotoText();
  const result = usePhotoUrl(photo);
  const refreshUrl = useRefreshPhotoUrl(photo);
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
        }}
        style={[styles.frame, frame]}
      />
    );
  }
  if (result.status !== 'loading') {
    // `ready` a estas alturas es una URL cuya imagen no se pudo descargar.
    const message =
      result.status === 'failed' ? t(`errors:${result.code}`) : t('photos:image.failed');
    const retry = result.status === 'failed' ? result.retry : refreshUrl;
    return (
      <View testID={testID} style={[styles.frame, styles.placeholder, frame]}>
        <Text variant="caption" tone="danger" accessibilityRole="alert">
          {message}
        </Text>
        {canRetry ? (
          <Button
            testID="photo-image-retry"
            variant="secondary"
            label={t('photos:image.retry')}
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
