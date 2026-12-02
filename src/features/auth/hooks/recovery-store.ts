import { create } from 'zustand';

type RecoveryState = {
  /** `true` mientras se cambia la contraseña con el código de recuperación (la sesión ya está abierta, la contraseña aún no). */
  readonly pending: boolean;
  readonly begin: () => void;
  readonly end: () => void;
};

/**
 * Verificar el código de recuperación abre una sesión de verdad. Sin esta marca, `AuthGate` vería «con sesión» y sacaría a
 * la persona de las pantallas de acceso antes de que elija su contraseña nueva.
 */
export const useRecoveryStore = create<RecoveryState>()((set) => ({
  pending: false,
  begin: () => {
    set({ pending: true });
  },
  end: () => {
    set({ pending: false });
  },
}));
