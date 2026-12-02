import 'react-native-url-polyfill/auto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { getEnv, type Env } from '../config';
import type { Database } from './database.types';
import { secureSessionStorage, type SessionStorage } from './secure-session-storage';

/**
 * Clave bajo la que se guarda la sesión en el almacenamiento cifrado. Se fija en vez de dejar la que deriva `supabase-js` del
 * host, para que quien necesite leer la sesión guardada (el arranque, sin esperar a la red) la conozca por su nombre.
 */
export const AUTH_STORAGE_KEY = 'evocoach-auth';

/** El cliente de la app: tipado con el esquema generado (`npm run db:types`). */
export type AppSupabaseClient = SupabaseClient<Database>;

export type CreateClientOptions = {
  /** Dónde se guarda la sesión. Por defecto, SecureStore cifrado (`secureSessionStorage`). */
  storage?: SessionStorage;
  /** Solo para pruebas: sustituye a `fetch`. */
  fetch?: typeof fetch;
  /** `false` en las pruebas para que no queden temporizadores abiertos. */
  autoRefreshToken?: boolean;
};

/**
 * Crea un cliente de Supabase con la clave PÚBLICA (la seguridad es la RLS, no el secreto de esta clave). La sesión se
 * guarda cifrada y se renueva sola; `detectSessionInUrl` va desactivado porque en una app nativa no hay URL de navegador.
 * Los enlaces (invitaciones, recuperar contraseña) se tratan en su propia pantalla.
 */
export function createSupabaseClient(
  env: Pick<Env, 'EXPO_PUBLIC_SUPABASE_URL' | 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'>,
  options: CreateClientOptions = {},
): AppSupabaseClient {
  return createClient<Database>(
    env.EXPO_PUBLIC_SUPABASE_URL,
    env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        storageKey: AUTH_STORAGE_KEY,
        storage: options.storage ?? secureSessionStorage,
        autoRefreshToken: options.autoRefreshToken ?? true,
        persistSession: true,
        detectSessionInUrl: false,
      },
      global: options.fetch !== undefined ? { fetch: options.fetch } : {},
    },
  );
}

let instance: AppSupabaseClient | undefined;

/**
 * El cliente único de la app, creado la primera vez que se pide (así importar este módulo no exige el entorno y las pruebas
 * no necesitan variables). Los repositorios lo piden aquí; ninguna pantalla lo toca directamente.
 */
export function getSupabase(): AppSupabaseClient {
  instance ??= createSupabaseClient(getEnv());
  return instance;
}

/** Solo para pruebas. */
export function resetSupabase(): void {
  instance = undefined;
}
