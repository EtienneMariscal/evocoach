/**
 * Un `expo-secure-store` en memoria para las pruebas (el módulo real necesita el Keystore del móvil). Se usa con
 * `jest.mock('expo-secure-store', () => require('./fake-secure-store').createFakeSecureStore())`.
 */
export type FakeSecureStore = {
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: number;
  getItemAsync: jest.Mock<Promise<string | null>, [string, unknown?]>;
  setItemAsync: jest.Mock<Promise<void>, [string, string, unknown?]>;
  deleteItemAsync: jest.Mock<Promise<void>, [string, unknown?]>;
  /** El contenido, para inspeccionarlo y manipularlo desde la prueba. */
  entries: Map<string, string>;
  reset: () => void;
};

export function createFakeSecureStore(): FakeSecureStore {
  const entries = new Map<string, string>();
  const store: FakeSecureStore = {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 5,
    entries,
    getItemAsync: jest.fn((key: string) => Promise.resolve(entries.get(key) ?? null)),
    setItemAsync: jest.fn((key: string, value: string) => {
      entries.set(key, value);
      return Promise.resolve();
    }),
    deleteItemAsync: jest.fn((key: string) => {
      entries.delete(key);
      return Promise.resolve();
    }),
    reset: () => {
      entries.clear();
      store.getItemAsync.mockClear();
      store.setItemAsync.mockClear();
      store.deleteItemAsync.mockClear();
    },
  };
  return store;
}
