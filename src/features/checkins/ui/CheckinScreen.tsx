import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { QueryStatus } from '@/features/feedback';
import { Button, Card, Screen, Text } from '@/ui/primitives';

import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';
import { usePendingCheckin, useRefreshPendingCheckinOnFocus } from '../hooks/use-pending-checkin';
import { CheckinHistory } from './CheckinHistory';

/**
 * La pestaña «Check-in» del cliente (T7.9, ADR 0066): el check-in que tiene por responder (su día y cuántas preguntas tiene, con el
 * botón que abre el formulario) o que no tiene ninguno. Sin datos, la carga o el fallo con «Reintentar» (sin red y sin nada
 * guardado: «sin red», y se reanuda solo); con datos y un fallo al releer, los datos se quedan y sale un aviso. Se vuelve a leer al
 * recuperar el foco. Debajo, el historial de los ya enviados con el comentario del profesional (T7.10, ADR 0067). `waiting` dice si uno
 * enviado sin red sigue en el dispositivo: se lo pasa la ruta, que es quien puede preguntar a la cola.
 */
export function CheckinScreen({ waiting }: { waiting: boolean }) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const query = usePendingCheckin();
  useRefreshPendingCheckinOnFocus();
  useRefreshFailureToast(query);
  const pending = query.data;

  let body;
  if (pending === undefined) {
    body = (
      <QueryStatus
        query={query}
        loadingMessage={t('checkins:client.tab.loading')}
        retryLabel={t('checkins:client.tab.retry')}
      />
    );
  } else if (pending === null) {
    body = (
      <Card>
        <Text variant="bodyStrong" testID="checkin-none">
          {t('checkins:client.tab.none')}
        </Text>
        <Text tone="secondary">{t('checkins:client.tab.noneHint')}</Text>
      </Card>
    );
  } else {
    const date = formatLocalDay(pending.dueOn);
    body = (
      <Card testID="checkin-pending">
        <Text variant="heading" accessibilityRole="header">
          {t('checkins:client.tab.title', { date })}
        </Text>
        <Text tone="secondary">
          {t('checkins:client.tab.questions', { count: pending.questions.length })}
        </Text>
        <Button
          testID="checkin-answer"
          label={t('checkins:client.tab.answer')}
          accessibilityLabel={t('checkins:client.tab.answerFor', { date })}
          onPress={() => {
            router.push({ pathname: '/client/checkin/[id]', params: { id: pending.id } });
          }}
          fullWidth
        />
      </Card>
    );
  }

  return (
    <Screen>
      {body}
      <CheckinHistory waiting={waiting} />
    </Screen>
  );
}
