import { Stack } from 'expo-router';

// Si una pantalla de esta zona falla al pintarse, se enseña la pantalla de error con «Reintentar» (ADR 0018).
export { ErrorBoundary } from '@/features/feedback';

// Zona del cliente: solo se abre con el rol de cliente (guarda en `AppNavigator`). Las pestañas llevan su cabecera.
export default function ClientLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
