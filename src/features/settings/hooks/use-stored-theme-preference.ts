import { useEffect, useState } from 'react';

import { settingsRepository } from '../data/settings-repository';
import { DEFAULT_THEME_CHOICE, type ThemeChoice } from '../domain/theme-choice';

export type StoredThemePreference = {
  /** `false` hasta terminar de leer el almacén: hasta entonces `preference` es la de por defecto, no la guardada. */
  readonly loaded: boolean;
  readonly preference: ThemeChoice;
};

/**
 * Lee del dispositivo la preferencia de tema guardada, una sola vez. Quien monta el `ThemeProvider` espera a `loaded` para
 * pasársela como preferencia inicial (el proveedor solo la lee al montarse), con la pantalla de carga nativa todavía puesta:
 * así no hay un destello del tema equivocado. Si no hay nada guardado o la lectura falla, `system`.
 */
export function useStoredThemePreference(): StoredThemePreference {
  const [state, setState] = useState<StoredThemePreference>({
    loaded: false,
    preference: DEFAULT_THEME_CHOICE,
  });

  useEffect(() => {
    let active = true;
    void settingsRepository.readTheme().then((stored) => {
      if (active) {
        setState({ loaded: true, preference: stored ?? DEFAULT_THEME_CHOICE });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return state;
}

/** Guarda la preferencia de tema (`onPreferenceChange` del `ThemeProvider`). Sin esperar: un fallo no cambia el tema en uso. */
export function saveThemePreference(preference: ThemeChoice): void {
  void settingsRepository.writeTheme(preference);
}
