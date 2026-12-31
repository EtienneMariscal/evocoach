import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { createStyles, useFontScale, useTheme } from '../theme';
import { Column } from './Column';
import { Text } from './Text';

export type ListItemProps = {
  title: string;
  subtitle?: string;
  /** Contenido a la izquierda (un icono, una foto) y a la derecha (una cifra, un estado). */
  leading?: ReactNode;
  trailing?: ReactNode;
  /**
   * Un control propio al final de la fila (un botón «Desvincular»). Con `onPress` va FUERA del botón de la fila, como hermano:
   * un botón dentro de otro botón no se alcanza con un lector de pantalla. Sin `onPress` se pinta como `trailing`.
   */
  action?: ReactNode;
  /** Con `onPress` la fila entera es un botón. Sin él es solo informativa. */
  onPress?: () => void;
  disabled?: boolean;
  /** Fila suelta de una lista: una tarjeta propia. Sin él va dentro de un recuadro (`RowList`, una tarjeta). */
  card?: boolean;
  /** Qué ocurre al pulsarla, si no se deduce del título. */
  accessibilityHint?: string;
  /** Solo si el nombre para el lector de pantalla tiene que ser distinto de «título, subtítulo». */
  accessibilityLabel?: string;
  testID?: string;
};

const useStyles = createStyles((theme) => ({
  row: {
    minHeight: theme.size.touchTarget.min,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.space[3],
    paddingVertical: theme.space[3],
    paddingHorizontal: theme.space[4],
    backgroundColor: theme.color.bg.surface,
  },
  // `overflow` recorta el fondo de la fila pulsada con las esquinas de la tarjeta.
  card: { borderRadius: theme.radius.xl, overflow: 'hidden', ...theme.elevation[1] },
  text: { gap: theme.space[1] },
  // Fila con un control aparte: el área pulsable ocupa lo que sobra y el control va a su lado, sin solaparse, o debajo si con la letra grande no cabe.
  split: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    backgroundColor: theme.color.bg.surface,
    paddingRight: theme.space[4],
  },
  // Sin `flexShrink`, como `Column` y por lo mismo.
  main: { flexGrow: 1, maxWidth: '100%' },
  action: { paddingVertical: theme.space[1], maxWidth: '100%' },
  // Diseño: una fila pulsada pasa al tono sutil, sin cambiar de opacidad.
  pressed: { backgroundColor: theme.color.bg.subtle },
  disabled: { opacity: theme.opacity.disabled },
}));

/** Fila de una lista: título, subtítulo opcional y contenido a los lados. */
export function ListItem({
  title,
  subtitle,
  leading,
  trailing,
  action,
  onPress,
  disabled = false,
  card = false,
  accessibilityHint,
  accessibilityLabel,
  testID,
}: ListItemProps) {
  const styles = useStyles();
  const theme = useTheme();
  const fontScale = useFontScale();
  const content = (
    <>
      {leading}
      <Column min="text">
        <View style={styles.text}>
          <Text variant="bodyStrong">{title}</Text>
          {subtitle !== undefined ? (
            <Text variant="secondary" tone="secondary">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Column>
      {trailing}
    </>
  );

  if (onPress === undefined) {
    return (
      <View testID={testID} style={[styles.row, card ? styles.card : undefined]}>
        {content}
        {action}
      </View>
    );
  }
  const button = (
    <Pressable
      testID={action === undefined ? testID : undefined}
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel ?? (subtitle !== undefined ? `${title}, ${subtitle}` : title)
      }
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        card && action === undefined ? styles.card : undefined,
        action === undefined
          ? undefined
          : [styles.main, { flexBasis: theme.size.column.text * fontScale + 2 * theme.space[4] }],
        pressed ? styles.pressed : undefined,
        disabled ? styles.disabled : undefined,
      ]}
    >
      {content}
    </Pressable>
  );
  if (action === undefined) {
    return button;
  }
  return (
    <View testID={testID} style={[styles.split, card ? styles.card : undefined]}>
      {button}
      <View style={styles.action}>{action}</View>
    </View>
  );
}
