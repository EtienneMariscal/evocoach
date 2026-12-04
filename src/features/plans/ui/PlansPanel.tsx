import { useRouter } from 'expo-router';
import { Fragment } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { formatLongDate } from '@/core/utils/format-date';
import { Box, Button, ListItem, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

import { sortPlans, type PlanKind, type PlanStatus, type PlanSummary } from '../domain/plan';
import { usePlans } from '../hooks/use-plans';

const useStyles = createStyles((theme) => ({
  list: { overflow: 'hidden' },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

type RowProps = {
  plan: PlanSummary;
};

/** Una fila de plan: abre su estructura (T4.8). El estado va en texto, no solo en color. */
function PlanRow({ plan }: RowProps) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const kinds: Record<PlanKind, string> = {
    diet: t('plans:kinds.diet'),
    routine: t('plans:kinds.routine'),
  };
  const statuses: Record<PlanStatus, string> = {
    draft: t('plans:statuses.draft'),
    active: t('plans:statuses.active'),
    archived: t('plans:statuses.archived'),
  };
  return (
    <ListItem
      testID={`plan-${plan.id}`}
      title={plan.name}
      subtitle={t('plans:row.subtitle', {
        kind: kinds[plan.kind],
        status: statuses[plan.status],
        date: formatLongDate(plan.updatedAt),
      })}
      onPress={() => {
        router.push(`/professional/plan/${plan.id}`);
      }}
      accessibilityHint={t('plans:row.openHint')}
    />
  );
}

type Props = {
  /** El cliente cuyos planes se enseñan, o `null` para las plantillas del profesional. */
  clientId: string | null;
};

/**
 * Los planes de un cliente (pestaña «Planes» de su ficha) o las plantillas del profesional (sección de la Biblioteca), T4.7. El
 * botón «Nuevo plan» abre el alta de un plan VACÍO, que nace en borrador (ADR 0034). La lista va ordenada: el activo, los
 * borradores y los archivados; dentro de cada grupo, el más reciente primero. No se virtualiza: el repositorio trae como mucho 200.
 */
export function PlansPanel({ clientId }: Props) {
  const { t } = useTranslation(['plans', 'errors']);
  const theme = useTheme();
  const router = useRouter();
  const styles = useStyles();
  const plans = usePlans(clientId);
  const isTemplates = clientId === null;

  const failure: AppErrorCode | null = plans.isError
    ? mapSupabaseError(plans.error).code
    : plans.data === undefined && isWaitingForNetwork(plans)
      ? 'network'
      : null;

  const newButton = (
    <Button
      testID="plans-new"
      label={isTemplates ? t('plans:panel.newTemplate') : t('plans:panel.new')}
      onPress={() => {
        router.push(
          clientId === null
            ? '/professional/plan/new'
            : { pathname: '/professional/plan/new', params: { clientId } },
        );
      }}
      fullWidth
    />
  );

  const errorBlock =
    failure === null ? null : (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${failure}`)}
        </Text>
        <Button
          variant="secondary"
          label={t('plans:panel.retry')}
          onPress={() => {
            void plans.refetch();
          }}
        />
      </Box>
    );

  if (plans.data === undefined) {
    return (
      <Box gap={3} testID="plans-panel">
        {newButton}
        {errorBlock ?? (
          <Box row align="center" gap={3}>
            <ActivityIndicator color={theme.color.brand.primary} />
            <Text tone="secondary" accessibilityLiveRegion="polite">
              {t('plans:panel.loading')}
            </Text>
          </Box>
        )}
      </Box>
    );
  }

  const sorted = sortPlans(plans.data);
  return (
    <Box gap={3} testID="plans-panel">
      {newButton}
      {errorBlock}
      {sorted.length === 0 ? (
        <Text tone="secondary">
          {isTemplates ? t('plans:panel.empty.templates') : t('plans:panel.empty.client')}
        </Text>
      ) : (
        <>
          <Text tone="secondary" accessibilityLiveRegion="polite">
            {t('plans:panel.count', { count: sorted.length })}
          </Text>
          <Box bordered radius="lg" background="surface" style={styles.list}>
            {sorted.map((plan, index) => (
              <Fragment key={plan.id}>
                {index === 0 ? null : <View style={styles.separator} />}
                <PlanRow plan={plan} />
              </Fragment>
            ))}
          </Box>
        </>
      )}
    </Box>
  );
}
