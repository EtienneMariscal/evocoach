import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { createStyles, type Density } from '../theme';

type CardBase = {
  children: ReactNode;
  /** `client` (aireado, por defecto) o `pro` (denso): relleno y separación de la tarjeta (diseño). */
  density?: Density;
  testID?: string;
};

/**
 * Una tarjeta es informativa (sin `onPress`) o es un botón entero. Si se puede pulsar, el nombre para el lector de pantalla
 * es OBLIGATORIO (lo exige el tipo): no se puede crear una tarjeta pulsable sin etiqueta.
 */
export type CardProps = CardBase &
  (
    | { onPress?: undefined; accessibilityLabel?: undefined; accessibilityHint?: undefined }
    | { onPress: () => void; accessibilityLabel: string; accessibilityHint?: string }
  );

const useStyles = createStyles((theme) => ({
  // Sin sombra (diseño): la tarjeta se separa del fondo por tono de superficie y una línea fina.
  card: {
    backgroundColor: theme.color.bg.surface,
    borderRadius: theme.radius.lg,
    borderWidth: theme.borderWidth.default,
    borderColor: theme.color.border.subtle,
  },
  client: {
    paddingHorizontal: theme.density.client.cardPaddingX,
    paddingVertical: theme.density.client.cardPaddingY,
    gap: theme.density.client.cardGap,
  },
  pro: {
    paddingHorizontal: theme.density.pro.cardPaddingX,
    paddingVertical: theme.density.pro.cardPaddingY,
    gap: theme.density.pro.cardGap,
  },
  pressable: { minHeight: theme.size.touchTarget.min },
  pressed: { backgroundColor: theme.color.bg.subtle },
}));

export function Card({
  children,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  density = 'client',
  testID,
}: CardProps) {
  const styles = useStyles();

  if (onPress === undefined) {
    return (
      <View testID={testID} style={[styles.card, styles[density]]}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        styles[density],
        styles.pressable,
        pressed ? styles.pressed : undefined,
      ]}
    >
      {children}
    </Pressable>
  );
}
