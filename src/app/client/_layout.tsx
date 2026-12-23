import { Stack } from 'expo-router';

import { NotificationLinkHost } from '@/features/notifications';
import { ReminderHost } from '@/features/reminders';
import { SyncHost } from '@/features/sync';

// Si una pantalla de esta zona falla al pintarse, se enseña la pantalla de error con «Reintentar» (ADR 0018).
export { ErrorBoundary } from '@/features/feedback';

// Zona del cliente: solo se abre con el rol de cliente (guarda en `AppNavigator`). Las pestañas llevan su cabecera. `SyncHost` mantiene
// en marcha la sincronización de lo que el cliente escribe (la outbox, T6.6), `ReminderHost`, los recordatorios de este móvil (T8.10) y
// `NotificationLinkHost` abre la pantalla del aviso que se pulsa (T8.11).
export default function ClientLayout() {
  return (
    <>
      <SyncHost />
      <ReminderHost />
      <NotificationLinkHost zone="client" />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}
