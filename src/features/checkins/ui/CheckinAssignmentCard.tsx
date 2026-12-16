import { useRouter } from 'expo-router';
import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { QueryStatus, useToast } from '@/features/feedback';
import { Box, Button, Card, Text } from '@/ui/primitives';

import { useCheckinAssignment, useClearCheckinAssignment } from '../hooks/use-checkin-assignment';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';
import { useWeekdayText } from './use-weekday-text';

type Props = {
  /** El id de la CUENTA del cliente (no el del vínculo). */
  clientId: string;
  clientName: string;
};

/**
 * El check-in semanal de un cliente en su ficha (T7.7, ADR 0064): qué cuestionario tiene asignado y qué día de la semana lo recibe.
 * «Asignar» y «Cambiar» abren la pantalla donde se elige; «Quitar» pide confirmación. Sin datos, la carga o el fallo con
 * «Reintentar»; con datos y un fallo al releer, los datos se quedan y sale un aviso.
 */
export function CheckinAssignmentCard({ clientId, clientName }: Props) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const { showError } = useToast();
  const weekdays = useWeekdayText();
  const query = useCheckinAssignment(clientId);
  useRefreshFailureToast(query);
  const clear = useClearCheckinAssignment(clientId);
  const assignment = query.data;

  const openAssign = () => {
    router.push({ pathname: '/professional/client/[id]/checkin', params: { id: clientId } });
  };

  const removeAssignment = async () => {
    try {
      await clear.mutateAsync();
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void removeAssignment();
        },
      });
    }
  };

  const confirmRemove = () => {
    Alert.alert(
      t('checkins:assignment.removeConfirm.title'),
      t('checkins:assignment.removeConfirm.message', { name: clientName }),
      [
        { text: t('checkins:assignment.removeConfirm.cancel'), style: 'cancel' },
        {
          text: t('checkins:assignment.removeConfirm.confirm'),
          style: 'destructive',
          onPress: () => {
            void removeAssignment();
          },
        },
      ],
    );
  };

  let body;
  if (assignment === undefined) {
    body = (
      <QueryStatus
        query={query}
        loadingMessage={t('checkins:assignment.loading')}
        retryLabel={t('checkins:assignment.retry')}
      />
    );
  } else if (assignment === null) {
    body = (
      <>
        <Text tone="secondary" testID="checkin-assignment-none">
          {t('checkins:assignment.none', { name: clientName })}
        </Text>
        <Button
          testID="checkin-assignment-open"
          label={t('checkins:assignment.assign')}
          onPress={openAssign}
          fullWidth
        />
      </>
    );
  } else {
    body = (
      <>
        <Box gap={1} testID="checkin-assignment-current">
          <Text variant="bodyStrong">{assignment.templateName}</Text>
          <Text tone="secondary">{weekdays.every(assignment.weekday)}</Text>
        </Box>
        <Box row wrap gap={2}>
          <Button
            testID="checkin-assignment-open"
            variant="secondary"
            label={t('checkins:assignment.change')}
            accessibilityLabel={t('checkins:assignment.changeFor', { name: clientName })}
            disabled={clear.isPending}
            onPress={openAssign}
          />
          <Button
            testID="checkin-assignment-remove"
            variant="danger"
            label={t('checkins:assignment.remove')}
            accessibilityLabel={t('checkins:assignment.removeFor', { name: clientName })}
            loading={clear.isPending}
            onPress={confirmRemove}
          />
        </Box>
      </>
    );
  }

  return (
    <Card density="pro" testID="checkin-assignment-card">
      <Text variant="heading">{t('checkins:assignment.title')}</Text>
      {body}
    </Card>
  );
}
