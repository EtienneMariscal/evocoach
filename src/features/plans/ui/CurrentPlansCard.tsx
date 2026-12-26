import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { queryFailureCode } from '@/core/query';
import { Box, Button, ListItem, Text } from '@/ui/primitives';

import { PLAN_KINDS } from '../domain/plan';
import { usePlans } from '../hooks/use-plans';
import { RowList } from './RowList';

/** La dieta y la rutina vigentes de un cliente, para el resumen de su ficha. Pulsar una la abre; si falta alguna, lo dice. */
export function CurrentPlansCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['plans', 'errors']);
  const router = useRouter();
  const plans = usePlans(clientId);
  const failure = queryFailureCode(plans);
  const kinds = { diet: t('plans:kinds.diet'), routine: t('plans:kinds.routine') };
  const missing = { diet: t('plans:current.noDiet'), routine: t('plans:current.noRoutine') };
  return (
    <Box gap={2} testID="client-current-plans">
      <Text variant="heading">{t('plans:current.title')}</Text>
      {failure !== null ? (
        <Box gap={3}>
          <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t(`errors:${failure}`)}
          </Text>
          <Button
            testID="current-plans-retry"
            variant="secondary"
            label={t('plans:panel.retry')}
            onPress={() => {
              void plans.refetch();
            }}
          />
        </Box>
      ) : plans.data === undefined ? (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('plans:panel.loading')}
        </Text>
      ) : (
        <RowList>
          {PLAN_KINDS.map((kind) => {
            const plan = plans.data.find((item) => item.kind === kind && item.status === 'active');
            return plan === undefined ? (
              <ListItem key={kind} testID={`current-plan-${kind}`} title={missing[kind]} />
            ) : (
              <ListItem
                key={kind}
                testID={`current-plan-${kind}`}
                title={plan.name}
                subtitle={kinds[kind]}
                accessibilityHint={t('plans:row.openHint')}
                onPress={() => {
                  router.push(`/professional/plan/${plan.id}`);
                }}
              />
            );
          })}
        </RowList>
      )}
    </Box>
  );
}
