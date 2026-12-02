export { registerAuthAutoRefresh } from './auto-refresh';
export {
  AUTH_STORAGE_KEY,
  createSupabaseClient,
  getSupabase,
  resetSupabase,
  type AppSupabaseClient,
  type CreateClientOptions,
} from './client';
export type { Database } from './database.types';
export { secureSessionStorage, type SessionStorage } from './secure-session-storage';
