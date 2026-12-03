/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // FlashList mide sus filas con el diseño nativo, que Jest no tiene: su ayuda de pruebas fija tamaños para que pinte filas.
  setupFiles: ['@shopify/flash-list/jestSetup'],
  // El `dist` de FlashList es ESM: se transforma como el resto de paquetes de React Native (lista de jest-expo + FlashList).
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|@shopify/flash-list))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  // Mismos alias que tsconfig.json (el mas especifico primero).
  moduleNameMapper: {
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@contracts/(.*)$': '<rootDir>/shared/contracts/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  // supabase/ (la de la raíz, no `src/core/supabase`) lleva tests de Deno (`deno test`) y pgTAP: Jest no los ejecuta. `.claude/`
  // guarda copias de trabajo de las sesiones de Claude, que tienen su propio árbol de pruebas. `web/` es la landing de Astro
  // (ADR 0019): otro proyecto, con su propio `node_modules` que Jest no debe rastrear.
  modulePathIgnorePatterns: ['<rootDir>/.claude/', '<rootDir>/web/'],
  testPathIgnorePatterns: [
    '/node_modules/',
    '/android/',
    '/ios/',
    '/e2e/',
    '<rootDir>/supabase/',
    '<rootDir>/.claude/',
    '<rootDir>/web/',
  ],
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/app/**',
    '!**/*.d.ts',
    '!**/__tests__/**',
    '!**/testing/**',
  ],
  // Umbrales (>= 90 % en domain/ y core/offline, ver plan 9.1): se añaden con T4.1 y T6.1,
  // cuando existan esas carpetas (Jest falla si un umbral no encuentra ficheros).
};
