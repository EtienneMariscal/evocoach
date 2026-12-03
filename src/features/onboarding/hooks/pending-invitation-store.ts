import { create } from 'zustand';

type PendingInvitationState = {
  /** El código (ya normalizado) de la invitación que la persona abrió con un enlace y aún no ha usado. */
  readonly code: string | null;
  readonly save: (code: string) => void;
  readonly clear: () => void;
};

/**
 * El código de un enlace de invitación (`/invite/<código>`), guardado hasta que el alta de cliente lo use (T3.2, ADR 0026).
 * Solo en memoria, como el borrador del alta (ADR 0016): es una credencial de un solo uso que une a quien la tenga con un
 * profesional, y no se escribe en disco. Si la app se reinicia antes de usarlo se pierde, y la persona lo escribe a mano.
 * Va aparte del borrador porque este se vacía al elegir el rol (`chooseRole`) y el enlace llega ANTES, con el acceso aún
 * sin resolver.
 */
export const usePendingInvitation = create<PendingInvitationState>()((set) => ({
  code: null,
  save: (code) => {
    set({ code });
  },
  clear: () => {
    set({ code: null });
  },
}));

/** ¿Hay un enlace de invitación abierto y sin usar? Lo lee la zona del cliente (T3.3) para avisar de que su código ya está escrito. */
export const useHasPendingInvitation = (): boolean =>
  usePendingInvitation((state) => state.code !== null);

/** Olvida el código de un enlace que ya no sirve (la persona ya tiene profesional). */
export const discardPendingInvitation = (): void => {
  usePendingInvitation.getState().clear();
};
