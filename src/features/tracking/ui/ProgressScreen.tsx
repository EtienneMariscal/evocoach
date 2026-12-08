import { useState } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Button, Screen } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { MeasurementsPanel } from './MeasurementsPanel';
import { WeightPanel } from './WeightPanel';

type ProgressSection = 'weight' | 'measurements';

const SECTIONS: readonly ProgressSection[] = ['weight', 'measurements'];

const useStyles = createStyles((theme) => ({
  switcher: {
    flexDirection: 'row',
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
  };
  return (
    <View style={styles.switcher}>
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

/**
 * La pestaña «Progreso» del cliente (T5.6, T5.7): el peso y las medidas, con un selector arriba que se queda fijo. Las fotos
 * (T7.x) se sumarán como otra sección. Las dos listas son una `FlashList` y por eso la pantalla no desplaza por su cuenta: un
 * `ScrollView` alrededor las desvirtualizaría. Solo está montada la sección que se ve.
 */
export function ProgressScreen() {
  const [section, setSection] = useState<ProgressSection>('weight');
  return (
    <Screen scroll={false} padded={false}>
      <ProgressSwitcher section={section} onChange={setSection} />
      {section === 'weight' ? <WeightPanel /> : <MeasurementsPanel />}
    </Screen>
  );
}
