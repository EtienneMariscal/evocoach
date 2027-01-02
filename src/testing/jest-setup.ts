/**
 * Se ejecuta antes de cada fichero de pruebas (`setupFilesAfterEnv`). `@/core/offline/runtime` monta la sincronización con los
 * módulos nativos (SQLite cifrado, red, estado de la app), que Jest no tiene: se sustituye por una sesión que NUNCA llega a
 * arrancar, así que `SyncHost` (en la zona del cliente) no hace nada y las escrituras sin sesión fallan con `local_storage`.
 * Las pruebas de `runtime.ts` lo restauran con `jest.unmock`, y las que necesitan una sesión la simulan ellas.
 */
import type { AppError as AppErrorClass } from '@/core/errors';
import type * as ScreenCaptureFake from '@/testing/screen-capture';

jest.mock('@/core/offline/runtime', () => ({
  startAppSyncSession: jest.fn(() => new Promise(() => undefined)),
  startRuntimeSyncSession: jest.fn(() => new Promise(() => undefined)),
  createRuntimeTriggerSources: jest.fn(),
  supabaseRpcClient: {},
  // La caché persistida (T6.7) tampoco existe en Jest: sin almacén, el anfitrión de la caché no restaura ni guarda nada.
  openQueryCacheStore: jest.fn(() =>
    Promise.reject(new Error('query cache store: not available in Jest')),
  ),
  deleteQueryCacheStore: jest.fn(() => Promise.resolve()),
  // Barrido de ficheros huérfanos y borrado de la cola al cerrar sesión (T6.10): sin ficheros en Jest, no hay nada que barrar ni borrar.
  sweepOrphanedLocalData: jest.fn(() => Promise.resolve({ deleted: 0, kept: 0, failed: 0 })),
  discardLocalQueue: jest.fn(() => Promise.resolve()),
}));

/**
 * El prefetch del snapshot (T6.8) mira la cola antes de pedir (`mayHavePendingSyncWrites`), que espera hasta 5 s a la sesión de
 * sincronización: aquí nunca arranca (arriba), así que se respondería con un temporizador pendiente en cada montaje de la zona del
 * cliente. En Jest ante la duda hay algo pendiente, y al instante. Las pruebas de `sync-writer` importan su módulo directamente.
 */
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<object>('@/core/offline'),
  mayHavePendingSyncWrites: jest.fn(() => Promise.resolve(true)),
}));

/**
 * El prefetch del snapshot (T6.8) lo monta `SyncHost` y llama a Supabase. En Jest no hay servidor: el repositorio responde enseguida
 * «sin red» (lo que haría un móvil en modo avión), así que nada espera a la sesión de sincronización ni toca la caché de las pruebas.
 * Las pruebas del repositorio lo restauran con `jest.unmock`, y las del prefetch lo sustituyen por el suyo.
 */
jest.mock('@/features/sync/data/snapshot-repository', () => {
  const { AppError } = jest.requireActual<{ AppError: typeof AppErrorClass }>('@/core/errors');
  return {
    snapshotRepository: { get: jest.fn(() => Promise.reject(new AppError('network'))) },
  };
});

/**
 * El panel del profesional (T8.3) lo lee la pestaña Panel, la primera de su zona: casi toda prueba que monta esa zona la abre, y los
 * ajustes del profesional (T8.4) leen el umbral de inactividad. En Jest no hay servidor, así que el repositorio responde «sin clientes»
 * y un umbral de 3 días, el valor por defecto de la base. Son funciones simples, no `jest.fn`: `restoreAllMocks` no las toca. Las
 * pruebas del repositorio lo restauran con `jest.unmock`, y las del panel y las del umbral lo sustituyen por el suyo.
 */
/** El bloqueo de capturas (T9.12): el módulo nativo solo anota quién lo tiene pedido (`captureBlocks`); el adaptador es el real. */
jest.mock(
  'expo-screen-capture',
  () => jest.requireActual<typeof ScreenCaptureFake>('@/testing/screen-capture').fakeScreenCapture,
);
/**
 * El adaptador de los avisos del dispositivo (T8.5): importa `expo-notifications`, que al cargarse registra cosas del sistema, así que
 * ninguna prueba lo carga de verdad. Por defecto el permiso está sin preguntar (nada se registra) y no hay token; las pruebas de la
 * feature lo sustituyen por el suyo y las del propio adaptador lo restauran con `jest.unmock`.
 */
jest.mock('@/core/notifications/push-device', () => ({
  PUSH_CHANNEL_ID: 'default',
  getPushPermission: () => Promise.resolve('undetermined'),
  requestPushPermission: () => Promise.resolve('undetermined'),
  getPushDevice: () => Promise.reject(new Error('push device not available in tests')),
  openNotificationSettings: () => Promise.resolve(),
}));
/**
 * Las preferencias de aviso (T8.9): los ajustes de las dos zonas las leen al abrirse. Por defecto no hay ninguna guardada (todo activado) y
 * guardar devuelve lo enviado; las pruebas del repositorio lo restauran con `jest.unmock` y las de la tarjeta lo sustituyen por el suyo.
 */
jest.mock('@/features/notifications/data/notification-preferences-repository', () => ({
  notificationPreferencesRepository: {
    read: () => Promise.resolve([]),
    save: (_userId: string, rows: unknown) => Promise.resolve(rows),
  },
}));
/**
 * Los recordatorios locales (T8.10): el otro adaptador que importa `expo-notifications`, y su repositorio, que la zona del cliente lee al
 * abrirse. Por defecto no hay ninguno; las pruebas de cada pieza la restauran con `jest.unmock` o ponen la suya.
 */
jest.mock('@/core/notifications/reminder-device', () => ({
  replaceDeviceReminders: () => Promise.resolve(),
  clearDeviceReminders: () => Promise.resolve(),
}));
/** El aviso pulsado (T8.11), que las dos zonas miran al abrirse: el tercer adaptador de `expo-notifications`. Por defecto, ninguno. */
jest.mock('@/core/notifications/notification-tap', () => ({
  useNotificationTap: () => null,
  clearNotificationTap: () => undefined,
}));
jest.mock('@/features/reminders/data/reminders-repository', () => ({
  remindersRepository: {
    list: () => Promise.resolve([]),
    checkinWeekday: () => Promise.resolve(null),
  },
}));
/**
 * Los consentimientos (T9.2): los leen la pantalla de privacidad y las cuatro rutas del cliente que necesitan el permiso de los datos de salud.
 * Por defecto no hay ninguno (nada retirado); las pruebas del repositorio lo restauran con `jest.unmock` y las de la pantalla ponen el suyo.
 */
jest.mock('@/features/privacy/data/consents-repository', () => ({
  consentsRepository: {
    current: () => Promise.resolve([]),
    record: () => Promise.reject(new Error('consents repository: not available in tests')),
  },
}));
/** El registro de accesos (T9.7): el profesional anota al abrir la ficha, el seguimiento y un check-in. Por defecto no hay ninguno y anotar no hace nada. */
jest.mock('@/features/access/data/access-repository', () => ({
  accessRepository: { list: () => Promise.resolve([]), log: () => Promise.resolve() },
}));
/** La copia de los datos (T9.6), que la pantalla de privacidad y la de la cuenta en pausa miran al abrirse. Por defecto no hay ninguna lista. */
jest.mock('@/features/privacy/data/data-export-repository', () => ({
  dataExportRepository: {
    ready: () => Promise.resolve(null),
    prepare: () => Promise.reject(new Error('data export repository: not available in tests')),
    downloadUrl: () => Promise.reject(new Error('data export repository: not available in tests')),
  },
}));
jest.mock('@/features/dashboard/data/dashboard-repository', () => ({
  dashboardRepository: {
    read: () => Promise.resolve([]),
    readThreshold: () => Promise.resolve(3),
    saveThreshold: (_userId: string, days: number) => Promise.resolve(days),
  },
}));
/** Los avisos para todas las cuentas (ADR 0115), que «Hoy» y el panel leen al abrirse. Por defecto no hay ninguno; sus pruebas ponen los suyos. */
jest.mock('@/features/announcements/data/announcements-repository', () => ({
  announcementsRepository: {
    unread: () => Promise.resolve([]),
    markRead: () => Promise.reject(new Error('announcements repository: not available in tests')),
  },
}));
/**
 * El check-in por responder (T7.9), que «Hoy» enseña desde el ADR 0107. Por defecto no hay ninguno; las pruebas del repositorio lo restauran con
 * `jest.unmock` y las del check-in ponen el suyo.
 */
jest.mock('@/features/checkins/data/client-checkin-repository', () => ({
  clientCheckinRepository: {
    pending: () => Promise.resolve(null),
    submit: () => Promise.reject(new Error('client checkin repository: not available in tests')),
  },
}));
