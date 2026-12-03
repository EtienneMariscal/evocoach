import { isInviteLinkHost } from '../invite-link-host';
import { readInviteLinkHost } from '../invite-link';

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

describe('isInviteLinkHost', () => {
  it.each(['evocoach.es', 'invitar.evocoach.es', 'a-b.example.com', 'x1.io'])(
    'acepta %s',
    (host) => {
      expect(isInviteLinkHost(host)).toBe(true);
    },
  );

  it.each([
    ['con esquema', 'https://evocoach.es'],
    ['con ruta', 'evocoach.es/invite'],
    ['con puerto', 'evocoach.es:8443'],
    ['con comodín', '*.evocoach.es'],
    ['con mayúsculas', 'Evocoach.es'],
    ['con espacios', 'evocoach.es '],
    ['sin punto', 'localhost'],
    ['una dirección IP', '192.168.0.1'],
    ['con guion al principio de una etiqueta', '-evocoach.es'],
    ['con guion al final de una etiqueta', 'evocoach-.es'],
    ['con una etiqueta vacía', 'evocoach..es'],
    ['con un punto al final', 'evocoach.es.'],
    ['vacío', ''],
  ])('rechaza un dominio %s', (_name, host) => {
    expect(isInviteLinkHost(host)).toBe(false);
  });

  it('rechaza una etiqueta de más de 63 caracteres', () => {
    expect(isInviteLinkHost(`${'a'.repeat(64)}.es`)).toBe(false);
    expect(isInviteLinkHost(`${'a'.repeat(63)}.es`)).toBe(true);
  });
});

describe('readInviteLinkHost', () => {
  afterEach(() => {
    mockExpoConfig = null;
  });

  it('lee el dominio que fijó app.config.ts', () => {
    mockExpoConfig = { extra: { inviteLinkHost: 'evocoach.es' } };

    expect(readInviteLinkHost()).toBe('evocoach.es');
  });

  it.each([
    ['sin configuración', null],
    ['sin extra', {}],
    [
      'con el dominio ausente que el CLI de Expo serializa como {}',
      { extra: { inviteLinkHost: {} } },
    ],
    ['con un dominio que no vale', { extra: { inviteLinkHost: 'https://evocoach.es' } }],
    ['con algo que no es un texto', { extra: { inviteLinkHost: 42 } }],
  ])('devuelve null %s', (_name, config) => {
    mockExpoConfig = config;

    expect(readInviteLinkHost()).toBeNull();
  });
});
