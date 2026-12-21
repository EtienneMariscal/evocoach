import { pushCardView, type PushPermissionState, type PushRegistrationStatus } from '../push-card';

const REGISTRATIONS: PushRegistrationStatus[] = [
  'idle',
  'registering',
  'registered',
  'failed',
  'revoked',
];

describe('pushCardView', () => {
  it.each(REGISTRATIONS)(
    'mientras se lee el permiso es «loading» (registro: %s)',
    (registration) => {
      expect(pushCardView('loading', registration)).toBe('loading');
    },
  );

  it.each(REGISTRATIONS)(
    'si el sistema no deja leerlo, «unavailable» (registro: %s)',
    (registration) => {
      expect(pushCardView('unavailable', registration)).toBe('unavailable');
    },
  );

  it.each(REGISTRATIONS)(
    'bloqueado manda a los ajustes del móvil (registro: %s)',
    (registration) => {
      expect(pushCardView('blocked', registration)).toBe('settings');
    },
  );

  it.each<PushPermissionState>(['undetermined', 'denied'])(
    'sin permiso y con opción de pedirlo es «ask» (%s), sea cual sea el registro',
    (permission) => {
      for (const registration of REGISTRATIONS) {
        expect(pushCardView(permission, registration)).toBe('ask');
      }
    },
  );

  it('con permiso y el dispositivo registrado es «on»', () => {
    expect(pushCardView('granted', 'registered')).toBe('on');
  });

  it('con permiso, antes de registrarlo o mientras se registra es «activating»', () => {
    expect(pushCardView('granted', 'idle')).toBe('activating');
    expect(pushCardView('granted', 'registering')).toBe('activating');
  });

  it('con permiso y un registro que falló es «failed» (se puede reintentar)', () => {
    expect(pushCardView('granted', 'failed')).toBe('failed');
  });

  it('con permiso y el token revocado con la sesión aún abierta también es «failed»', () => {
    expect(pushCardView('granted', 'revoked')).toBe('failed');
  });
});
