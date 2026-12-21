import { toPushPermission } from '../push-permission';

const reply = (granted: boolean, status: string, canAskAgain: boolean) => ({
  granted,
  status,
  canAskAgain,
});

describe('toPushPermission', () => {
  it('concedido es concedido, se pueda o no volver a preguntar', () => {
    expect(toPushPermission(reply(true, 'granted', true))).toBe('granted');
    expect(toPushPermission(reply(true, 'granted', false))).toBe('granted');
  });

  it('«granted» manda sobre el texto del estado', () => {
    expect(toPushPermission(reply(true, 'denied', false))).toBe('granted');
  });

  it('sin preguntar todavía es «undetermined», también cuando aún se puede preguntar', () => {
    expect(toPushPermission(reply(false, 'undetermined', true))).toBe('undetermined');
    expect(toPushPermission(reply(false, 'undetermined', false))).toBe('undetermined');
  });

  it('negado y con opción de preguntar otra vez es «denied»', () => {
    expect(toPushPermission(reply(false, 'denied', true))).toBe('denied');
  });

  it('negado sin opción de preguntar es «blocked»', () => {
    expect(toPushPermission(reply(false, 'denied', false))).toBe('blocked');
  });
});
