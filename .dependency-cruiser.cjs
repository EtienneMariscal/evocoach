/**
 * Reglas de arquitectura (ver CLAUDE.md y el plan, seccion 3.3).
 * Capas por feature: domain (puro) -> data (repositorios) -> hooks (TanStack Query) -> ui.
 * Se ejecuta con `npm run deps`.
 */
const NPM_FRAMEWORKS =
  '^node_modules/(react|react-dom|react-native|expo|expo-[^/]+|@expo|@supabase|@sentry|@tanstack|zustand|i18next|react-i18next)(/|$)';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Las dependencias circulares dificultan los tests y los cambios.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      comment:
        'Todo import debe resolverse. Se exceptúa web/: sus dependencias (astro…) solo se instalan en web/, no en el job del CI de la app.',
      from: { pathNot: '^web/' },
      to: { couldNotResolve: true },
    },
    {
      name: 'web-isolated',
      severity: 'error',
      comment:
        'web/ (la landing de Astro, ADR 0019) es independiente de la app: no importa src/, shared/, supabase/ ni nada del resto del repo.',
      from: { path: '^web/' },
      to: { path: '^(src|shared|supabase|scripts|assets|docs|__tests__)/' },
    },
    {
      name: 'app-ignores-web',
      severity: 'error',
      comment: 'La app y los contratos no importan nada de web/ (ADR 0019).',
      from: { path: '^(src|shared)/' },
      to: { path: '^web/' },
    },
    {
      name: 'domain-is-pure',
      severity: 'error',
      comment:
        'domain/ es TypeScript puro: sin React, React Native, Expo, Supabase, TanStack, Zustand ni i18n.',
      from: { path: '^src/features/[^/]+/domain/' },
      to: { path: NPM_FRAMEWORKS },
    },
    {
      name: 'domain-no-infra',
      severity: 'error',
      comment:
        'domain/ solo puede importar domain/ y las partes puras de core (core/utils y core/errors).',
      from: { path: '^src/features/[^/]+/domain/' },
      to: {
        path: [
          '^src/core/(?!(utils|errors)/)',
          '^src/(ui|app)/',
          '^src/features/[^/]+/(data|hooks|ui)/',
        ],
      },
    },
    {
      name: 'core-errors-pure',
      severity: 'error',
      comment:
        'core/errors es TypeScript puro y no importa nada fuera de sí mismo: así lo pueden usar domain/, los repositorios y la UI (ADR 0018).',
      from: { path: '^src/core/errors/' },
      to: { pathNot: '^src/core/errors/' },
    },
    {
      name: 'offline-domain-pure',
      severity: 'error',
      comment:
        'core/offline/domain es la máquina de estados de la outbox (ADR 0002): TypeScript puro, sin React, Expo (SQLite, red), Supabase ni TanStack, y solo importa core/errors. Así se prueba sin módulos nativos y sus tiempos y su azar entran por parámetro.',
      from: { path: '^src/core/offline/domain/' },
      to: { path: [NPM_FRAMEWORKS, '^src/(?!core/(offline/domain|errors)/)'] },
    },
    {
      name: 'offline-native-only-here',
      severity: 'error',
      comment:
        'En core/offline solo native.ts importa los módulos nativos (expo-sqlite, expo-secure-store, expo-crypto): el resto recibe lo que necesita por parámetro y se prueba en Jest con SQLite simulado (ADR 0002, ADR 0009).',
      from: { path: '^src/core/offline/', pathNot: '^src/core/offline/native\.ts$' },
      to: { path: '^node_modules/(expo-sqlite|expo-secure-store|expo-crypto)(/|$)' },
    },
    {
      name: 'sentry-only-in-logging-adapter',
      severity: 'error',
      comment:
        'El SDK de Sentry (módulo nativo) solo lo importa el adaptador de core/logging/sentry. El resto de la app registra con el `logger`, que filtra los campos y no conoce a Sentry (ADR 0021).',
      from: { pathNot: '^src/core/logging/sentry/' },
      to: { path: '^node_modules/@sentry/' },
    },
    {
      name: 'notifications-native-only-here',
      severity: 'error',
      comment:
        'expo-notifications (módulo nativo que registra cosas del sistema al importarse) solo lo importan los adaptadores de core/notifications: push-device.ts (permiso y token, ADR 0074), reminder-device.ts (recordatorios locales, ADR 0079) y notification-tap.ts (el aviso pulsado, ADR 0080). El resto de la app los usa por su API y se prueba sin el módulo.',
      from: { pathNot: '^src/core/notifications/((push|reminder)-device|notification-tap)\\.ts$' },
      to: { path: '^node_modules/expo-notifications(/|$)' },
    },
    {
      name: 'screen-capture-native-only-here',
      severity: 'error',
      comment:
        'expo-screen-capture solo lo importa core/media/screen-capture.ts: su propio hook quita el bloqueo de quien use la misma clave y deja al descubierto la animación de salida (ADR 0087).',
      from: { pathNot: '^src/core/media/screen-capture\\.ts$' },
      to: { path: '^node_modules/expo-screen-capture(/|$)' },
    },
    {
      name: 'logging-core-pure',
      severity: 'error',
      comment:
        'El logger, la redacción y sus destinos de consola no importan Sentry ni nada de la app salvo core/errors y core/config: así se prueban sin módulos nativos (ADR 0021).',
      from: {
        path: '^src/core/logging/[^/]+\\.ts$',
        pathNot: '^src/core/logging/monitoring\\.ts$',
      },
      to: {
        path: '^src/',
        pathNot: ['^src/core/logging/', '^src/core/errors/'],
      },
    },
    {
      name: 'data-no-ui',
      severity: 'error',
      comment: 'data/ (repositorios) no conoce hooks ni UI.',
      from: { path: '^src/features/[^/]+/data/' },
      to: { path: ['^src/features/[^/]+/(hooks|ui)/', '^src/(ui|app)/'] },
    },
    {
      name: 'hooks-no-ui',
      severity: 'error',
      comment: 'hooks/ no conoce la UI.',
      from: { path: '^src/features/[^/]+/hooks/' },
      to: { path: ['^src/features/[^/]+/ui/', '^src/(ui|app)/'] },
    },
    {
      name: 'ui-no-data',
      severity: 'error',
      comment: 'La UI de una feature accede a los datos solo a traves de hooks/.',
      from: { path: '^src/features/[^/]+/ui/' },
      to: { path: '^src/features/[^/]+/data/' },
    },
    {
      name: 'feature-isolation',
      severity: 'error',
      comment: 'Una feature solo puede usar otra a traves de su index.ts.',
      from: { path: '^src/features/([^/]+)/' },
      to: {
        path: '^src/features/([^/]+)/',
        pathNot: ['^src/features/$1/', '^src/features/[^/]+/index\\.tsx?$'],
      },
    },
    {
      name: 'core-no-features',
      severity: 'error',
      comment: 'core/ es infraestructura: no depende de features, ui ni rutas.',
      from: { path: '^src/core/' },
      to: { path: '^src/(features|ui|app)/' },
    },
    {
      name: 'design-system-isolated',
      severity: 'error',
      comment: 'src/ui (sistema de diseño) no depende de features, rutas ni infraestructura.',
      from: { path: '^src/ui/' },
      to: { path: ['^src/(features|app)/', '^src/core/(?!utils/)'] },
    },
    {
      name: 'contracts-are-pure',
      severity: 'error',
      comment:
        'shared/contracts lo importan la app y las Edge Functions (Deno): solo puede importar zod y otros contratos.',
      from: { path: '^shared/contracts/' },
      to: { pathNot: ['^shared/contracts/', '^node_modules/zod/'] },
    },
    {
      name: 'app-routes-are-thin',
      severity: 'error',
      comment: 'src/app solo importa el index.ts de cada feature.',
      from: { path: '^src/app/' },
      to: {
        path: '^src/features/[^/]+/',
        pathNot: '^src/features/[^/]+/index\\.tsx?$',
      },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '\\.(test|spec)\\.tsx?$|__tests__|__mocks__' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
  },
};
