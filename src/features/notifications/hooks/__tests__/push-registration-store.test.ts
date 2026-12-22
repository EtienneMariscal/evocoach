import { usePushRegistration } from '../push-registration-store';

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';

beforeEach(() => {
  usePushRegistration.getState().reset();
});

const state = () => {
  const { userId, status, token } = usePushRegistration.getState();
  return { userId, status, token };
};

describe('usePushRegistration', () => {
  it('empieza sin cuenta, en reposo y sin token', () => {
    expect(state()).toEqual({ userId: null, status: 'idle', token: null });
  });

  it('begin fija la cuenta y deja el registro en curso, sin token', () => {
    usePushRegistration.getState().begin('u1');

    expect(state()).toEqual({ userId: 'u1', status: 'registering', token: null });
  });

  it('begin de nuevo (otro registro) no conserva el token del anterior', () => {
    usePushRegistration.getState().begin('u1');
    usePushRegistration.getState().succeed('u1', TOKEN);
    usePushRegistration.getState().begin('u2');

    expect(state()).toEqual({ userId: 'u2', status: 'registering', token: null });
  });

  it('succeed guarda el token de la cuenta que registraba', () => {
    usePushRegistration.getState().begin('u1');
    usePushRegistration.getState().succeed('u1', TOKEN);

    expect(state()).toEqual({ userId: 'u1', status: 'registered', token: TOKEN });
  });

  it('succeed de OTRA cuenta (un registro que acaba tarde) se ignora', () => {
    usePushRegistration.getState().begin('u2');
    usePushRegistration.getState().succeed('u1', TOKEN);

    expect(state()).toEqual({ userId: 'u2', status: 'registering', token: null });
  });

  it('fail deja el registro como fallido y sin token', () => {
    usePushRegistration.getState().begin('u1');
    usePushRegistration.getState().succeed('u1', TOKEN);
    usePushRegistration.getState().fail('u1');

    expect(state()).toEqual({ userId: 'u1', status: 'failed', token: null });
  });

  it('fail de OTRA cuenta se ignora', () => {
    usePushRegistration.getState().begin('u2');
    usePushRegistration.getState().fail('u1');

    expect(state()).toEqual({ userId: 'u2', status: 'registering', token: null });
  });

  it('revoked quita el token y deja el estado «revoked» con la misma cuenta', () => {
    usePushRegistration.getState().begin('u1');
    usePushRegistration.getState().succeed('u1', TOKEN);
    usePushRegistration.getState().revoked();

    expect(state()).toEqual({ userId: 'u1', status: 'revoked', token: null });
  });

  it('reset lo vacía todo', () => {
    usePushRegistration.getState().begin('u1');
    usePushRegistration.getState().succeed('u1', TOKEN);
    usePushRegistration.getState().reset();

    expect(state()).toEqual({ userId: null, status: 'idle', token: null });
  });
});
