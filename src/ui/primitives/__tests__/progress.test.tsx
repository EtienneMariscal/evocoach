import { screen } from '@testing-library/react-native';

import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';
import { ProgressBar, ProgressRing, ProgressSteps, Text } from '../index';

beforeEach(() => {
  mockNativeSettings();
});

const { color, size } = themeFor('light');
const bar = () => flat(screen.getByTestId('p').props.style);

describe('ProgressBar', () => {
  it.each([
    [0.25, '25%', color.progress.fill],
    [1, '100%', color.brand.accent],
    [1.4, '100%', color.brand.accent],
    [-1, '0%', color.progress.fill],
  ])('con %d ocupa %s, y completa cambia al acento', async (ratio, width, backgroundColor) => {
    await renderThemed(<ProgressBar ratio={ratio} testID="p" />);
    expect(bar()).toMatchObject({ width, backgroundColor });
  });

  it('una que se vacía no lleva acento al empezar', async () => {
    await renderThemed(<ProgressBar ratio={1} accent={false} testID="p" />);
    expect(bar()).toMatchObject({ width: '100%', backgroundColor: color.progress.fill });
  });
});

describe('ProgressRing', () => {
  const { side, stroke } = size.progress.ring.lg;
  const length = Math.PI * (side - stroke);
  const offset = () => Number(screen.getByTestId('p').props.strokeDashoffset);

  it('deja sin pintar lo que falta y enseña el dato del centro', async () => {
    await renderThemed(
      <ProgressRing ratio={0.25} testID="p">
        <Text>360</Text>
      </ProgressRing>,
    );
    expect(offset()).toBeCloseTo(length * 0.75, 1);
    expect(screen.getByText('360')).toBeOnTheScreen();
  });

  it('completo no deja nada, y a cero no pinta ni el remate redondo', async () => {
    const view = await renderThemed(
      <ProgressRing ratio={1} testID="p">
        {null}
      </ProgressRing>,
    );
    expect(offset()).toBeCloseTo(0, 5);
    await view.unmount();
    await renderThemed(
      <ProgressRing ratio={0} testID="p">
        {null}
      </ProgressRing>,
    );
    expect(screen.queryByTestId('p')).toBeNull();
  });
});

describe('ProgressSteps', () => {
  it('pinta los de antes, el actual y los que quedan, y el lector de pantalla no los ve', async () => {
    await renderThemed(<ProgressSteps current={2} total={4} testID="p" />);

    expect(screen.queryByTestId('p')).toBeNull();
    const steps = screen.getByTestId('p', { includeHiddenElements: true });
    const colors = steps.children.map((step) =>
      typeof step === 'string' ? step : flat(step.props.style).backgroundColor,
    );
    expect(colors).toEqual([
      color.brand.accent,
      color.progress.fill,
      color.progress.track,
      color.progress.track,
    ]);
  });
});
