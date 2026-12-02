import type { AppState } from 'react-native';

import { registerAuthAutoRefresh } from '../auto-refresh';
import type { AppSupabaseClient } from '../client';

type Listener = (state: string) => void;

function setup(currentState: string | null | undefined) {
  const startAutoRefresh = jest.fn(() => Promise.resolve());
  const stopAutoRefresh = jest.fn(() => Promise.resolve());
  const client = { auth: { startAutoRefresh, stopAutoRefresh } } as unknown as AppSupabaseClient;

  const listeners = new Set<Listener>();
  const remove = jest.fn();
  const appState = {
    currentState,
    addEventListener: jest.fn((_type: string, listener: Listener) => {
      listeners.add(listener);
      return {
        remove: () => {
          remove();
          listeners.delete(listener);
        },
      };
    }),
  } as unknown as Pick<typeof AppState, 'currentState' | 'addEventListener'>;

  const emit = (state: string) => {
    listeners.forEach((listener) => listener(state));
  };
  return { client, appState, startAutoRefresh, stopAutoRefresh, emit, listeners, remove };
}

describe('registerAuthAutoRefresh', () => {
  it('arranca la renovación si la app empieza en primer plano', () => {
    const { client, appState, startAutoRefresh, stopAutoRefresh } = setup('active');
    registerAuthAutoRefresh(client, appState);
    expect(startAutoRefresh).toHaveBeenCalledTimes(1);
    expect(stopAutoRefresh).not.toHaveBeenCalled();
  });

  it('la detiene si empieza en segundo plano', () => {
    const { client, appState, startAutoRefresh, stopAutoRefresh } = setup('background');
    registerAuthAutoRefresh(client, appState);
    expect(stopAutoRefresh).toHaveBeenCalledTimes(1);
    expect(startAutoRefresh).not.toHaveBeenCalled();
  });

  it.each([null, undefined])('trata un estado inicial %s como primer plano', (initial) => {
    const { client, appState, startAutoRefresh, stopAutoRefresh } = setup(initial);
    registerAuthAutoRefresh(client, appState);
    expect(startAutoRefresh).toHaveBeenCalledTimes(1);
    expect(stopAutoRefresh).not.toHaveBeenCalled();
  });

  it('sigue los cambios de estado de la app', () => {
    const { client, appState, startAutoRefresh, stopAutoRefresh, emit } = setup('active');
    registerAuthAutoRefresh(client, appState);

    emit('background');
    expect(stopAutoRefresh).toHaveBeenCalledTimes(1);

    emit('active');
    expect(startAutoRefresh).toHaveBeenCalledTimes(2);

    emit('inactive');
    expect(stopAutoRefresh).toHaveBeenCalledTimes(2);
  });

  it('un segundo registro sustituye al primero en vez de apilar listeners', () => {
    const first = setup('active');
    registerAuthAutoRefresh(first.client, first.appState);
    const second = setup('active');
    registerAuthAutoRefresh(second.client, second.appState);

    expect(first.listeners.size).toBe(0);
    expect(second.listeners.size).toBe(1);
  });

  it('se registra una sola vez y se puede desregistrar', () => {
    const { client, appState, startAutoRefresh, stopAutoRefresh, emit, listeners, remove } =
      setup('active');
    const unsubscribe = registerAuthAutoRefresh(client, appState);
    expect(appState.addEventListener).toHaveBeenCalledTimes(1);
    expect(appState.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    unsubscribe();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);

    emit('background');
    emit('active');
    expect(stopAutoRefresh).not.toHaveBeenCalled();
    expect(startAutoRefresh).toHaveBeenCalledTimes(1);
  });
});
