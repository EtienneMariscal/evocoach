import { useOnboardingState } from '@/features/onboarding';
import { DeleteAccountScreen } from '@/features/privacy';

export default function RenewalDeleteAccountRoute() {
  const role = useOnboardingState().state?.role ?? null;
  return role === null ? null : <DeleteAccountScreen role={role} />;
}
