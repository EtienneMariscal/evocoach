import { resetEnvCache } from '../../config';
import { AUTH_STORAGE_KEY, createSupabaseClient, getSupabase, resetSupabase } from '../client';
import { secureSessionStorage } from '../secure-session-storage';

const mockCreateClient = jest.fn((..._args: unknown[]) => ({ marca: 'cliente' }));

jest.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => mockCreateClient(...args),
}));
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 5,
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const URL_KEY = 'EXPO_PUBLIC_SUPABASE_URL';
const KEY_KEY = 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY';
const PUBLISHABLE = 'sb_publishable_AbCdEfGhIjKlMnOpQrStUv';

type CreateClientCall = [
  string,
  string,
  {
    auth: Record<string, unknown>;
    global: Record<string, unknown>;
  },
];

function lastCall(): CreateClientCall {
  const call = mockCreateClient.mock.calls[mockCreateClient.mock.calls.length - 1];
  return call as unknown as CreateClientCall;
}

describe('createSupabaseClient', () => {
  beforeEach(() => {
    mockCreateClient.mockClear();
  });

  it('usa la URL y la clave que recibe y la configuración de sesión de la app', () => {
    createSupabaseClient({ [URL_KEY]: 'https://abc.supabase.co', [KEY_KEY]: PUBLISHABLE });

    const [url, key, options] = lastCall();
    expect(url).toBe('https://abc.supabase.co');
    expect(key).toBe(PUBLISHABLE);
    expect(options.auth).toEqual({
      storageKey: AUTH_STORAGE_KEY,
      storage: secureSessionStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    });
    expect(options.global).toEqual({});
  });

  it('admite sustituir el almacenamiento, fetch y la renovación (pruebas)', () => {
    const storage = { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() };
    const fetchImpl = jest.fn();
    createSupabaseClient(
      { [URL_KEY]: 'https://abc.supabase.co', [KEY_KEY]: PUBLISHABLE },
      { storage, fetch: fetchImpl as unknown as typeof fetch, autoRefreshToken: false },
    );

    const [, , options] = lastCall();
    expect(options.auth.storage).toBe(storage);
    expect(options.auth.autoRefreshToken).toBe(false);
    expect(options.global).toEqual({ fetch: fetchImpl });
  });
});

describe('getSupabase', () => {
  const original = { url: process.env[URL_KEY], key: process.env[KEY_KEY] };

  beforeEach(() => {
    mockCreateClient.mockClear();
    resetEnvCache();
    resetSupabase();
  });

  afterAll(() => {
    for (const [name, value] of [
      [URL_KEY, original.url],
      [KEY_KEY, original.key],
    ] as const) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    resetEnvCache();
    resetSupabase();
  });

  it('no crea nada al importar el módulo ni exige el entorno hasta que se pide', () => {
    delete process.env[URL_KEY];
    delete process.env[KEY_KEY];
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(() => getSupabase()).toThrow(/Configuración de entorno no válida/u);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('crea el cliente una sola vez con el entorno validado', () => {
    process.env[URL_KEY] = 'https://abc.supabase.co';
    process.env[KEY_KEY] = PUBLISHABLE;

    const first = getSupabase();
    const second = getSupabase();

    expect(second).toBe(first);
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
    expect(lastCall()[0]).toBe('https://abc.supabase.co');
    expect(lastCall()[1]).toBe(PUBLISHABLE);
  });

  it('no arranca con una clave secreta', () => {
    process.env[URL_KEY] = 'https://abc.supabase.co';
    process.env[KEY_KEY] = 'sb_secret_ZyXwVuTsRqPoNmLkJiHgFe';
    expect(() => getSupabase()).toThrow(/SECRETA/u);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('resetSupabase permite crear uno nuevo', () => {
    process.env[URL_KEY] = 'https://abc.supabase.co';
    process.env[KEY_KEY] = PUBLISHABLE;
    getSupabase();
    resetSupabase();
    getSupabase();
    expect(mockCreateClient).toHaveBeenCalledTimes(2);
  });
});
