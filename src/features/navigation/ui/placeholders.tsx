import { useTranslation } from '@/core/i18n';
import { Screen, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

/**
 * Pantallas VACÍAS de cada pestaña (T2.8). Cada una la sustituye la feature que le corresponde (el panel, la lista de
 * clientes, «Hoy»…): basta cambiar la importación de su ruta en `src/app/professional` o `src/app/client`. Los ajustes ya
 * no están aquí: son de `features/settings` (T2.12).
 */
function EmptyTab({ description, density }: { description: string; density: Density }) {
  return (
    <Screen density={density}>
      <Text tone="secondary">{description}</Text>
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
