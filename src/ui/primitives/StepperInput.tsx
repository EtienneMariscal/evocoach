import { AccessibilityInfo } from 'react-native';

import { CellButton } from './CellButton';
import { Icon } from './Icon';
import { Input, type InputProps } from './Input';

export type StepperInputProps = Omit<
  InputProps,
  'cell' | 'figure' | 'before' | 'after' | 'multiline' | 'secureTextEntry'
> & {
  onChangeText: (text: string) => void;
  /** Lo que quedaría escrito al bajar y al subir un paso, o `null` si no se puede (el botón se desactiva). */
  lower: string | null;
  higher: string | null;
  /** El nombre de cada botón para el lector de pantalla: cuánto mueve y qué. */
  lowerLabel: string;
  higherLabel: string;
  testID: string;
};

/**
 * Un número que se escribe o se ajusta con «−» y «+» (ADR 0111). Qué hace cada paso lo decide quien lo usa (`stepDecimal`). Al pulsar, el lector de
 * pantalla dice el valor que queda: el foco sigue en el botón y, si no, no se sabría.
 */
export function StepperInput({
  lower,
  higher,
  lowerLabel,
  higherLabel,
  testID,
  onChangeText,
  ...rest
}: StepperInputProps) {
  const button = (name: 'minus' | 'plus', label: string, next: string | null) => (
    <CellButton
      testID={`${testID}-${name}`}
      label={label}
      variant="outline"
      size="large"
      disabled={next === null}
      onPress={() => {
        if (next !== null) {
          onChangeText(next);
          AccessibilityInfo.announceForAccessibility(next);
        }
      }}
    >
      <Icon name={name} tone="primary" />
    </CellButton>
  );
  return (
    <Input
      {...rest}
      testID={testID}
      onChangeText={onChangeText}
      figure
      before={button('minus', lowerLabel, lower)}
      after={button('plus', higherLabel, higher)}
    />
  );
}
