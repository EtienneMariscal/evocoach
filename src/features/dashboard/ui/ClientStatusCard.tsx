import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { Box, Button, Card, Text } from '@/ui/primitives';

import { useDashboard } from '../hooks/use-dashboard';
import { FlagBadge, Metric, useActivityText, useFlagText } from './DashboardParts';

/**
 * Cómo va un cliente, para el resumen de su ficha: su adherencia, su última actividad, su último check-in y sus avisos. Son los datos de su fila
 * del Panel (la misma consulta y la misma caché), así que las dos pantallas dicen siempre lo mismo. Se vuelve a leer al volver a la ficha. Un cliente
 * que no entra en el tope del Panel no enseña nada.
 */
export function ClientStatusCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['dashboard', 'errors']);
  const activityText = useActivityText();
  const flagText = useFlagText();
  const { query, rows, failure } = useDashboard();
  const row = rows?.find((item) => item.clientId === clientId);
  if (rows !== null && row === undefined) {
    return null;
  }
  return (
    <Card density="pro" testID="client-status">
      <Text variant="heading">{t('dashboard:client.title')}</Text>
      {row !== undefined ? (
        <>
          <Metric
            testID="client-status-adherence"
            label={t('dashboard:row.adherence')}
            caption={t('dashboard:client.adherenceBasis')}
            value={
              row.adherence7d === null
                ? t('dashboard:row.noAdherence')
                : t('dashboard:row.adherencePercent', { percent: row.adherence7d })
            }
          />
          <Text tone="secondary">{activityText(row)}</Text>
          <Text tone="secondary">
            {row.lastCheckinAt === null
              ? t('dashboard:client.noCheckin')
              : t('dashboard:client.lastCheckin', { date: formatLongDate(row.lastCheckinAt) })}
          </Text>
          {row.flags.length === 0 ? null : (
            <Box row wrap gap={3}>
              {row.flags.map((flag) => (
                <FlagBadge key={flag} flag={flag} text={flagText(flag, row)} />
              ))}
            </Box>
          )}
        </>
      ) : failure !== null ? (
        <Box gap={3}>
          <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t(`errors:${failure}`)}
          </Text>
          <Button
            testID="client-status-retry"
            variant="secondary"
            label={t('dashboard:retry')}
            onPress={() => {
              void query.refetch();
            }}
          />
        </Box>
      ) : (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('dashboard:client.loading')}
        </Text>
      )}
    </Card>
  );
}
