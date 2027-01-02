import { create } from 'zustand';

import { useSessionUser } from '@/features/auth';
import { consentsToRenew, type OnboardingState } from '@/features/onboarding';

/** La cuenta que ha seguido sin contestar porque no se podía guardar. Solo en memoria: al volver a abrir la app se le pregunta otra vez. */
export const useRenewalStore = create<{ postponedBy: string | null }>()(() => ({
  postponedBy: null,
}));

/** `true` si hay que volver a preguntar a la persona antes de dejarla seguir, porque ha cambiado algo de lo que aceptó (ADR 0114). */
export function useRenewalDue(state: OnboardingState | null): boolean {
  const userId = useSessionUser()?.id;
  const postponedBy = useRenewalStore((store) => store.postponedBy);
  return (
    state !== null &&
    state.role !== null &&
    userId !== postponedBy &&
    consentsToRenew(state.role, state.consents).length > 0
  );
}
