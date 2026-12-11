import { readAppVersion } from '../app-version';

// `Constants.expoConfig` es un getter del módulo: se sustituye por uno que lee esta variable al llamarlo.
let mockExpoConfig: unknown = null;
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockExpoConfig;
    },
  },
}));

describe('readAppVersion', () => {
  it('devuelve la versión de la compilación', () => {
    mockExpoConfig = { version: '1.4.2' };
    expect(readAppVersion()).toBe('1.4.2');
  });

  it.each([
    ['sin configuración', null],
    ['sin versión', {}],
    ['una versión que no es texto', { version: 3 }],
    ['una versión vacía', { version: '' }],
  ])('sin una versión válida (%s) da «unknown»', (_label, config) => {
    mockExpoConfig = config;
    expect(readAppVersion()).toBe('unknown');
  });
});
