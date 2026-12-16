import { useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { CheckinTemplatesScreen } from '@/features/checkins';
import { TemplatesScreen } from '@/features/plans';
import { Box, Button } from '@/ui/primitives';

import { ExercisesScreen } from './ExercisesScreen';
import { FoodsScreen } from './FoodsScreen';

export type LibrarySection = 'foods' | 'exercises' | 'templates' | 'checkins';

type SwitcherProps = {
  section: LibrarySection;
  onChange: (section: LibrarySection) => void;
};

/** Un botón por sección: el de la sección actual va relleno y además dice «seleccionado» (el estado no va solo por color). */
function LibrarySwitcher({ section, onChange }: SwitcherProps) {
  const { t } = useTranslation(['library']);
  const sections: readonly LibrarySection[] = ['foods', 'exercises', 'templates', 'checkins'];
  const labels: Record<LibrarySection, string> = {
    foods: t('library:sections.foods'),
    exercises: t('library:sections.exercises'),
    templates: t('library:sections.templates'),
    checkins: t('library:sections.checkins'),
  };
  return (
    <Box row wrap gap={2}>
      {sections.map((item) => {
        const selected = item === section;
        const label = labels[item];
        return (
          <Button
            key={item}
            testID={`library-section-${item}`}
            variant={selected ? 'primary' : 'secondary'}
            label={label}
            accessibilityLabel={selected ? t('library:sections.selected', { name: label }) : label}
            onPress={() => {
              onChange(item);
            }}
          />
        );
      })}
    </Box>
  );
}

/** La pestaña Biblioteca del profesional: alimentos, ejercicios, plantillas y cuestionarios, con un selector arriba (T4.5, T4.7, T7.6). */
export function LibraryScreen() {
  const [section, setSection] = useState<LibrarySection>('foods');
  const switcher = <LibrarySwitcher section={section} onChange={setSection} />;
  if (section === 'foods') {
    return <FoodsScreen switcher={switcher} />;
  }
  if (section === 'exercises') {
    return <ExercisesScreen switcher={switcher} />;
  }
  return section === 'templates' ? (
    <TemplatesScreen switcher={switcher} />
  ) : (
    <CheckinTemplatesScreen switcher={switcher} />
  );
}
