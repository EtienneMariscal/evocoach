import { useTranslation } from '@/core/i18n';
import { Avatar, Box, Card, Column, Text } from '@/ui/primitives';

import type { DashboardRow } from '../domain/dashboard';
import { AdherenceMark } from './AdherenceRing';
import { FlagBadge, useActivityText, useFlagText } from './DashboardParts';

type ClientStatusRowProps = {
  row: DashboardRow;
  onOpen: (row: DashboardRow) => void;
};

/**
 * Un cliente del Panel o de la lista de clientes (ADR 0106): sus iniciales, su nombre, cuánto hace de su última actividad, adherencia con su anillo y las banderas que tiene. Toda la tarjeta abre su
 * ficha; para el lector de pantalla es un solo botón con una frase que lo dice todo.
 */
export function ClientStatusRow({ row, onOpen }: ClientStatusRowProps) {
  const { t } = useTranslation(['dashboard']);
  const activityText = useActivityText();
  const flagText = useFlagText();
  const name = row.fullName ?? t('dashboard:row.unnamed');
  const activity = activityText(row);
  const adherence =
    row.adherence7d === null
      ? t('dashboard:row.noAdherence')
      : t('dashboard:row.adherencePercent', { percent: row.adherence7d });
  const flags = row.flags.map((flag) => ({ flag, text: flagText(flag, row) }));
  const label =
    flags.length === 0
      ? t('dashboard:row.a11y', { name, activity, adherence })
      : t('dashboard:row.a11yFlags', {
          name,
          activity,
          adherence,
          flags: flags.map((item) => item.text).join('. '),
        });

  return (
    <Card
      density="pro"
      testID={`dashboard-row-${row.clientId}`}
      accessibilityLabel={label}
      accessibilityHint={t('dashboard:row.openHint')}
      onPress={() => {
        onOpen(row);
      }}
    >
      <Box row wrap align="center" gap={3}>
        <Avatar name={row.fullName} />
        <Column min="text">
          <Box gap={1}>
            <Text variant="bodyStrong">{name}</Text>
            <Text variant="secondary" tone="secondary">
              {activity}
            </Text>
          </Box>
        </Column>
        <Box align="flex-end">
          <Box row align="center" gap={2}>
            {row.adherence7d === null ? null : <AdherenceMark percent={row.adherence7d} />}
            <Text variant="bodyStrong" numeric testID={`dashboard-adherence-${row.clientId}`}>
              {adherence}
            </Text>
          </Box>
          <Text variant="caption" tone="secondary">
            {t('dashboard:row.adherence')}
          </Text>
        </Box>
      </Box>
      {flags.length === 0 ? null : (
        <Box row wrap gap={3}>
          {flags.map((item) => (
            <FlagBadge key={item.flag} flag={item.flag} text={item.text} />
          ))}
        </Box>
      )}
    </Card>
  );
}
