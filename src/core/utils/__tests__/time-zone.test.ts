import { deviceTimeZone } from '../time-zone';

function stubZone(zone: unknown) {
  return jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
    () =>
      ({
        resolvedOptions: () => ({ timeZone: zone }),
      }) as unknown as Intl.DateTimeFormat,
  );
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('deviceTimeZone', () => {
  it('devuelve la zona que da Intl', () => {
    stubZone('Atlantic/Canary');

    expect(deviceTimeZone()).toBe('Atlantic/Canary');
  });

  it.each([undefined, '', 42, null])('con «%s» no hay zona', (zone) => {
    stubZone(zone);

    expect(deviceTimeZone()).toBeUndefined();
  });

  it('si Intl falla, no hay zona y no lanza', () => {
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('sin ICU');
    });

    expect(deviceTimeZone()).toBeUndefined();
  });

  it('con Intl de verdad devuelve una zona con forma de IANA', () => {
    expect(deviceTimeZone()).toMatch(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/);
  });
});
