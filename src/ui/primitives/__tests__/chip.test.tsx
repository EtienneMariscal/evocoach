import { fireEvent, screen } from '@testing-library/react-native';

import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';
import { Chip } from '../index';

beforeEach(() => {
  mockNativeSettings();
});

describe('Chip', () => {
  it('es una opción de un grupo, con 48 dp para tocar', async () => {
    const onSelect = jest.fn();
    await renderThemed(<Chip label="Dieta" selected={false} onSelect={onSelect} />);

    const chip = screen.getByRole('radio', { name: 'Dieta', checked: false });
    expect(flat(chip.props.style).minHeight).toBe(themeFor('light').size.touchTarget.min);

    await fireEvent.press(chip);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('el elegido se distingue por el visto, no solo por el color', async () => {
    const drawing = () => JSON.stringify(screen.toJSON()).includes('RNSVGPath');
    const { unmount } = await renderThemed(<Chip label="A" selected onSelect={() => undefined} />);
    expect(screen.getByRole('radio', { name: 'A', checked: true })).toBeOnTheScreen();
    expect(drawing()).toBe(true);
    await unmount();

    await renderThemed(<Chip label="A" selected={false} onSelect={() => undefined} />);
    expect(drawing()).toBe(false);
  });

  it('su nombre para el lector de pantalla puede decir más que el texto', async () => {
    await renderThemed(
      <Chip
        label="Dieta · 2"
        accessibilityLabel="Dieta: 2 clientes"
        selected={false}
        onSelect={() => undefined}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Dieta: 2 clientes' })).toBeOnTheScreen();
    expect(screen.getByText('Dieta · 2')).toBeOnTheScreen();
  });
});
