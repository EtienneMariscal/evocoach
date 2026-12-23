import { Stack } from 'expo-router';

import { ReminderHost } from '@/features/reminders';
import { SyncHost } from '@/features/sync';

// Si una pantalla de esta zona falla al pintarse, se enseña la pantalla de error con «Reintentar» (ADR 0018).
export { ErrorBoundary } from '@/features/feedback';

// Zona del cliente: solo se abre con el rol de cliente (guarda en `AppNavigator`). Las pestañas llevan su cabecera. `SyncHost` mantiene
// en marcha la sincronización de lo que el cliente escribe (la outbox, T6.6) y `ReminderHost`, los recordatorios de este móvil (T8.10).
export default function ClientLayout() {
  return (
    <>
      <SyncHost />
      <ReminderHost />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}
