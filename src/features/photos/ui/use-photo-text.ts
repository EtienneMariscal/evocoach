import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';

import type { ProgressPhoto } from '../domain/photo-gallery';
import type { PhotoPose } from '../domain/photo-rules';

/**
 * Cómo se nombra una foto en voz alta y en pantalla (T7.4): la postura con su texto y la descripción completa «Foto de frente del
 * 9 de diciembre de 2026», que es el nombre de la imagen y de la tarjeta para el lector de pantalla.
 */
export function usePhotoText() {
  const { t } = useTranslation(['photos']);
  const pose = (value: PhotoPose): string => t(`photos:save.pose.${value}`);
  return {
    pose,
    describe: (photo: ProgressPhoto): string =>
      t('photos:image.label', {
        pose: pose(photo.pose).toLocaleLowerCase('es-ES'),
        date: formatLocalDay(photo.localDate),
      }),
  };
}
