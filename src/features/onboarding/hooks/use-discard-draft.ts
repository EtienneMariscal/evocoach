import { useEffect } from 'react';

import { useOnboardingDraft } from './onboarding-draft-store';
import { useOnboardingState } from './use-onboarding-state';

/**
 * El borrador del alta no sobrevive a la sesión ni al alta: se vacía al cerrar sesión y cuando el alta ya está hecha. Se
 * llama desde la raíz de la navegación, que sigue montada cuando las pantallas del alta se retiran. (Vaciarlo en el propio
 * envío mandaría un instante a la elección del rol: TanStack avisa a los observadores un tick DESPUÉS que Zustand.)
 */
export function useDiscardDraftWhenFinished(): void {
  const { status } = useOnboardingState();
  const reset = useOnboardingDraft((state) => state.reset);

  useEffect(() => {
    if (status === 'signed-out' || status === 'done') {
      reset();
    }
  }, [status, reset]);
}
