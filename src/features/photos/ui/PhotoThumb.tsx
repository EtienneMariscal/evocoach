import { useState } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { Card, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { ProgressPhoto } from '../domain/photo-gallery';
import { usePhotoUrl } from '../hooks/use-photo-url';
import { PhotoImage } from './PhotoImage';
import { usePhotoText } from './use-photo-text';

/** Las miniaturas son todas iguales (3:4, la proporción de una foto de pie): lo que no encaja se recorta. */
const THUMB_ASPECT_RATIO = 3 / 4;

const useStyles = createStyles((theme) => ({
  // Dos columnas en una `FlashList`: no admite `gap`, así que cada celda lleva su mitad del hueco.
  cell: { flex: 1, padding: theme.space[1] },
}));

/** Una foto de la galería: su miniatura, el día y la postura. Toda la tarjeta es un botón que abre la foto. */
export function PhotoThumb({
  photo,
  onOpen,
}: {
  photo: ProgressPhoto;
  onOpen: (photo: ProgressPhoto) => void;
}) {
  const { t } = useTranslation(['photos', 'errors']);
  const styles = useStyles();
  const text = usePhotoText();
  const url = usePhotoUrl(photo);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const name = text.describe(photo);
  // La tarjeta se lee entera como un botón: sin esto, el fallo que se ve en el hueco de la foto no se oiría.
  const reason =
    url.status === 'failed'
      ? t(`errors:${url.code}`)
      : url.status === 'ready' && url.url === failedUrl
        ? t('photos:image.failed')
        : null;
  return (
    <View style={styles.cell}>
      <Card
        testID={`photo-thumb-${photo.id}`}
        accessibilityLabel={
          reason === null ? name : t('photos:image.failedLabel', { photo: name, reason })
        }
        accessibilityHint={t('photos:gallery.item.hint')}
        onPress={() => {
          onOpen(photo);
        }}
      >
        <PhotoImage
          testID={`photo-image-${photo.id}`}
          photo={photo}
          fit="cover"
          aspectRatio={THUMB_ASPECT_RATIO}
          onImageError={setFailedUrl}
        />
        <Text variant="label">{formatLocalDay(photo.localDate)}</Text>
        <Text variant="caption" tone="secondary">
          {text.pose(photo.pose)}
        </Text>
      </Card>
    </View>
  );
}
