import { Stack } from 'expo-router';

import { OnboardingGate } from '@/features/onboarding';

export default function OnboardingLayout() {
  return (
    <OnboardingGate mode="flow">
      <Stack screenOptions={{ headerShown: false }} />
    </OnboardingGate>
  );
}
