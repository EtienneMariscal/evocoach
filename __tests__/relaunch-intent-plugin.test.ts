import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import withRelaunchIntent from '../plugins/with-relaunch-intent.cjs';

const { disableDelayedLoad, patchMainActivity } = withRelaunchIntent;
const modules = path.join(__dirname, '..', 'node_modules');

/** El `MainActivity.kt` de la plantilla con la que Expo genera el proyecto Android (un `.tgz`: cabecera de 512 bytes y contenido). */
function templateMainActivity(): string {
  const tar = gunzipSync(fs.readFileSync(path.join(modules, 'expo', 'template.tgz')));
  const header = tar.indexOf(
    'package/android/app/src/main/java/com/helloworld/MainActivity.kt\0',
    0,
    'latin1',
  );
  const size = parseInt(tar.toString('latin1', header + 124, header + 135), 8);
  return tar.toString('utf8', header + 512, header + 512 + size);
}

describe('plugin with-relaunch-intent (ADR 0090)', () => {
  const template = templateMainActivity();

  it('sobre la plantilla real: guarda el Intent nuevo antes de repartirlo', () => {
    const code = patchMainActivity(template);

    expect(code).toMatch(
      /override fun onNewIntent\(intent: Intent\) \{\s+setIntent\(intent\)\s+super\.onNewIntent\(intent\)\s+\}/,
    );
    expect(code.match(/^import android\.content\.Intent$/gm)).toHaveLength(1);
  });

  it('al reabrirla, olvida el Intent antiguo ANTES de que Expo lo lea en `super.onCreate`', () => {
    const code = patchMainActivity(template);
    const onCreate = code.slice(code.indexOf('override fun onCreate'));

    expect(onCreate).toMatch(
      /^override fun onCreate\(savedInstanceState: Bundle\?\) \{\n.*\n\s+if \(savedInstanceState != null\) \{\n\s+setIntent\(Intent\(Intent\.ACTION_MAIN\)\)\n\s+\}\n[\s\S]*?super\.onCreate\(null\)/,
    );
  });

  it('no cambia nada más, aplicarlo dos veces es igual que una y admite finales de línea de Windows', () => {
    const once = patchMainActivity(template);
    const added = once.split('\n').filter((line) => !template.split('\n').includes(line));

    expect(added).toHaveLength(9);
    expect(once.split('\n')).toEqual(expect.arrayContaining(template.split('\n')));
    expect(patchMainActivity(once)).toBe(once);
    expect(patchMainActivity(template.replace(/\n/g, '\r\n'))).toBe(once);
  });

  it.each([
    ['otra clase', template.replace(': ReactActivity()', ': OtherActivity()')],
    ['sin `onCreate`', template.replace('override fun onCreate', 'fun other')],
    ['sin dónde poner el import', template.replace('import android.os.Build\n', '')],
    [
      'un `onNewIntent` propio',
      template.replace('override fun getMain', 'fun onNewIntent() {}\n  override fun getMain'),
    ],
  ])('si la plantilla cambia (%s), la build falla en vez de perder el arreglo', (_, source) => {
    expect(() => patchMainActivity(source)).toThrow('ADR 0090');
  });

  it('desactiva la espera de expo-updates sin tocar lo demás ni repetir la propiedad', () => {
    const other = { type: 'property', key: 'hermesEnabled', value: 'true' } as const;
    const comment = { type: 'comment', value: 'nota' } as const;
    const off = {
      type: 'property',
      key: 'EX_UPDATES_ANDROID_DELAY_LOAD_APP',
      value: 'false',
    } as const;

    expect(disableDelayedLoad([other, comment])).toEqual([other, comment, off]);
    expect(disableDelayedLoad([{ ...off, value: 'true' }, other])).toEqual([other, off]);
  });

  it('está registrado en app.json', () => {
    const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8')) as {
      expo: { plugins: unknown[] };
    };
    expect(app.expo.plugins).toContain('./plugins/with-relaunch-intent.cjs');
  });

  // Si falla al subir de SDK: Expo ha cambiado el arranque. Mira si ya entrega los Intents y, si es así, quita el plugin (ADR 0090).
  it('Expo sigue descartando los Intents durante la espera, y la espera sigue siendo opcional', () => {
    const android = (...parts: string[]) =>
      fs.readFileSync(path.join(modules, ...parts), 'utf8').replace(/\r\n/g, '\n');

    expect(
      android('expo/android/src/main/java/expo/modules/ReactActivityDelegateWrapper.kt'),
    ).toContain(
      'override fun onNewIntent(intent: Intent?): Boolean {\n    if (!loadAppReady.isCompleted) {\n      return false\n',
    );
    expect(android('expo-updates/android/build.gradle')).toContain(
      'getBoolStringFromPropOrEnv("EX_UPDATES_ANDROID_DELAY_LOAD_APP", true)',
    );
    expect(
      android('expo-updates/android/src/main/java/expo/modules/updates/UpdatesPackage.kt'),
    ).toContain('if (!BuildConfig.EX_UPDATES_ANDROID_DELAY_LOAD_APP || isUsingCustomInit) {');
  });
});
