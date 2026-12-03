import { useEffect } from 'react';

import { useOnboardingDraft } from './onboarding-draft-store';
import { usePendingInvitation } from './pending-invitation-store';
import { useOnboardingState } from './use-onboarding-state';

/**
 * El borrador del alta no sobrevive a la sesión ni al alta: se vacía al cerrar sesión y cuando el alta ya está hecha. Se
 * llama desde la raíz de la navegación, que sigue montada cuando las pantallas del alta se retiran. (Vaciarlo en el propio
 * envío mandaría un instante a la elección del rol: TanStack avisa a los observadores un tick DESPUÉS que Zustand.)
 *
 * El código de un enlace de invitación (T3.2) sigue otra regla: se guarda con la sesión cerrada (el enlace llega antes de
 * entrar o de crear la cuenta), así que cerrar sesión NO lo borra. Con el alta ya hecha deja de servir a un profesional (no
 * canjea códigos), pero NO a un cliente (T3.3, ADR 0027): si no tiene profesional (acaba de dejar al anterior) lo canjea desde
 * «Hoy»; si ya lo tiene, lo olvida esa pantalla. El efecto depende también del código: un enlace abierto con el alta ya
 * completa lo guarda DESPUÉS de que el estado cambiara, y debe borrarse igual (si es de un profesional).
 */
export function useDiscardDraftWhenFinished(): void {
  const { status, state } = useOnboardingState();
  const role = state?.role ?? null;
  const reset = useOnboardingDraft((state) => state.reset);
  const pendingCode = usePendingInvitation((state) => state.code);
  const clearPending = usePendingInvitation((state) => state.clear);

  useEffect(() => {
    if (status === 'signed-out' || status === 'done') {
      reset();
    }
  }, [status, reset]);

  useEffect(() => {
    if (status === 'done' && role !== 'client' && pendingCode !== null) {
      clearPending();
    }
  }, [status, role, pendingCode, clearPending]);
}
