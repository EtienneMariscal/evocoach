const { withGradleProperties, withMainActivity } = require('expo/config-plugins');

const DELAY_PROPERTY = 'EX_UPDATES_ANDROID_DELAY_LOAD_APP';

// Cada pareja: el texto de la plantilla de Expo y lo que queda en su lugar.
const EDITS = [
  ['import android.os.Build\n', 'import android.content.Intent\nimport android.os.Build\n'],
  [
    'class MainActivity : ReactActivity() {\n',
    `class MainActivity : ReactActivity() {
  // Si Android cerró la app, la reabre con el Intent antiguo y entrega el nuevo aquí: hay que guardarlo para que se lea (ADR 0090).
  override fun onNewIntent(intent: Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }

`,
  ],
  [
    '  override fun onCreate(savedInstanceState: Bundle?) {\n',
    `  override fun onCreate(savedInstanceState: Bundle?) {
    // Al reabrirla, el Intent antiguo ya se atendió: sin esto se repetiría su pantalla y taparía la del nuevo (ADR 0090).
    if (savedInstanceState != null) {
      setIntent(Intent(Intent.ACTION_MAIN))
    }
`,
  ],
];

/** Si la plantilla de Expo cambia, falla la build en vez de perder el arreglo en silencio. */
function patchMainActivity(source) {
  const code = source.replace(/\r\n/g, '\n');
  if (EDITS.every(([, after]) => code.includes(after))) {
    return code;
  }
  if (code.includes('fun onNewIntent') || code.includes('import android.content.Intent\n')) {
    throw new Error('with-relaunch-intent: MainActivity.kt ya trata los Intents (ADR 0090).');
  }
  return EDITS.reduce((result, [before, after]) => {
    if (result.split(before).length !== 2) {
      throw new Error(
        `with-relaunch-intent: MainActivity.kt no es el esperado (ADR 0090): ${before}`,
      );
    }
    return result.replace(before, after);
  }, code);
}

/** Quita la espera de `expo-updates` al arrancar: mientras dura, Expo descarta los Intents que llegan. */
function disableDelayedLoad(properties) {
  return [
    ...properties.filter((item) => item.type !== 'property' || item.key !== DELAY_PROPERTY),
    { type: 'property', key: DELAY_PROPERTY, value: 'false' },
  ];
}

/** Un aviso o un enlace que reabre la app después de que Android la cerrara abre su pantalla (ADR 0090). */
module.exports = function withRelaunchIntent(config) {
  const withProperty = withGradleProperties(config, (next) => {
    next.modResults = disableDelayedLoad(next.modResults);
    return next;
  });
  return withMainActivity(withProperty, (next) => {
    next.modResults.contents = patchMainActivity(next.modResults.contents);
    return next;
  });
};
module.exports.patchMainActivity = patchMainActivity;
module.exports.disableDelayedLoad = disableDelayedLoad;
