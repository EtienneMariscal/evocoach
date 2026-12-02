import { create } from 'zustand';

import type { ConsentPurpose } from '../domain/consents';
import {
  EMPTY_DRAFT,
  type OnboardingDraft,
  type ProfessionalPreview,
  type Role,
  type Specialty,
} from '../domain/onboarding';

type DraftState = OnboardingDraft & {
  /**
   * Los consentimientos que ya se registraron en el servidor (finalidad → valor). Si el envío final falla y se reintenta, no
   * se vuelven a pedir: cada llamada gasta el límite de 30 por hora de `record_consent`.
   */
  readonly recordedConsents: Readonly<Partial<Record<ConsentPurpose, boolean>>>;
  readonly chooseRole: (role: Role) => void;
  readonly saveProfessionalProfile: (values: {
    fullName: string;
    specialties: readonly Specialty[];
  }) => void;
  readonly saveInvitation: (code: string, professional: ProfessionalPreview) => void;
  readonly saveClientName: (fullName: string) => void;
  /** Descarta el código y quien invita (para probar con otro). */
  readonly clearInvitation: () => void;
  readonly markConsentRecorded: (purpose: ConsentPurpose, granted: boolean) => void;
  readonly reset: () => void;
};

const INITIAL = { ...EMPTY_DRAFT, recordedConsents: {} } as const;

/**
 * El borrador del alta, solo en memoria (nunca en disco: lleva el código de invitación). Se vacía al terminar el alta y al
 * cerrar la sesión; si la app se reinicia a mitad, se empieza otra vez por la elección del rol.
 */
export const useOnboardingDraft = create<DraftState>()((set) => ({
  ...INITIAL,
  chooseRole: (role) => {
    // Cambiar de rol descarta lo del otro (un nombre sí podría valer, pero el código y las especialidades no).
    set((state) => (state.role === role ? state : { ...INITIAL, role }));
  },
  saveProfessionalProfile: ({ fullName, specialties }) => {
    set({ fullName, specialties });
  },
  saveInvitation: (code, professional) => {
    set({ invitationCode: code, professional });
  },
  saveClientName: (fullName) => {
    set({ fullName });
  },
  clearInvitation: () => {
    set({ invitationCode: null, professional: null });
  },
  markConsentRecorded: (purpose, granted) => {
    set((state) => ({ recordedConsents: { ...state.recordedConsents, [purpose]: granted } }));
  },
  reset: () => {
    set(INITIAL);
  },
}));
