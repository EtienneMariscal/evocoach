import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import { getDeviceLocale, resolveLanguage } from './language';
import { FALLBACK_LANGUAGE, defaultNS, resources } from './resources';

/**
 * Inicializa i18next con los textos incluidos en el paquete (sin cargas asíncronas: el primer render ya está traducido).
 * Se importa una vez, para sus efectos, desde el layout raíz (`import '@/core/i18n'`); después, en los componentes,
 * `const { t } = useTranslation()`. Todo texto visible sale de aquí (regla 6 de CLAUDE.md).
 */
if (!i18n.isInitialized) {
  // eslint-disable-next-line import/no-named-as-default-member -- así se registra el plugin de React en i18next (API documentada)
  void i18n.use(initReactI18next).init({
    resources,
    lng: resolveLanguage(getDeviceLocale()),
    fallbackLng: FALLBACK_LANGUAGE,
    defaultNS,
    ns: Object.keys(resources[FALLBACK_LANGUAGE]),
    // Con los recursos en memoria no hay nada que esperar.
    initAsync: false,
    // React ya escapa lo que pinta.
    interpolation: { escapeValue: false },
  });
}

export default i18n;
export { Trans, useTranslation } from 'react-i18next';
export { resolveLanguage } from './language';
export {
  FALLBACK_LANGUAGE,
  SUPPORTED_LANGUAGES,
  defaultNS,
  resources,
  type AppLanguage,
} from './resources';
