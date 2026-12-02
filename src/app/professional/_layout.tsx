import { Stack } from 'expo-router';

// Si una pantalla de esta zona falla al pintarse, se enseña la pantalla de error con «Reintentar» (ADR 0018).
export { ErrorBoundary } from '@/features/feedback';

// Zona del profesional: solo se abre con el rol de profesional (guarda en `AppNavigator`). Las pestañas llevan su cabecera.
export default function ProfessionalLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
