import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { createStyles, useTheme, type Theme } from '../theme';
import { ICON_PATHS, type IconName } from './icon-paths';
import { useToneStyles, type TextTone } from './Text';

export type { IconName };

export type IconProps = {
  name: IconName;
  /** `sm` (16) junto a un texto, `md` (24, por defecto) suelto, `lg` (32) en un estado vacío o de error. */
  size?: keyof Theme['size']['icon'];
  /** Los mismos tonos que el texto. Por defecto, el secundario. */
  tone?: TextTone;
  testID?: string;
};

const useStyles = createStyles(() => ({ icon: { flexShrink: 0 } }));

/**
 * Un icono del sistema de diseño (línea fina, terminaciones redondeadas; ADR 0104). SIEMPRE es decorativo: el lector de pantalla no
 * lo ve, así que lo que significa va en el texto de al lado o en el nombre del control que lo lleva.
 */
export function Icon({ name, size = 'md', tone = 'secondary', testID }: IconProps) {
  const theme = useTheme();
  const styles = useStyles();
  const { color } = useToneStyles()[tone];
  const side = theme.size.icon[size];
  return (
    <View
      testID={testID}
      style={styles.icon}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Svg width={side} height={side} viewBox="0 0 24 24" fill="none">
        {ICON_PATHS[name].map((path) => (
          <Path
            key={path}
            d={path}
            stroke={color}
            strokeWidth={theme.size.iconStroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </Svg>
    </View>
  );
}
