import * as SecureStore from 'expo-secure-store';

import { createSupabaseClient, type AppSupabaseClient } from '../client';
import { secureSessionStorage } from '../secure-session-storage';
import type { FakeSecureStore } from '../testing/fake-secure-store';

jest.mock('expo-secure-store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock se eleva sobre los import
  const { createFakeSecureStore } = require('../testing/fake-secure-store');
  return createFakeSecureStore();
});

const fake = SecureStore as unknown as FakeSecureStore;

const ENV = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_AbCdEfGhIjKlMnOpQrStUv',
};
/** supabase-js guarda la sesión bajo `sb-<primer trozo del host>-auth-token`. */
const STORAGE_KEY = 'sb-abc-auth-token';
const USER_ID = '2f0c1a64-0000-4000-8000-000000000001';

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const fakeJwt = (expiresAt: number, tag: string) =>
  `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    sub: USER_ID,
    role: 'authenticated',
    exp: expiresAt,
    session_id: tag,
  })}.firma`;

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** El cuerpo que devuelve GoTrue al iniciar sesión o renovar. La sesión ocupa varios KB, como una real. */
function sessionBody(expiresAt: number, tag: string) {
  return {
    access_token: fakeJwt(expiresAt, tag),
    token_type: 'bearer',
    expires_in: expiresAt - nowSeconds(),
    expires_at: expiresAt,
    refresh_token: `refresh-${tag}`,
    user: {
      id: USER_ID,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'ana@example.com',
      app_metadata: {},
      user_metadata: { relleno: 'x'.repeat(2500) },
      created_at: '2026-12-01T10:00:00.000Z',
    },
  };
}

type Handler = (url: string, init: RequestInit | undefined) => { status: number; body?: unknown };

function fakeFetch(handler: Handler) {
  return jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const { status, body } = handler(String(input), init);
    return Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
}

const noNetwork = () =>
  fakeFetch(() => {
    throw new Error('no debería haber red');
  });

const clients: AppSupabaseClient[] = [];
function newClient(fetchImpl: ReturnType<typeof fakeFetch>) {
  const client = createSupabaseClient(ENV, {
    fetch: fetchImpl as unknown as typeof fetch,
    autoRefreshToken: false,
  });
  clients.push(client);
  return client;
}

beforeEach(() => {
  fake.reset();
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.auth.stopAutoRefresh()));
});

async function signIn(client: AppSupabaseClient) {
  const result = await client.auth.signInWithPassword({
    email: 'ana@example.com',
    password: 'una-contraseña-de-prueba',
  });
  expect(result.error).toBeNull();
  return result.data.session;
}

describe('cliente de Supabase con la sesión cifrada', () => {
  it('habla con la URL del entorno y manda la clave pública', async () => {
    const fetchImpl = fakeFetch(() => ({
      status: 200,
      body: sessionBody(nowSeconds() + 3600, 'uno'),
    }));
    await signIn(newClient(fetchImpl));

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://abc.supabase.co/auth/v1/token?grant_type=password');
    expect(new Headers(init?.headers).get('apikey')).toBe(ENV.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  });

  it('la sesión sobrevive a reiniciar la app', async () => {
    const expiresAt = nowSeconds() + 3600;
    const first = newClient(
      fakeFetch(() => ({ status: 200, body: sessionBody(expiresAt, 'uno') })),
    );
    const session = await signIn(first);
    expect(session?.user.id).toBe(USER_ID);

    // La sesión está en SecureStore, partida en trozos de a lo sumo 1000 caracteres.
    expect(fake.entries.has(`${STORAGE_KEY}.n`)).toBe(true);
    expect(fake.entries.size).toBeGreaterThan(2);
    for (const stored of fake.entries.values()) {
      expect(stored.length).toBeLessThanOrEqual(1000);
    }

    // «Reiniciar»: otro cliente nuevo, sin memoria compartida, solo con el mismo SecureStore y sin red.
    const offline = noNetwork();
    const restarted = newClient(offline);
    const restored = await restarted.auth.getSession();

    expect(restored.error).toBeNull();
    expect(restored.data.session?.user.id).toBe(USER_ID);
    expect(restored.data.session?.access_token).toBe(session?.access_token);
    expect(restored.data.session?.refresh_token).toBe('refresh-uno');
    expect(offline).not.toHaveBeenCalled();
  });

  it('renueva al arrancar una sesión caducada y guarda la nueva', async () => {
    // Una sesión que caducó hace una hora, guardada por una ejecución anterior de la app.
    const old = sessionBody(nowSeconds() - 3600, 'viejo');
    await secureSessionStorage.setItem(STORAGE_KEY, JSON.stringify(old));

    const fetchImpl = fakeFetch(() => ({
      status: 200,
      body: sessionBody(nowSeconds() + 3600, 'nuevo'),
    }));
    const restored = await newClient(fetchImpl).auth.getSession();

    expect(restored.data.session?.refresh_token).toBe('refresh-nuevo');
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://abc.supabase.co/auth/v1/token?grant_type=refresh_token');
    expect(JSON.parse(String(init?.body))).toEqual({ refresh_token: 'refresh-viejo' });

    const persisted = await secureSessionStorage.getItem(STORAGE_KEY);
    expect(persisted).toContain('refresh-nuevo');
    expect(persisted).not.toContain('refresh-viejo');
  });

  it('sin sesión guardada, getSession no encuentra ninguna', async () => {
    const offline = noNetwork();
    const result = await newClient(offline).auth.getSession();
    expect(result.data.session).toBeNull();
    expect(offline).not.toHaveBeenCalled();
  });

  it('cerrar sesión borra todo lo guardado', async () => {
    const fetchImpl = fakeFetch((url) =>
      url.includes('/logout')
        ? { status: 204 }
        : { status: 200, body: sessionBody(nowSeconds() + 3600, 'uno') },
    );
    const client = newClient(fetchImpl);
    await signIn(client);
    expect(fake.entries.size).toBeGreaterThan(0);

    await client.auth.signOut();

    expect(fake.entries.size).toBe(0);
    const offline = noNetwork();
    const afterRestart = await newClient(offline).auth.getSession();
    expect(afterRestart.data.session).toBeNull();
  });

  it('una sesión corrupta en SecureStore se descarta en vez de romper el arranque', async () => {
    await secureSessionStorage.setItem(STORAGE_KEY, '{esto no es json');
    const result = await newClient(noNetwork()).auth.getSession();
    expect(result.data.session).toBeNull();
  });
});
