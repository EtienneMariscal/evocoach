import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Button } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { PoseFilter as PoseFilterValue } from '../domain/photo-gallery';
import { PHOTO_POSES, type PhotoPose } from '../domain/photo-rules';
import { usePhotoText } from './use-photo-text';

const useStyles = createStyles((theme) => ({
  // Con la fuente grande los cuatro botones no caben en una fila: pasan a la siguiente en vez de salirse de la pantalla.
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
}));

const OPTIONS: readonly PoseFilterValue[] = ['all', ...PHOTO_POSES];

/**
 * El filtro de la galería por postura: un botón por opción, con cuántas fotos hay. El de la opción actual va relleno y además dice
 * «seleccionado» (el estado no va solo por color).
 */
export function PoseFilter({
  value,
  counts,
  total,
  onChange,
}: {
  value: PoseFilterValue;
  counts: Record<PhotoPose, number>;
  total: number;
  onChange: (value: PoseFilterValue) => void;
}) {
  const { t } = useTranslation(['photos']);
  const styles = useStyles();
  const text = usePhotoText();
  return (
    <View
      style={styles.row}
      testID="photo-filter"
      accessibilityLabel={t('photos:gallery.filter.label')}
    >
      {OPTIONS.map((option) => {
        const selected = option === value;
        const name = option === 'all' ? t('photos:gallery.filter.all') : text.pose(option);
        const label = t('photos:gallery.filter.option', {
          name,
          count: option === 'all' ? total : counts[option],
        });
        return (
          <Button
            key={option}
            testID={`photo-filter-${option}`}
            variant={selected ? 'primary' : 'secondary'}
            label={label}
            accessibilityLabel={
              selected ? t('photos:gallery.filter.selected', { name: label }) : label
            }
            onPress={() => {
              onChange(option);
            }}
          />
        );
      })}
    </View>
  );
}
