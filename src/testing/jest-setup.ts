/**
 * Se ejecuta antes de cada fichero de pruebas (`setupFilesAfterEnv`). `@/core/offline/runtime` monta la sincronización con los
 * módulos nativos (SQLite cifrado, red, estado de la app), que Jest no tiene: se sustituye por una sesión que NUNCA llega a
 * arrancar, así que `SyncHost` (en la zona del cliente) no hace nada y las escrituras sin sesión fallan con `local_storage`.
 * Las pruebas de `runtime.ts` lo restauran con `jest.unmock`, y las que necesitan una sesión la simulan ellas.
 */
jest.mock('@/core/offline/runtime', () => ({
  startAppSyncSession: jest.fn(() => new Promise(() => undefined)),
  startRuntimeSyncSession: jest.fn(() => new Promise(() => undefined)),
  createRuntimeTriggerSources: jest.fn(),
  supabaseRpcClient: {},
}));
