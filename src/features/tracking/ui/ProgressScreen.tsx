import { useState } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { WorkoutHistoryPanel } from '@/features/workouts';
import { Button, Screen } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { MeasurementsPanel } from './MeasurementsPanel';
import { WeightPanel } from './WeightPanel';

type ProgressSection = 'weight' | 'measurements' | 'workouts';

const SECTIONS: readonly ProgressSection[] = ['weight', 'measurements', 'workouts'];

const useStyles = createStyles((theme) => ({
  switcher: {
    flexDirection: 'row',
    // Con la fuente grande los tres botones no caben en una fila: pasan a la siguiente en vez de salirse de la pantalla.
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
  return section === 'measurements' ? <MeasurementsPanel /> : <WorkoutHistoryPanel />;
}

/**
 * La pestaña «Progreso» del cliente (T5.6, T5.7, T5.8): el peso, las medidas y los entrenos terminados, con un selector arriba que
 * se queda fijo. Las fotos (T7.x) se sumarán como otra sección. Las tres secciones son una `FlashList` y por eso la pantalla no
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
