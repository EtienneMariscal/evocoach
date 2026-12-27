import { render, screen } from '@testing-library/react-native';
import type { TFunction } from 'i18next';
import { Text } from 'react-native';

import i18n, {
  FALLBACK_LANGUAGE,
  SUPPORTED_LANGUAGES,
  resolveLanguage,
  resources,
  useTranslation,
} from '..';
import { getDeviceLocale } from '../language';

function Greeting() {
  const { t } = useTranslation();
  return <Text>{t('appName')}</Text>;
}

describe('resolveLanguage', () => {
  it.each(['es', 'es-ES', 'es_MX', 'ES-es', 'es-419'])('«%s» es español', (locale) => {
    expect(resolveLanguage(locale)).toBe('es');
  });

  it.each(['en-US', 'ca-ES', 'fr', 'de-DE', ''])(
    'un idioma no soportado («%s») usa el de respaldo',
    (locale) => {
      expect(resolveLanguage(locale)).toBe(FALLBACK_LANGUAGE);
    },
  );

  it('con varios idiomas soportados elige por el idioma, no por la región, y respalda al desconocido', () => {
    const supported = ['es', 'ca'];

    expect(resolveLanguage('ca-ES', supported, 'es')).toBe('ca');
    expect(resolveLanguage('es-CA', supported, 'es')).toBe('es');
    expect(resolveLanguage('en-CA', supported, 'es')).toBe('es');
    expect(resolveLanguage('en-US', supported, 'ca')).toBe('ca');
  });

  it('sin idioma del dispositivo usa el de respaldo', () => {
    expect(resolveLanguage(undefined)).toBe(FALLBACK_LANGUAGE);
    expect(resolveLanguage(null)).toBe(FALLBACK_LANGUAGE);
  });

  it('el idioma de respaldo es uno de los soportados y tiene textos', () => {
    expect(SUPPORTED_LANGUAGES).toContain(FALLBACK_LANGUAGE);
    expect(Object.keys(resources)).toEqual([...SUPPORTED_LANGUAGES]);
  });
});

describe('getDeviceLocale', () => {
  it('lee el idioma de Intl', () => {
    expect(getDeviceLocale()).toEqual(expect.any(String));
  });

  it('si Intl falla, devuelve undefined en vez de romper el arranque', () => {
    const spy = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('sin Intl');
    });

    expect(getDeviceLocale()).toBeUndefined();

    spy.mockRestore();
  });
});

describe('i18next', () => {
  it('arranca ya inicializado y en español, sin esperas', () => {
    expect(i18n.isInitialized).toBe(true);
    expect(i18n.language).toBe('es');
  });

  it('traduce con el espacio de nombres por defecto y con otro', () => {
    expect(i18n.t('appName')).toBe('evocoach');
    expect(i18n.t('errors:network')).toBe(
      'No hay conexión. Comprueba tu red e inténtalo de nuevo.',
    );
  });

  it('un componente pinta el texto traducido', async () => {
    await render(<Greeting />);

    expect(screen.getByText('evocoach')).toBeTruthy();
  });

  it('una clave inexistente no rompe: devuelve la propia clave', () => {
    // Con las claves tipadas esto no compila; en ejecución (p. ej. una clave que llega de un código de error) no debe caer.
    const loose = i18n.t as (key: string) => string;

    expect(loose('errors:no_existe')).toBe('no_existe');
  });

  it('las claves están tipadas: una clave inexistente no compila', () => {
    const typed: TFunction = i18n.t.bind(i18n);
    // @ts-expect-error «noExiste» no está en ningún espacio de nombres
    const result = typed('noExiste');

    expect(result).toBe('noExiste');
  });

  it('los plurales usan las reglas del idioma (sin concatenar textos)', () => {
    i18n.addResourceBundle('es', 'prueba', {
      comidas_one: '{{count}} comida',
      comidas_other: '{{count}} comidas',
    });
    const t = i18n.t as (key: string, options: { count: number }) => string;

    expect(t('prueba:comidas', { count: 1 })).toBe('1 comida');
    expect(t('prueba:comidas', { count: 0 })).toBe('0 comidas');
    expect(t('prueba:comidas', { count: 3 })).toBe('3 comidas');

    i18n.removeResourceBundle('es', 'prueba');
  });

  it('interpola sin escapar (React ya escapa lo que pinta)', () => {
    i18n.addResourceBundle('es', 'prueba', { saludo: 'Hola, {{nombre}}' });
    const t = i18n.t as (key: string, options: { nombre: string }) => string;

    expect(t('prueba:saludo', { nombre: 'Ana & Luis' })).toBe('Hola, Ana & Luis');

    i18n.removeResourceBundle('es', 'prueba');
  });

  it('todos los códigos de error de los contratos tienen texto', () => {
    const codes = [
      'unknown',
      'network',
      'auth',
      'forbidden',
      'not_found',
      'conflict',
      'validation',
      'rate_limited',
      'server',
      'invitation_invalid',
      'invitation_expired',
      'already_linked',
      'plan_empty',
      'plan_archived',
      'invalid_plan_state',
      'limit_reached',
    ];
    for (const code of codes) {
      expect(Object.keys(resources.es.errors)).toContain(code);
      expect(i18n.t(`errors:${code}` as never)).not.toBe(code);
    }
  });
});
