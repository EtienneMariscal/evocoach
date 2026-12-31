import { View } from 'react-native';

import { createStyles, useTheme, type Theme } from '../theme';
import { Icon } from './Icon';
import { initials } from './initials';
import { Text } from './Text';

export type AvatarProps = {
  /** El nombre de la persona. Sin él, o sin ninguna letra, sale la silueta. */
  name: string | null;
  /** `md` en una fila (por defecto), `lg` en la cabecera de una ficha. */
  size?: keyof Theme['size']['avatar'];
};

const useStyles = createStyles((theme) => ({
  avatar: {
    borderRadius: theme.radius.full,
    backgroundColor: theme.color.bg.placeholder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
}));

/**
 * Las iniciales de una persona en un círculo (ADR 0106). SIEMPRE decorativo, como `Icon`: el nombre completo va al lado. El `testID` es fijo
 * porque la revisión de accesibilidad (`e2e/a11y`) lo usa para no exigir que las iniciales se lean.
 */
export function Avatar({ name, size = 'md' }: AvatarProps) {
  const theme = useTheme();
  const styles = useStyles();
  const letters = initials(name ?? '');
  const side = theme.size.avatar[size];
  return (
    <View
      testID="avatar"
      style={[styles.avatar, { width: side, height: side }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {letters === '' ? (
        <Icon name="user" />
      ) : (
        <Text variant="bodyStrong" tone="secondary" maxFontSizeMultiplier={theme.maxFixedScale.bar}>
          {letters}
        </Text>
      )}
    </View>
  );
}
