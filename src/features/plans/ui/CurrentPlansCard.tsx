import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Box, ListItem, RowList, Text } from '@/ui/primitives';

import { PLAN_KINDS } from '../domain/plan';
import { usePlans } from '../hooks/use-plans';

/** La dieta y la rutina vigentes de un cliente, para el resumen de su ficha. Pulsar una la abre; si falta alguna, lo dice. */
export function CurrentPlansCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const plans = usePlans(clientId);
  useRefreshErrorToast(plans);
  const kinds = { diet: t('plans:kinds.diet'), routine: t('plans:kinds.routine') };
  const missing = { diet: t('plans:current.noDiet'), routine: t('plans:current.noRoutine') };
  return (
    <Box gap={2} testID="client-current-plans">
      <Text variant="heading">{t('plans:current.title')}</Text>
      {plans.data === undefined ? (
        <QueryStatus
          query={plans}
          loadingMessage={t('plans:panel.loading')}
          retryLabel={t('plans:panel.retry')}
          retryTestID="current-plans-retry"
        />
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
