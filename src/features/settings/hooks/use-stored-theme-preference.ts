import { useEffect, useState } from 'react';

import { settingsRepository } from '../data/settings-repository';
import { DEFAULT_THEME_CHOICE, type ThemeChoice } from '../domain/theme-choice';

export type StoredThemePreference = {
  /** `false` hasta terminar de leer el almacén: hasta entonces `preference` es la de por defecto, no la guardada. */
  readonly loaded: boolean;
  readonly preference: ThemeChoice;
};

/** Tiempo máximo de espera al almacén: pasado, se arranca con `system` (un Keystore bloqueado no debe dejar la app en la carga). */
export const STORED_THEME_TIMEOUT_MS = 3000;

/**
 * Lee del dispositivo la preferencia de tema guardada, una sola vez. Quien monta el `ThemeProvider` espera a `loaded` para
 * pasársela como preferencia inicial (el proveedor solo la lee al montarse), con la pantalla de carga nativa todavía puesta:
 * así no hay un destello del tema equivocado. Si no hay nada guardado, la lectura falla o el almacén no contesta en
 * `STORED_THEME_TIMEOUT_MS`, `system` (una respuesta que llegue después se ignora).
 */
export function useStoredThemePreference(): StoredThemePreference {
  const [state, setState] = useState<StoredThemePreference>({
    loaded: false,
    preference: DEFAULT_THEME_CHOICE,
  });

  useEffect(() => {
    let active = true;
    const finish = (preference: ThemeChoice) => {
      if (active) {
        active = false;
        setState({ loaded: true, preference });
      }
    };
    const timer = setTimeout(() => {
      finish(DEFAULT_THEME_CHOICE);
    }, STORED_THEME_TIMEOUT_MS);
    void settingsRepository.readTheme().then((stored) => {
      finish(stored ?? DEFAULT_THEME_CHOICE);
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  return state;
}

/** Guarda la preferencia de tema (`onPreferenceChange` del `ThemeProvider`). Sin esperar: un fallo no cambia el tema en uso. */
export function saveThemePreference(preference: ThemeChoice): void {
  void settingsRepository.writeTheme(preference);
}
