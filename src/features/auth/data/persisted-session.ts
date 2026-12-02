import { z } from 'zod';

import { AUTH_STORAGE_KEY, secureSessionStorage, type SessionStorage } from '@/core/supabase';

import type { AuthSessionLike } from '../domain/session-state';

/**
 * Lo que tiene que haber en la sesión guardada para que `supabase-js` la dé por válida (tokens y caducidad) más el usuario.
 * Solo se lee quién es; los tokens no se copian a ningún sitio.
 */
const persistedSessionSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_at: z.number(),
  user: z.object({ id: z.string().min(1), email: z.string().nullish() }),
});

/**
 * La sesión guardada en el almacenamiento cifrado, leída SIN red. Es el estado inicial del arranque: pedírsela a
 * `supabase-js` (`getSession`) renueva el token si caducó, y sin conexión eso reintenta hasta ~30 s con la pantalla de carga
 * puesta. Con esto la app abre al instante, también sin red y con el token caducado; si la sesión ya no vale (renovación
 * rechazada), Supabase avisa después con un cierre de sesión. Algo ilegible o incompleto cuenta como «sin sesión».
 */
export async function readPersistedSession(
  storage: Pick<SessionStorage, 'getItem'> = secureSessionStorage,
): Promise<AuthSessionLike | null> {
  try {
    const raw = await storage.getItem(AUTH_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    const parsed = persistedSessionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? { user: parsed.data.user } : null;
  } catch {
    return null;
  }
}
