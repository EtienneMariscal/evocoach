/**
 * La zona horaria IANA del dispositivo (p. ej. `Europe/Madrid`, `Atlantic/Canary`), o `undefined` si no se puede saber.
 * Hermes la da a través de `Intl`; los `cron` de check-ins usan la del perfil, así que no vale suponer Madrid.
 */
export function deviceTimeZone(): string | undefined {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone !== '' ? zone : undefined;
  } catch {
    return undefined;
  }
}
