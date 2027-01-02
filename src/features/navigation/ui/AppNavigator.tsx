import { Stack } from 'expo-router';

import { useClearQueriesOnAccountChange } from '@/features/auth';
import { useRegisterPushToken } from '@/features/notifications';
import { useDiscardDraftWhenFinished } from '@/features/onboarding';
import { useClearRemindersWhen } from '@/features/reminders';
import { useTheme } from '@/ui/theme';

import type { AppAccess } from '../domain/access';
import { useAppAccess } from '../hooks/use-app-access';
import { useDismissRetryOnAccountChange } from '../hooks/use-dismiss-retry-on-account-change';
import { useReportRoleToLogs } from '../hooks/use-report-role-to-logs';

const KEEPS_REMINDERS: readonly AppAccess[] = ['client', 'renewal', 'loading', 'error'];

/**
 * El navegador raíz: declara cada zona UNA vez y la protege con `Stack.Protected`. Solo la zona que toca está abierta
 * (`useAppAccess`); las demás no existen para el router, así que ni un enlace ni `router.push` llegan a ellas y, cuando una
 * guarda se cierra, el router saca a la persona de esa ruta y la lleva al ancla (`index`, ver `AccessAnchor`).
 *
 * Las zonas de profesional y de cliente son DIRECTORIOS distintos (`professional/`, `client/`), no grupos que compartan
 * rutas: con una ruta repetida en dos zonas, un enlace en frío abriría la primera por orden alfabético (ADR 0017).
 * `dev/gallery` y `dev/monitoring` son rutas de desarrollo sin guarda de acceso: se protegen solas con `__DEV__`.
 *
 * También ata lo que depende de QUIÉN es la persona: vacía la caché de consultas y cierra el aviso con «Reintentar» al irse la cuenta, y anota el rol en los
 * registros (T2.12, ADR 0024), y mantiene registrado el dispositivo para los avisos si ya hay permiso (T8.5, ADR 0074).
 * Fuera de la zona del cliente no queda ningún recordatorio programado en el móvil (T8.10, ADR 0079), salvo mientras no se sabe la zona o se
 * espera a que conteste a unos textos nuevos: seguirá siendo cliente.
 * `useClearQueriesOnAccountChange` va ANTES de `useAppAccess`: su efecto debe correr antes que el
 * de las consultas de la cuenta nueva.
 */
export function AppNavigator() {
  useClearQueriesOnAccountChange();
  useDismissRetryOnAccountChange();
  const { access } = useAppAccess();
  const theme = useTheme();
  useDiscardDraftWhenFinished();
  useReportRoleToLogs(access);
  useRegisterPushToken();
  useClearRemindersWhen(!KEEPS_REMINDERS.includes(access));

  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: theme.color.bg.canvas },
        headerStyle: { backgroundColor: theme.color.bg.surface },
        headerTintColor: theme.color.text.primary,
        headerTitleStyle: { ...theme.typography.heading, color: theme.color.text.primary },
        // Cada zona lleva sus propias cabeceras (o ninguna): la del grupo en sí sería un título técnico.
        headerShown: false,
      }}
    >
      <Stack.Screen name="index" />
      {/* Enlace de invitación (T3.2): sin guarda, porque llega en frío con el acceso sin resolver; guarda el código y vuelve al ancla. */}
      <Stack.Screen name="invite/[code]" />
      {/* Ruta de desarrollo (galería de componentes): con cabecera para poder volver; en producción se redirige sola. */}
      <Stack.Screen name="dev/gallery" options={{ headerShown: true }} />
      {/* Ruta de desarrollo (comprobación de Sentry, T2.10): igual que la galería. */}
      <Stack.Screen name="dev/monitoring" options={{ headerShown: true }} />
      <Stack.Protected guard={access === 'auth'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={access === 'onboarding'}>
        <Stack.Screen name="(onboarding)" />
      </Stack.Protected>
      <Stack.Protected guard={access === 'professional'}>
        <Stack.Screen name="professional" />
      </Stack.Protected>
      <Stack.Protected guard={access === 'client'}>
        <Stack.Screen name="client" />
      </Stack.Protected>
      <Stack.Protected guard={access === 'renewal'}>
        <Stack.Screen name="renewal" />
      </Stack.Protected>
      <Stack.Protected guard={access === 'leaving'}>
        <Stack.Screen name="(leaving)" />
      </Stack.Protected>
    </Stack>
  );
}
