import { Stack } from 'expo-router';

// Si una pantalla de esta zona falla al pintarse, se enseña la pantalla de error con «Reintentar» (ADR 0018).
export { ErrorBoundary } from '@/features/feedback';

// Zona de quien tiene que contestar a unos textos nuevos (ADR 0114): hasta entonces es la única abierta (guarda en `AppNavigator`).
export default function RenewalLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
