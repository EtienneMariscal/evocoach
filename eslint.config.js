const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierConfig = require('eslint-config-prettier/flat');
const i18next = require('eslint-plugin-i18next');
const globals = require('globals');

/**
 * ADR 0099: lo que se toca y lo que se lee sale de `@/ui/primitives`, que ya trae el nombre, el rol, los 48 dp y cuánto crece la letra. La revisión de
 * accesibilidad del emulador lo mira pantalla a pantalla; esto lo dice antes, al escribirlo.
 */
const USE_PRIMITIVES = {
  name: 'react-native',
  importNames: [
    'Button',
    'Pressable',
    'Switch',
    'Text',
    'TextInput',
    'TouchableHighlight',
    'TouchableOpacity',
    'TouchableWithoutFeedback',
  ],
  message: 'Usa las primitivas de @/ui/primitives, que ya son accesibles (ADR 0099).',
};

module.exports = defineConfig([
  globalIgnores([
    'dist/*',
    '.expo/*',
    'node_modules/*',
    'android/*',
    'ios/*',
    'coverage/*',
    // Copias de trabajo (git worktree) de las sesiones de Claude, dentro del propio repositorio.
    '.claude/**',
    // El `index.ts` de cada Edge Function es código Deno: queda fuera del tsconfig de la app, así que ESLint (con type info) no
    // puede leerlo. La lógica de cada función y sus pruebas sí se lintan (ADR 0060).
    'supabase/functions/*/index.ts',
    // Su prueba, también de Deno (`deno test`, ADR 0081): la revisa `deno lint` en el CI.
    'supabase/functions/*/index_test.ts',
    // Landing de Astro (ADR 0019): su propio tsconfig y herramientas; el CI `web-check` la comprueba.
    'web/**',
    // Generado por `npm run db:types`: no se edita ni se revisa a mano.
    'src/core/supabase/database.types.ts',
  ]),
  expoConfig,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: __dirname },
    },
    rules: {
      // Reglas de CLAUDE.md: sin console (usar el logger), sin any, sin @ts-ignore.
      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-expect-error': 'allow-with-description',
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
          minimumDescriptionLength: 10,
        },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      // Imprescindibles en codigo asincrono (outbox, sincronizacion, repositorios).
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Ningun texto visible en JSX sin pasar por i18n (las pruebas pintan datos de ejemplo que no ve ningun usuario).
    files: ['src/**/*.tsx'],
    ignores: ['**/__tests__/**', '**/*.test.tsx'],
    plugins: { i18next },
    rules: {
      'i18next/no-literal-string': ['error', { mode: 'jsx-text-only' }],
    },
  },
  {
    files: ['src/features/**/*.tsx', 'src/app/**/*.tsx'],
    ignores: ['**/__tests__/**'],
    rules: { 'no-restricted-imports': ['error', { paths: [USE_PRIMITIVES] }] },
  },
  {
    // ADR 0095: «cargando» y «ha fallado» se dicen SIEMPRE con `ReadStatus`/`QueryStatus` (`@/features/feedback`), que llevan el texto,
    // el código del error y un «Reintentar» que funciona también sin red. Un indicador suelto es una pantalla que se salta esa regla.
    files: ['src/features/**/*.tsx', 'src/app/**/*.tsx'],
    ignores: [
      '**/__tests__/**',
      // La pieza común, la pantalla de arranque (aún no hay zona) y el marco de una foto (su hueco es la imagen).
      'src/features/feedback/ui/ReadStatus.tsx',
      'src/features/navigation/ui/AccessAnchor.tsx',
      'src/features/photos/ui/PhotoFrame.tsx',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            // Esta regla sustituye a la de arriba en vez de sumarse: se repite lo que prohíbe.
            USE_PRIMITIVES,
            {
              name: 'react-native',
              importNames: ['ActivityIndicator'],
              message:
                'La carga y el fallo de una lectura se enseñan con QueryStatus o ReadStatus de @/features/feedback (ADR 0095).',
            },
          ],
        },
      ],
    },
  },
  {
    // Regla 7 de CLAUDE.md: ningún estilo escribe colores, espaciados, radios ni tamaños de letra literales. Todo sale de los
    // tokens de `src/ui/theme` (plan §16), que es el único sitio donde se pueden escribir (y sus pruebas).
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/ui/theme/**', '**/__tests__/**', '**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]',
          message: 'Sin colores literales: usa un token semántico (`theme.color.…`, src/ui/theme).',
        },
        {
          selector: 'Literal[value=/^(rgb|rgba|hsl|hsla|hwb)\\(/i]',
          message: 'Sin colores literales: usa un token semántico (`theme.color.…`, src/ui/theme).',
        },
        {
          selector:
            'Property[key.name=/^(margin|padding)(Top|Bottom|Left|Right|Horizontal|Vertical|Start|End)?$|^(gap|rowGap|columnGap|top|bottom|left|right|start|end|borderRadius|border(Top|Bottom)(Left|Right|Start|End)Radius|borderWidth|fontSize|lineHeight|letterSpacing)$/][value.type="Literal"][value.value=type(number)][value.value!=0]',
          message:
            'Sin espaciados, radios ni tamaños de letra literales: usa `theme.space`, `theme.radius` o `theme.typography` (src/ui/theme).',
        },
        {
          selector:
            'Property[key.name=/^(margin|padding)(Top|Bottom|Left|Right|Horizontal|Vertical|Start|End)?$|^(gap|rowGap|columnGap|top|bottom|left|right|start|end|borderRadius|border(Top|Bottom)(Left|Right|Start|End)Radius|borderWidth|fontSize|lineHeight|letterSpacing)$/] > UnaryExpression[operator="-"] > Literal[value=type(number)]',
          message:
            'Sin espaciados, radios ni tamaños de letra literales: usa `theme.space`, `theme.radius` o `theme.typography` (src/ui/theme).',
        },
        {
          // ADR 0095. Va en esta lista porque ESLint no suma dos `no-restricted-syntax`: la última sustituye a la anterior.
          selector:
            'CallExpression[arguments.length=0]:matches([callee.name="refetch"], [callee.property.name="refetch"])',
          message:
            'Un `refetch()` a secas no hace nada con la lectura en pausa: usa `useRetryRead` (@/core/query) o `usePullToRefresh` (@/features/feedback).',
        },
      ],
    },
  },
  {
    // El destino de consola del `logger` (solo con `__DEV__`) es el único sitio donde se escribe en la consola (ADR 0021).
    files: ['src/core/logging/console-sink.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['*.config.js', '*.config.cjs', '.dependency-cruiser.cjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.test.{ts,tsx}', '**/__tests__/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.jest },
  },
  prettierConfig,
]);
