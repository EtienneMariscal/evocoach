import { useState } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { PhotosPanel } from '@/features/photos';
import { WorkoutHistoryPanel } from '@/features/workouts';
import { Button, Screen } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { MeasurementsPanel } from './MeasurementsPanel';
import { WeightPanel } from './WeightPanel';

type ProgressSection = 'weight' | 'measurements' | 'workouts' | 'photos';

const SECTIONS: readonly ProgressSection[] = ['weight', 'measurements', 'workouts', 'photos'];

const useStyles = createStyles((theme) => ({
  switcher: {
    flexDirection: 'row',
    // Con la fuente grande los cuatro botones no caben en una fila: pasan a la siguiente en vez de salirse de la pantalla.
    flexWrap: 'wrap',
    gap: theme.space[2],
    paddingHorizontal: theme.density.client.margin,
    paddingVertical: theme.space[3],
  },
}));

/** Un botón por sección: el de la sección actual va relleno y además dice «seleccionado» (el estado no va solo por color). */
function ProgressSwitcher({
  section,
  onChange,
}: {
  section: ProgressSection;
  onChange: (section: ProgressSection) => void;
}) {
  const { t } = useTranslation(['tracking']);
  const styles = useStyles();
  const labels: Record<ProgressSection, string> = {
    weight: t('tracking:progress.sections.weight'),
    measurements: t('tracking:progress.sections.measurements'),
    workouts: t('tracking:progress.sections.workouts'),
    photos: t('tracking:progress.sections.photos'),
  };
  return (
    <View style={styles.switcher} testID="progress-switcher">
      {SECTIONS.map((item) => {
        const selected = item === section;
        const label = labels[item];
        return (
          <Button
            key={item}
            testID={`progress-section-${item}`}
            // El selector no se desplaza: con la letra grande se comería media pantalla.
            oneLine
            variant={selected ? 'primary' : 'secondary'}
            label={label}
            accessibilityLabel={
              selected ? t('tracking:progress.sections.selected', { name: label }) : label
            }
            onPress={() => {
              onChange(item);
            }}
          />
        );
      })}
    </View>
  );
}

function SectionPanel({ section }: { section: ProgressSection }) {
  if (section === 'weight') {
    return <WeightPanel />;
  }
  if (section === 'measurements') {
    return <MeasurementsPanel />;
  }
  return section === 'workouts' ? <WorkoutHistoryPanel /> : <PhotosPanel />;
}

/**
 * La pestaña «Progreso» del cliente (T5.6, T5.7, T5.8): el peso, las medidas, los entrenos terminados y las fotos, con un selector arriba que
 * se queda fijo. Las fotos (T7.1) son otra sección, que de momento no es una lista. Las tres primeras son una `FlashList` y por eso la pantalla no
 * desplaza por su cuenta: un `ScrollView` alrededor las desvirtualizaría. Solo está montada la sección que se ve, y la elegida
 * se conserva al abrir un entreno y volver (la pestaña sigue montada bajo la pila).
 */
export function ProgressScreen() {
  const [section, setSection] = useState<ProgressSection>('weight');
  return (
    <Screen scroll={false} padded={false}>
      <ProgressSwitcher section={section} onChange={setSection} />
      <SectionPanel section={section} />
    </Screen>
  );
}
