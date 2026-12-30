import { Platform } from 'react-native';

import { mayBlockAutostart } from '../autostart';

const on = (os: 'android' | 'ios', manufacturer?: string) => {
  jest.replaceProperty(Platform, 'OS', os);
  jest.spyOn(Platform, 'constants', 'get').mockReturnValue({ Manufacturer: manufacturer } as never);
};

afterEach(() => {
  jest.restoreAllMocks();
});

it.each([
  ['Xiaomi', true],
  ['XIAOMI', true],
  ['samsung', false],
  ['Google', false],
])('en un Android de %s: %s', (manufacturer, expected) => {
  on('android', manufacturer);
  expect(mayBlockAutostart()).toBe(expected);
});

it('en iOS no hay inicio automático que activar', () => {
  on('ios');
  expect(mayBlockAutostart()).toBe(false);
});
