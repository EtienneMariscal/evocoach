import { Stack } from 'expo-router';

// Si una pantalla de esta zona falla al pintarse, se enseña la pantalla de error con «Reintentar» (ADR 0018).
export { ErrorBoundary } from '@/features/feedback';

// Zona de quien ha pedido borrar su cuenta (T9.4): mientras dure la gracia es la única abierta (guarda en `AppNavigator`).
export default function LeavingLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
