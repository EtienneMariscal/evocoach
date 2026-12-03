import type { FakeSecureStore } from '../../supabase/testing/fake-secure-store';
import { readDevicePreference, writeDevicePreference } from '../device-preferences';

jest.mock('expo-secure-store', () =>
  (
    jest.requireActual('../../supabase/testing/fake-secure-store') as {
      createFakeSecureStore: () => FakeSecureStore;
    }
  ).createFakeSecureStore(),
);

const store = jest.requireMock<FakeSecureStore>('expo-secure-store');

beforeEach(() => {
  store.reset();
});

describe('device-preferences', () => {
  it('sin nada guardado devuelve null', async () => {
    await expect(readDevicePreference('theme')).resolves.toBeNull();
  });

  it('lo que se guarda se lee, con una clave con prefijo propio', async () => {
    await writeDevicePreference('theme', 'dark');

    await expect(readDevicePreference('theme')).resolves.toBe('dark');
    expect([...store.entries.keys()]).toEqual(['evocoach.pref.theme']);
  });

  it('guardar otra vez sustituye el valor', async () => {
    await writeDevicePreference('theme', 'dark');
    await writeDevicePreference('theme', 'light');

    await expect(readDevicePreference('theme')).resolves.toBe('light');
  });

  it('si el almacén falla, el error llega a quien llama', async () => {
    store.getItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));
    store.setItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));

    await expect(readDevicePreference('theme')).rejects.toThrow('Keystore');
    await expect(writeDevicePreference('theme', 'dark')).rejects.toThrow('Keystore');
  });
});
