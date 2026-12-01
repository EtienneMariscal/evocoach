import { FALLBACK_LANGUAGE, SUPPORTED_LANGUAGES } from './resources';

/**
 * El idioma de la app a partir del código de idioma del dispositivo (`es-ES`, `es_MX`, `ca`, `en-US`…): solo cuenta la parte
 * del idioma. Si no está soportado, el de respaldo. Es una función pura para poder probarla sin dispositivo.
 */
export function resolveLanguage(
  deviceLocale: string | undefined | null,
  supported: readonly string[] = SUPPORTED_LANGUAGES,
  fallback: string = FALLBACK_LANGUAGE,
): string {
  const code = deviceLocale?.split(/[-_]/)[0]?.toLowerCase();
  return supported.find((language) => language === code) ?? fallback;
}

/**
 * El idioma del dispositivo, leído de `Intl` (Hermes lo trae): evita una dependencia nativa (`expo-localization`) que obligaría
 * a un build nuevo solo para saber el idioma, y hoy solo hay uno soportado. Si algún día hace falta más (calendarios, preferencias
 * regionales), se añade `expo-localization` en el build que ya haya que hacer.
 */
export function getDeviceLocale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}
