import { Link } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button, Screen, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import { useSignOutAction } from '../hooks/use-sign-out-action';

/**
 * Pantallas VACÍAS de cada pestaña (T2.8). Cada una la sustituye la feature que le corresponde (el panel, la lista de
 * clientes, «Hoy»…): basta cambiar la importación de su ruta en `src/app/professional` o `src/app/client`.
 */
function EmptyTab({ description, density }: { description: string; density: Density }) {
  return (
    <Screen density={density}>
      <Text tone="secondary">{description}</Text>
    </Screen>
  );
}

/**
 * Ajustes provisionales: solo cerrar sesión (y, en desarrollo, la galería de componentes), para poder cambiar de cuenta en
 * el móvil. Los ajustes de verdad (idioma, tema, cierre de sesión que limpia la caché) llegan con T2.12.
 */
function SettingsTab({ description, density }: { description: string; density: Density }) {
  const { t } = useTranslation(['navigation']);
  const signOut = useSignOutAction();

  return (
    <Screen density={density}>
      <Text tone="secondary">{description}</Text>
      <Button
        variant="secondary"
        label={t('navigation:settings.signOut')}
        onPress={() => void signOut.run()}
        loading={signOut.pending}
      />
      {__DEV__ ? (
        <Link href="/dev/gallery">
          {/* eslint-disable-next-line i18next/no-literal-string -- enlace de desarrollo, solo con __DEV__ */}
          <Text tone="brand">Galería de componentes</Text>
        </Link>
      ) : null}
    </Screen>
  );
}

export function ProfessionalPanelScreen() {
  const { t } = useTranslation(['navigation']);
  return <EmptyTab description={t('navigation:professional.panel.empty')} density="pro" />;
}

export function ProfessionalClientsScreen() {
  const { t } = useTranslation(['navigation']);
  return <EmptyTab description={t('navigation:professional.clients.empty')} density="pro" />;
}

export function ProfessionalLibraryScreen() {
  const { t } = useTranslation(['navigation']);
  return <EmptyTab description={t('navigation:professional.library.empty')} density="pro" />;
}

export function ProfessionalSettingsScreen() {
  const { t } = useTranslation(['navigation']);
  return <SettingsTab description={t('navigation:professional.settings.empty')} density="pro" />;
}

export function ClientTodayScreen() {
  const { t } = useTranslation(['navigation']);
  return <EmptyTab description={t('navigation:client.today.empty')} density="client" />;
}

export function ClientPlanScreen() {
  const { t } = useTranslation(['navigation']);
  return <EmptyTab description={t('navigation:client.plan.empty')} density="client" />;
}

export function ClientProgressScreen() {
  const { t } = useTranslation(['navigation']);
  return <EmptyTab description={t('navigation:client.progress.empty')} density="client" />;
}

export function ClientCheckinScreen() {
  const { t } = useTranslation(['navigation']);
  return <EmptyTab description={t('navigation:client.checkin.empty')} density="client" />;
}

export function ClientSettingsScreen() {
  const { t } = useTranslation(['navigation']);
  return <SettingsTab description={t('navigation:client.settings.empty')} density="client" />;
}
