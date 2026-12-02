import * as SecureStore from 'expo-secure-store';

import { secureSessionStorage } from '../secure-session-storage';
import type { FakeSecureStore } from '../testing/fake-secure-store';

jest.mock('expo-secure-store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock se eleva sobre los import
  const { createFakeSecureStore } = require('../testing/fake-secure-store');
  return createFakeSecureStore();
});

const fake = SecureStore as unknown as FakeSecureStore;
const KEY = 'sb-test-auth-token';

/** Un valor largo y sin repeticiones, para que un trozo en el sitio equivocado se note. */
const longValue = (length: number) =>
  Array.from({ length }, (_, index) => String.fromCharCode(97 + (index % 26))).join('');

beforeEach(() => {
  fake.reset();
});

describe('secureSessionStorage', () => {
  it('devuelve null si no hay nada guardado', async () => {
    await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
  });

  it('guarda y recupera un valor corto', async () => {
    await secureSessionStorage.setItem(KEY, 'hola');
    await expect(secureSessionStorage.getItem(KEY)).resolves.toBe('hola');
    expect(fake.entries.get(`${KEY}.n`)).toMatch(/^1:4:[0-9a-f]{8}$/u);
  });

  it('guarda y recupera una cadena vacía', async () => {
    await secureSessionStorage.setItem(KEY, '');
    await expect(secureSessionStorage.getItem(KEY)).resolves.toBe('');
  });

  it('parte un valor largo en trozos y lo reconstruye igual', async () => {
    const value = longValue(3500);
    await secureSessionStorage.setItem(KEY, value);

    expect(fake.entries.get(`${KEY}.n`)).toMatch(/^4:3500:[0-9a-f]{8}$/u);
    for (const [name, stored] of fake.entries) {
      expect(stored.length).toBeLessThanOrEqual(1000);
      expect(name.startsWith(`${KEY}.`)).toBe(true);
    }
    await expect(secureSessionStorage.getItem(KEY)).resolves.toBe(value);
  });

  it('un valor que ocupa justo un trozo no deja trozos vacíos', async () => {
    await secureSessionStorage.setItem(KEY, longValue(2000));
    expect(fake.entries.get(`${KEY}.n`)).toMatch(/^2:2000:[0-9a-f]{8}$/u);
    expect(fake.entries.has(`${KEY}.2`)).toBe(false);
  });

  it('escribe los trozos antes que el control', async () => {
    await secureSessionStorage.setItem(KEY, longValue(2500));
    const written = fake.setItemAsync.mock.calls.map(([name]) => name);
    expect(written[written.length - 1]).toBe(`${KEY}.n`);
    expect(written).toHaveLength(4);
  });

  it('al guardar un valor más corto borra los trozos que sobran', async () => {
    await secureSessionStorage.setItem(KEY, longValue(3500));
    await secureSessionStorage.setItem(KEY, 'corto');

    expect([...fake.entries.keys()].sort()).toEqual([`${KEY}.0`, `${KEY}.n`]);
    await expect(secureSessionStorage.getItem(KEY)).resolves.toBe('corto');
  });

  it('al guardar un valor más largo lo reemplaza entero', async () => {
    await secureSessionStorage.setItem(KEY, 'corto');
    const value = longValue(1800);
    await secureSessionStorage.setItem(KEY, value);
    await expect(secureSessionStorage.getItem(KEY)).resolves.toBe(value);
  });

  it('removeItem borra el control y todos los trozos', async () => {
    await secureSessionStorage.setItem(KEY, longValue(3500));
    await secureSessionStorage.removeItem(KEY);
    expect(fake.entries.size).toBe(0);
    await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
  });

  it('removeItem sin nada guardado no falla', async () => {
    await expect(secureSessionStorage.removeItem(KEY)).resolves.toBeUndefined();
  });

  it('claves distintas no se mezclan', async () => {
    await secureSessionStorage.setItem('a', longValue(1500));
    await secureSessionStorage.setItem('b', 'otra cosa');
    await secureSessionStorage.removeItem('a');
    await expect(secureSessionStorage.getItem('b')).resolves.toBe('otra cosa');
    await expect(secureSessionStorage.getItem('a')).resolves.toBeNull();
  });

  it('usa en cada llamada la opción de solo con el móvil desbloqueado', async () => {
    await secureSessionStorage.setItem(KEY, longValue(1500));
    await secureSessionStorage.getItem(KEY);
    await secureSessionStorage.removeItem(KEY);
    const optionsUsed = [
      ...fake.getItemAsync.mock.calls.map(([, options]) => options),
      ...fake.setItemAsync.mock.calls.map(([, , options]) => options),
      ...fake.deleteItemAsync.mock.calls.map(([, options]) => options),
    ];
    expect(optionsUsed.length).toBeGreaterThan(0);
    for (const options of optionsUsed) {
      expect(options).toEqual({ keychainAccessible: fake.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    }
  });

  describe('falla cerrado', () => {
    it('si falta un trozo, devuelve null y limpia', async () => {
      await secureSessionStorage.setItem(KEY, longValue(2500));
      fake.entries.delete(`${KEY}.1`);

      await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
      expect(fake.entries.size).toBe(0);
    });

    it('si la longitud no cuadra, devuelve null y limpia', async () => {
      await secureSessionStorage.setItem(KEY, longValue(2500));
      fake.entries.set(`${KEY}.2`, 'recortado');

      await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
      expect(fake.entries.size).toBe(0);
    });

    it('si el control está corrupto, devuelve null', async () => {
      fake.entries.set(`${KEY}.n`, 'basura');
      fake.entries.set(`${KEY}.0`, 'dato');
      await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
    });

    it('trozos de dos escrituras distintas con la misma forma no se aceptan', async () => {
      const oldValue = longValue(2500);
      const newValue = oldValue.split('').reverse().join('');
      await secureSessionStorage.setItem(KEY, oldValue);
      const oldControl = fake.entries.get(`${KEY}.n`);
      // Se corta tras el primer trozo de la escritura nueva: mismo número de trozos y misma longitud.
      fake.entries.set(`${KEY}.0`, newValue.slice(0, 1000));
      expect(fake.entries.get(`${KEY}.n`)).toBe(oldControl);

      await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
      expect(fake.entries.size).toBe(0);
    });

    it('un control con un número de trozos desmesurado se descarta', async () => {
      fake.entries.set(`${KEY}.n`, '99999999:10:abcdef01');
      await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
      expect(fake.getItemAsync).toHaveBeenCalledTimes(1);
    });

    it('si el Keystore no puede descifrar, no hay sesión y se limpia', async () => {
      await secureSessionStorage.setItem(KEY, longValue(1500));
      fake.getItemAsync.mockRejectedValueOnce(new Error('Could not decrypt'));

      await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
      expect(fake.entries.size).toBe(0);
    });

    it('una escritura cortada antes del control no deja un valor a medias', async () => {
      await secureSessionStorage.setItem(KEY, longValue(2500));
      // La siguiente escritura es de otra longitud y se interrumpe al guardar el control.
      fake.setItemAsync.mockImplementation((name: string, value: string) => {
        if (name === `${KEY}.n`) {
          return Promise.reject(new Error('se cortó'));
        }
        fake.entries.set(name, value);
        return Promise.resolve();
      });
      await expect(secureSessionStorage.setItem(KEY, longValue(1200))).rejects.toThrow('se cortó');

      await expect(secureSessionStorage.getItem(KEY)).resolves.toBeNull();
    });
  });

  it('propaga los errores de SecureStore al escribir', async () => {
    fake.setItemAsync.mockRejectedValueOnce(new Error('keystore no disponible'));
    await expect(secureSessionStorage.setItem(KEY, 'valor')).rejects.toThrow(
      'keystore no disponible',
    );
  });
});
