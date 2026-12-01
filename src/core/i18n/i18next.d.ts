import 'i18next';

import type { defaultNS, resources } from './resources';

// Da tipo a las claves: `t('appName')`, `t('errors:network')`. Una clave inexistente no compila.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: typeof defaultNS;
    resources: (typeof resources)['es'];
    // `t` devuelve siempre una cadena (nunca `null`).
    returnNull: false;
  }
}
