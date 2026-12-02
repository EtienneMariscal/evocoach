import { AUTH_STORAGE_KEY } from '@/core/supabase';

import { readPersistedSession } from '../persisted-session';

jest.mock('@/core/supabase', () => ({
  AUTH_STORAGE_KEY: 'evocoach-auth',
  secureSessionStorage: { getItem: jest.fn() },
}));

const valid = {
  access_token: 'access-secreto',
  refresh_token: 'refresh-secreto',
  expires_at: 4_000_000_000,
  token_type: 'bearer',
  user: { id: 'u-1', email: 'ana@example.com', app_metadata: {}, user_metadata: { a: 1 } },
};

function storageWith(value: string | null) {
  return { getItem: jest.fn((_key: string) => Promise.resolve(value)) };
}

describe('readPersistedSession', () => {
  it('lee la clave de sesión del cliente', async () => {
    const storage = storageWith(JSON.stringify(valid));
    await readPersistedSession(storage);

    expect(storage.getItem).toHaveBeenCalledWith(AUTH_STORAGE_KEY);
  });

  it('devuelve solo quién es: ni tokens ni el resto de datos del usuario', async () => {
    const session = await readPersistedSession(storageWith(JSON.stringify(valid)));

    expect(session).toEqual({ user: { id: 'u-1', email: 'ana@example.com' } });
    expect(JSON.stringify(session)).not.toContain('secreto');
  });

  it('un usuario sin correo es válido', async () => {
    const withoutEmail = { ...valid, user: { id: 'u-1' } };
    await expect(readPersistedSession(storageWith(JSON.stringify(withoutEmail)))).resolves.toEqual({
      user: { id: 'u-1' },
    });
  });

  it('sin nada guardado devuelve null', async () => {
    await expect(readPersistedSession(storageWith(null))).resolves.toBeNull();
  });

  it('caducada pero completa sigue valiendo: se renovará cuando haya red', async () => {
    const expired = { ...valid, expires_at: 1 };
    await expect(readPersistedSession(storageWith(JSON.stringify(expired)))).resolves.toEqual({
      user: { id: 'u-1', email: 'ana@example.com' },
    });
  });

  it.each([
    ['no es JSON', '{esto no es json'],
    ['no es un objeto', '"texto"'],
    ['null', 'null'],
    ['sin access_token', JSON.stringify({ ...valid, access_token: undefined })],
    ['con access_token vacío', JSON.stringify({ ...valid, access_token: '' })],
    ['sin refresh_token', JSON.stringify({ ...valid, refresh_token: undefined })],
    ['con refresh_token vacío', JSON.stringify({ ...valid, refresh_token: '' })],
    ['sin expires_at', JSON.stringify({ ...valid, expires_at: undefined })],
    ['con expires_at como texto', JSON.stringify({ ...valid, expires_at: '4000000000' })],
    ['sin usuario', JSON.stringify({ ...valid, user: undefined })],
    ['con usuario sin id', JSON.stringify({ ...valid, user: { email: 'a@b.c' } })],
    ['con id vacío', JSON.stringify({ ...valid, user: { id: '' } })],
    ['con correo que no es texto', JSON.stringify({ ...valid, user: { id: 'u-1', email: 7 } })],
  ])('si la sesión guardada %s, cuenta como «sin sesión»', async (_name, raw) => {
    await expect(readPersistedSession(storageWith(raw))).resolves.toBeNull();
  });

  it('si el almacenamiento falla, cuenta como «sin sesión» en vez de romper el arranque', async () => {
    const storage = { getItem: jest.fn(() => Promise.reject(new Error('keystore'))) };

    await expect(readPersistedSession(storage)).resolves.toBeNull();
  });
});
