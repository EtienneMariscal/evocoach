import { onboardingRepository } from '../data/onboarding-repository';
import { useOnboardingAction } from './use-onboarding-action';

const preview = (code: string) => onboardingRepository.previewInvitation(code);

/** Comprueba un código de invitación (ya normalizado) y devuelve quién invita. Cada llamada gasta uno de los 10 intentos por hora. */
export function usePreviewInvitation() {
  return useOnboardingAction(preview);
}
