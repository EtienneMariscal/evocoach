import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { createStyles, useTheme, type Theme } from '../theme';

type ProgressProps = {
  /** La parte hecha, de 0 a 1 (fuera de ahí se recorta). */
  ratio: number;
  testID?: string;
};

type ProgressRingProps = ProgressProps & {
  size?: keyof Theme['size']['progress']['ring'];
  /** Con el color de acento en vez del neutro. Por defecto, solo si está completo. */
  accent?: boolean;
  /** El dato del centro. El pequeño no tiene sitio: su dato va al lado. */
  children?: ReactNode;
};

const useStyles = createStyles((theme) => ({
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    height: theme.size.progress.bar,
    borderRadius: theme.radius.full,
    backgroundColor: theme.color.progress.track,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: theme.radius.full },
  steps: { flexDirection: 'row', gap: theme.space[1] },
  step: { flex: 1, height: theme.size.progress.bar, borderRadius: theme.radius.full },
  stepPast: { backgroundColor: theme.color.brand.accent },
  stepCurrent: { backgroundColor: theme.color.progress.fill },
  stepNext: { backgroundColor: theme.color.progress.track },
}));

const clamp = (ratio: number) => Math.min(1, Math.max(0, ratio));

/** «En curso» es neutro y completo, el acento (`theme.color.progress`). */
function useFillColor(accent: boolean): string {
  const { color } = useTheme();
  return accent ? color.brand.accent : color.progress.fill;
}

/**
 * Un anillo de progreso con un dato en el centro (ADR 0105). El dibujo es decorativo: lo que dice va en texto, y quien lo usa le pone
 * nombre a todo el conjunto.
 */
export function ProgressRing({
  ratio,
  size = 'lg',
  accent = ratio >= 1,
  testID,
  children,
}: ProgressRingProps) {
  const theme = useTheme();
  const styles = useStyles();
  const { side: ring, stroke: ringStroke } = theme.size.progress.ring[size];
  const done = clamp(ratio);
  const color = useFillColor(accent);
  const radius = (ring - ringStroke) / 2;
  const length = 2 * Math.PI * radius;
  const circle = { cx: ring / 2, cy: ring / 2, r: radius, strokeWidth: ringStroke, fill: 'none' };
  return (
    <View style={{ width: ring, height: ring }}>
      <Svg width={ring} height={ring}>
        <Circle {...circle} stroke={theme.color.progress.track} />
        {done > 0 ? (
          <Circle
            {...circle}
            testID={testID}
            stroke={color}
            strokeLinecap="round"
            strokeDasharray={[length, length]}
            strokeDashoffset={length * (1 - done)}
            // Empieza arriba, no a la derecha.
            transform={`rotate(-90 ${ring / 2} ${ring / 2})`}
          />
        ) : null}
      </Svg>
      {/* Lo que se escribe en el centro no pisa el trazo. */}
      <View style={[styles.center, { padding: ringStroke }]}>{children}</View>
    </View>
  );
}

/** Una barra de progreso fina (ADR 0105). Decorativa, como el anillo: la cifra va en texto. */
export function ProgressBar({
  ratio,
  accent = ratio >= 1,
  testID,
}: ProgressProps & {
  /** Con el color de acento en vez del neutro. Por defecto, solo si está completa. */ accent?: boolean;
}) {
  const styles = useStyles();
  const done = clamp(ratio);
  const color = useFillColor(accent);
  return (
    <View style={styles.track}>
      <View
        testID={testID}
        style={[styles.fill, { width: `${done * 100}%`, backgroundColor: color }]}
      />
    </View>
  );
}

/** Por qué paso se va de unos cuantos, en tramos: los de antes, este y los que quedan (ADR 0110). Decorativo: «3 de 6» va en texto. */
export function ProgressSteps({
  current,
  total,
  testID,
}: {
  /** El paso en que se está, desde 1. */
  current: number;
  total: number;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View
      testID={testID}
      style={styles.steps}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {Array.from({ length: total }, (_unused, position) => position + 1).map((step) => (
        <View
          key={step}
          style={[
            styles.step,
            step < current
              ? styles.stepPast
              : step === current
                ? styles.stepCurrent
                : styles.stepNext,
          ]}
        />
      ))}
    </View>
  );
}
