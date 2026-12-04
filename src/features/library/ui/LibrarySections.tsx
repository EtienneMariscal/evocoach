import { useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { Box, Button } from '@/ui/primitives';

import { ExercisesScreen } from './ExercisesScreen';
import { FoodsScreen } from './FoodsScreen';

export type LibrarySection = 'foods' | 'exercises';

type SwitcherProps = {
  section: LibrarySection;
  onChange: (section: LibrarySection) => void;
};

/** Dos botones, uno por sección: el de la sección actual va relleno y además dice «seleccionado» (el estado no va solo por color). */
function LibrarySwitcher({ section, onChange }: SwitcherProps) {
  const { t } = useTranslation(['library']);
  const sections: readonly LibrarySection[] = ['foods', 'exercises'];
  const labels: Record<LibrarySection, string> = {
    foods: t('library:sections.foods'),
    exercises: t('library:sections.exercises'),
  };
  return (
    <Box row gap={2}>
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

/** La pestaña Biblioteca del profesional: los alimentos y los ejercicios, con un selector arriba (T4.5). */
export function LibraryScreen() {
  const [section, setSection] = useState<LibrarySection>('foods');
  const switcher = <LibrarySwitcher section={section} onChange={setSection} />;
  return section === 'foods' ? (
    <FoodsScreen switcher={switcher} />
  ) : (
    <ExercisesScreen switcher={switcher} />
  );
}
