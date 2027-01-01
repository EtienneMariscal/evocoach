import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Box, Button, ScreenFooter } from '@/ui/primitives';

import { clientPlanActions } from '../domain/client-plan-actions';
import { usePlans } from '../hooks/use-plans';

/** Los botones fijos de la ficha de un cliente (ADR 0108): editar sus planes vigentes, seguir con su borrador o crearle uno. Hasta saber cuáles tiene no sale. */
export function ClientPlanFooter({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const plans = usePlans(clientId);
  if (plans.data === undefined) {
    return null;
  }
  return (
    <ScreenFooter testID="client-plan-footer">
      {clientPlanActions(plans.data).map((action) => {
        if (action.kind === 'create') {
          return (
            <Box key="create" flex={1}>
              <Button
                testID="client-plan-create"
                icon="plus"
                label={t('plans:client.create')}
                onPress={() => {
                  router.push({ pathname: '/professional/plan/new', params: { clientId } });
                }}
                oneLine
              />
            </Box>
          );
        }
        const { plan } = action;
        const label =
          action.kind === 'draft'
            ? t('plans:client.editDraft')
            : action.planKind === 'diet'
              ? t('plans:client.editDiet')
              : t('plans:client.editRoutine');
        return (
          <Box key={plan.id} flex={1}>
            <Button
              testID={`client-plan-edit-${plan.id}`}
              icon="edit"
              label={label}
              accessibilityLabel={t('plans:client.editFor', { action: label, name: plan.name })}
              onPress={() => {
                router.push(`/professional/plan/${plan.id}`);
              }}
              oneLine
            />
          </Box>
        );
      })}
    </ScreenFooter>
  );
}
