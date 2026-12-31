import { useState, type ReactNode } from 'react';
import { Pressable } from 'react-native';

import { createStyles } from '../theme';

export type TabButtonProps = {
  /** El nombre de la pestaña para el lector de pantalla: siempre completo, se vea escrito o solo su icono. */
  label: string;
  focused: boolean;
  onPress: () => void;
  children: ReactNode;
  testID?: string | undefined;
};

const useStyles = createStyles((theme) => ({
  base: {
    minHeight: theme.size.touchTarget.min,
    minWidth: theme.size.touchTarget.min,
    paddingHorizontal: theme.space[2],
    borderRadius: theme.radius.full,
    borderWidth: theme.borderWidth.strong,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[2],
  },
  active: { backgroundColor: theme.color.brand.tint },
  pressed: { backgroundColor: theme.color.bg.subtle },
  focusRing: { borderColor: theme.color.border.focus },
}));

/** Un botón de la barra de pestañas (`FloatingTabBar` de `features/navigation`): la activa va sobre un tinte de marca y lo dice como estado. */
export function TabButton({ label, focused, onPress, children, testID }: TabButtonProps) {
  const styles = useStyles();
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onFocus={() => setKeyboardFocus(true)}
      onBlur={() => setKeyboardFocus(false)}
      style={({ pressed }) => [
        styles.base,
        pressed ? styles.pressed : undefined,
        focused ? styles.active : undefined,
        keyboardFocus ? styles.focusRing : undefined,
      ]}
    >
      {children}
    </Pressable>
  );
}
