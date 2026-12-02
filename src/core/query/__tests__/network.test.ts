import { onlineManager } from '@tanstack/react-query';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';

import { resetOnlineManagerForTests, startOnlineManager } from '../network';

// `expo-network` es un módulo nativo: las pruebas no lo cargan.
jest.mock('expo-network', () => ({
  addNetworkStateListener: jest.fn(),
  getNetworkStateAsync: jest.fn(),
}));

const addListener = jest.mocked(addNetworkStateListener);
const readState = jest.mocked(getNetworkStateAsync);
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let emit: (state: { isConnected?: boolean }) => void = () => undefined;
const remove = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  resetOnlineManagerForTests();
  onlineManager.setOnline(true);
  readState.mockResolvedValue({ isConnected: true });
  addListener.mockImplementation((listener) => {
    emit = listener;
    return { remove };
  });
});

afterEach(() => {
  resetOnlineManagerForTests();
  onlineManager.setOnline(true);
});

describe('startOnlineManager', () => {
  it('lee el estado de la red y escucha sus cambios', async () => {
    readState.mockResolvedValue({ isConnected: false });
    startOnlineManager();
    await flush();

    expect(readState).toHaveBeenCalledTimes(1);
    expect(addListener).toHaveBeenCalledTimes(1);
    expect(onlineManager.isOnline()).toBe(false);

    emit({ isConnected: true });
    expect(onlineManager.isOnline()).toBe(true);
    emit({ isConnected: false });
    expect(onlineManager.isOnline()).toBe(false);
  });

  it('es idempotente: llamarlo dos veces conecta una sola vez', () => {
    startOnlineManager();
    startOnlineManager();

    expect(addListener).toHaveBeenCalledTimes(1);
  });

  it('al soltarlo quita la suscripción del sistema', () => {
    startOnlineManager();
    resetOnlineManagerForTests();

    expect(remove).toHaveBeenCalledTimes(1);
  });
});
