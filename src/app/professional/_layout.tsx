import { Stack } from 'expo-router';

import { NotificationLinkHost } from '@/features/notifications';

// Si una pantalla de esta zona falla al pintarse, se enseña la pantalla de error con «Reintentar» (ADR 0018).
export { ErrorBoundary } from '@/features/feedback';

// Zona del profesional: solo se abre con el rol de profesional (guarda en `AppNavigator`). Las pestañas llevan su cabecera.
// `NotificationLinkHost` abre la pantalla del aviso que se pulsa (T8.11).
export default function ProfessionalLayout() {
  return (
    <>
      <NotificationLinkHost zone="professional" />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}
