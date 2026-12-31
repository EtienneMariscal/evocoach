import { screen } from '@testing-library/react-native';

import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';
import { ICON_PATHS } from '../icon-paths';
import { Avatar } from '../index';
import { initials } from '../initials';

beforeEach(() => {
  mockNativeSettings();
});

describe('initials', () => {
  it.each([
    ['Marta Gil', 'MG'],
    ['María del Carmen Fernández-Villaverde', 'MF'],
    ['  óscar  ', 'Ó'],
    ['ana (nueva)', 'AN'],
    ['123 !!', ''],
    ['', ''],
  ])('«%s» es «%s»', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe('Avatar', () => {
  it('enseña las iniciales, ocultas al lector de pantalla', async () => {
    await renderThemed(<Avatar name="Marta Gil" size="lg" />);
    expect(screen.queryByText('MG')).toBeNull();
    expect(screen.getByText('MG', { includeHiddenElements: true })).toBeOnTheScreen();
    const { style } = screen.getByTestId('avatar', { includeHiddenElements: true }).props;
    expect(flat(style).width).toBe(themeFor('light').size.avatar.lg);
  });

  it('sin nombre enseña la silueta', async () => {
    await renderThemed(<Avatar name={null} />);
    expect(JSON.stringify(screen.toJSON())).toContain(ICON_PATHS.user[0]);
  });
});
