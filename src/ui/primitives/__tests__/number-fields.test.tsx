import { fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';
import { ScaleInput, ScaleOption, StepperInput } from '../index';

const theme = themeFor('light');

beforeEach(() => {
  mockNativeSettings();
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('StepperInput', () => {
  const renderStepper = async (lower: string | null, higher: string | null, error?: string) => {
    const onChangeText = jest.fn();
    await renderThemed(
      <StepperInput
        testID="w"
        label="Peso (kg)"
        helper="Anterior: 69 kg"
        value="68,5"
        onChangeText={onChangeText}
        lower={lower}
        higher={higher}
        lowerLabel="Restar 0,1 kg"
        higherLabel="Sumar 0,1 kg"
        {...(error === undefined ? {} : { error })}
      />,
    );
    return onChangeText;
  };

  it('cada botón escribe lo suyo y el lector de pantalla dice cómo queda', async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    const onChangeText = await renderStepper('68,4', '68,6');

    await fireEvent.press(screen.getByRole('button', { name: 'Restar 0,1 kg' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sumar 0,1 kg' }));

    expect(onChangeText.mock.calls).toEqual([['68,4'], ['68,6']]);
    expect(announce.mock.calls).toEqual([['68,4'], ['68,6']]);
    await fireEvent.changeText(screen.getByTestId('w'), '70');
    expect(onChangeText).toHaveBeenLastCalledWith('70');
  });

  it('el que no puede moverse se desactiva, y los dos miden 56 dp', async () => {
    const onChangeText = await renderStepper(null, '68,6');

    const minus = screen.getByTestId('w-minus');
    expect(minus).toBeDisabled();
    expect(flat(minus.props.style).opacity).toBe(theme.opacity.disabled);
    await fireEvent.press(minus);
    expect(onChangeText).not.toHaveBeenCalled();
    expect(screen.getByTestId('w-plus')).toBeEnabled();
    for (const id of ['w-minus', 'w-plus']) {
      expect(flat(screen.getByTestId(id).props.style)).toMatchObject({
        minWidth: theme.size.touchTarget.workout,
        minHeight: theme.size.touchTarget.workout,
      });
    }
  });

  it('sigue siendo un campo con su etiqueta, su ayuda y su error', async () => {
    await renderStepper('68,4', '68,6');
    const field = screen.getByLabelText('Peso (kg)');
    expect(field).toHaveDisplayValue('68,5');
    expect(flat(field.props.style)).toMatchObject({
      textAlign: 'center',
      fontSize: theme.typography.numberLarge.fontSize,
    });
    expect(field.props.maxFontSizeMultiplier).toBe(theme.maxFontScale.numberLarge);
    expect(screen.getByText('Anterior: 69 kg')).toBeOnTheScreen();
  });

  it('con error lo dice en lugar de la ayuda', async () => {
    await renderStepper('68,4', '68,6', 'Escribe tu peso.');
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe tu peso.');
    expect(screen.queryByText('Anterior: 69 kg')).toBeNull();
  });
});

describe('ScaleInput', () => {
  it('es un grupo de opciones de 48 dp: se elige una y la elegida va rellena y marcada', async () => {
    const onChange = jest.fn();
    await renderThemed(
      <ScaleInput accessibilityLabel="Energía. Elige un valor.">
        {[1, 2, 3].map((value) => (
          <ScaleOption
            key={value}
            value={value}
            selected={value === 2}
            accessibilityLabel={`Energía: ${value} de 3`}
            onSelect={() => {
              onChange(value);
            }}
          />
        ))}
      </ScaleInput>,
    );

    expect(screen.getByLabelText('Energía. Elige un valor.').props.accessibilityRole).toBe(
      'radiogroup',
    );
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    const chosen = screen.getByRole('radio', { name: 'Energía: 2 de 3', checked: true });
    const other = screen.getByRole('radio', { name: 'Energía: 3 de 3', checked: false });
    expect(flat(chosen.props.style).backgroundColor).toBe(theme.color.brand.primary);
    expect(flat(other.props.style).backgroundColor).toBeUndefined();
    expect(flat(other.props.style)).toMatchObject({
      minWidth: theme.size.touchTarget.min,
      minHeight: theme.size.touchTarget.min,
      borderColor: theme.color.border.default,
    });

    await fireEvent.press(other);
    expect(onChange).toHaveBeenCalledWith(3);
  });
});
