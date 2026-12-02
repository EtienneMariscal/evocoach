import { Stack } from 'expo-router';

import { AuthGate } from '@/features/auth';

export default function AuthLayout() {
  return (
    <AuthGate>
      <Stack screenOptions={{ headerShown: false }} />
    </AuthGate>
  );
}
