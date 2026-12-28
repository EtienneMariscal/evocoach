const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

/**
 * Deja que la app hable por `http` con el Supabase de la máquina que lanza el emulador (`http://10.0.2.2:54321`). Android lo prohíbe en una
 * compilación `release`. `app.config.ts` solo lo pone en la app de las pruebas E2E (`E2E_BUILD`, ADR 0098): ninguna que se instale lo lleva.
 */
module.exports = function withLocalHttp(config) {
  return withAndroidManifest(config, (next) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(next.modResults);
    application.$['android:usesCleartextTraffic'] = 'true';
    return next;
  });
};
