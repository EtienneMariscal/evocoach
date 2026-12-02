import { createFakeAuthClient, fakeAuthSession } from '../../testing/fake-auth-client';
import { subscribeToSession } from '../session-source';

describe('subscribeToSession', () => {
  it('pasa la sesión de cada cambio, sea cual sea el evento', () => {
    const { client, emit } = createFakeAuthClient();
    const listener = jest.fn();
    subscribeToSession(client, listener);

    const session = fakeAuthSession('u-1');
    emit('SIGNED_IN', session);
    emit('TOKEN_REFRESHED', session);
    emit('USER_UPDATED', session);
    emit('PASSWORD_RECOVERY', session);
    emit('SIGNED_OUT', null);

    expect(listener.mock.calls).toEqual([[session], [session], [session], [session], [null]]);
  });

  it('ignora INITIAL_SESSION: la sesión inicial sale de lo guardado, sin esperar a la red', () => {
    const { client, emit } = createFakeAuthClient();
    const listener = jest.fn();
    subscribeToSession(client, listener);

    // Supabase lo emite como «sin sesión» si no pudo renovar un token caducado (p. ej. sin red).
    emit('INITIAL_SESSION', null);
    emit('INITIAL_SESSION', fakeAuthSession('u-1'));

    expect(listener).not.toHaveBeenCalled();
  });

  it('devuelve la función que cancela la suscripción', () => {
    const { client, emit, subscribers } = createFakeAuthClient();
    const listener = jest.fn();
    const unsubscribe = subscribeToSession(client, listener);
    expect(subscribers()).toBe(1);

    unsubscribe();
    emit('SIGNED_IN', fakeAuthSession('u-1'));

    expect(subscribers()).toBe(0);
    expect(listener).not.toHaveBeenCalled();
  });
});
