import { Stack } from 'expo-router';

// Si una pantalla de esta zona falla al pintarse, se enseña la pantalla de error con «Reintentar» (ADR 0018).
export { ErrorBoundary } from '@/features/feedback';

export default function OnboardingLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
