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

let mockUpdateId: string | null = null;
jest.mock('expo-updates', () => ({
  get updateId() {
    return mockUpdateId;
  },
}));

beforeEach(() => {
  mockUpdateId = null;
});

describe('readAppVersion', () => {
  it('devuelve la versión de la compilación', () => {
    mockExpoConfig = { version: '1.4.2' };
    expect(readAppVersion()).toBe('1.4.2');
  });

  it('distingue dos actualizaciones de la misma versión: el código cambia aunque la versión no', () => {
    mockExpoConfig = { version: '1.4.2' };
    mockUpdateId = 'a';
    const first = readAppVersion();
    mockUpdateId = 'b';

    expect(first).toBe('1.4.2+a');
    expect(readAppVersion()).toBe('1.4.2+b');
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
