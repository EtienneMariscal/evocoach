import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { Box, Icon, ListItem } from '@/ui/primitives';

import { usePendingCheckin, useRefreshPendingCheckinOnFocus } from '../hooks/use-pending-checkin';

/**
 * El check-in por responder, en «Hoy» (ADR 0107): abre el formulario. La une la ruta. Sin ninguno, sin leer todavía o si no se ha podido leer no
 * ocupa sitio: el fallo y su «Reintentar» están en la pestaña «Check-in».
 */
export function PendingCheckinCard() {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const { data: pending } = usePendingCheckin();
  useRefreshPendingCheckinOnFocus();
  if (pending === undefined || pending === null) {
    return null;
  }
  return (
    <ListItem
      card
      testID="today-checkin"
      title={t('checkins:client.today.title')}
      subtitle={t('checkins:client.today.subtitle', {
        count: pending.questions.length,
        date: formatLocalDay(pending.dueOn),
      })}
      accessibilityHint={t('checkins:client.today.openHint')}
      leading={
        <Box padding={3} radius="full" background="subtle">
          <Icon name="checkin" tone="brand" />
        </Box>
      }
      trailing={<Icon name="right" />}
      onPress={() => {
        router.push({ pathname: '/client/checkin/[id]', params: { id: pending.id } });
      }}
    />
  );
}
