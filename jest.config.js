const expoPreset = require('jest-expo/jest-preset');

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Las pruebas de pantalla montan la app entera (`renderApp`) y la primera de cada fichero paga la carga de todas las rutas: con varios
  // procesos a la vez (el CI, o el equipo cargado) pasaba de los 5 s por defecto sin que nada fallara. Una prueba colgada sigue fallando.
  testTimeout: 15000,
  // FlashList mide sus filas con el diseño nativo, que Jest no tiene: su ayuda de pruebas fija tamaños para que pinte filas.
  setupFiles: ['@shopify/flash-list/jestSetup'],
  // El runtime de sincronización necesita módulos nativos: en Jest se sustituye (ver el fichero) para toda la suite.
  setupFilesAfterEnv: ['<rootDir>/src/testing/jest-setup.ts'],
  // El `dist` de FlashList es ESM: se transforma como el resto de paquetes de React Native. Se parte de la lista de jest-expo (no
  // se copia) y se le añade el paquete: si el formato de esa lista cambiara, la sustitución no encontraría nada y la prueba lo diría.
  transformIgnorePatterns: expoPreset.transformIgnorePatterns.map((pattern) =>
    pattern.replace('(?!(', '(?!(@shopify/flash-list|'),
  ),
  // Mismos alias que tsconfig.json (el mas especifico primero).
  moduleNameMapper: {
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@contracts/(.*)$': '<rootDir>/shared/contracts/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  // supabase/ (la de la raíz, no `src/core/supabase`) lleva pgTAP (SQL) y el código de las Edge Functions (Deno): Jest solo ejecuta
  // las pruebas de la lógica de cada función (`supabase/functions/<función>/__tests__/`, ADR 0060), que no usa nada de Deno: lo que
  // sí lo usa es el `index.ts` de cada función, que solo conecta esa lógica. `.claude/`
  // guarda copias de trabajo de las sesiones de Claude, que tienen su propio árbol de pruebas. `web/` es la landing de Astro
  // (ADR 0019): otro proyecto, con su propio `node_modules` que Jest no debe rastrear.
  modulePathIgnorePatterns: ['<rootDir>/.claude/', '<rootDir>/web/'],
  testPathIgnorePatterns: [
    '/node_modules/',
    '/android/',
    '/ios/',
    '/e2e/',
    '<rootDir>/supabase/(?!functions/[^/]+/__tests__/)',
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
  // Umbrales (>= 90 % en domain/ y core/offline, ver plan 9.1). `core/offline` ya lo tiene (T6.1); falta el de los `domain/` de
  // las features. Jest falla si un umbral no encuentra ficheros: se añade cuando existan.
  coverageThreshold: {
    './src/core/offline/': { statements: 90, branches: 90, functions: 90, lines: 90 },
  },
};
