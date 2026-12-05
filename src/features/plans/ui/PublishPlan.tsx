import { useState } from 'react';
import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Text } from '@/ui/primitives';

import type { PlanSummary } from '../domain/plan';
import { planLifecycle, type PublishAction } from '../domain/plan-lifecycle';
import { useArchivePlan, usePublishPlan } from '../hooks/use-plans';

type Props = {
  plan: PlanSummary;
};

/**
 * Publicar y archivar el plan de un cliente (T4.17, ADR 0044). Un borrador se PUBLICA (pasa a activo, archiva el vigente anterior
 * de ese tipo y avisa al cliente); un plan activo permite PUBLICAR LOS CAMBIOS (el cliente ya los ve, pero así recibe el aviso y el
 * plan sube de versión) o ARCHIVARLO (pasa al histórico y ya no se edita). Cada paso pide confirmación: avisa a otra persona o no se
 * deshace. Una plantilla, un plan archivado o uno sin permiso no muestran nada (`planLifecycle`). El éxito se ve en el estado del
 * plan, que se refresca solo, y en un mensaje; un fallo sale como aviso con «Reintentar» aunque la persona ya haya salido de la
 * pantalla (`mutateAsync`: los callbacks de `mutate` no se ejecutan tras desmontarse).
 */
export function PublishPlan({ plan }: Props) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const publish = usePublishPlan(plan.id);
  const archive = useArchivePlan(plan.id);
  const [done, setDone] = useState<PublishAction | null>(null);
  const lifecycle = planLifecycle(plan);

  if (lifecycle.publish === null && !lifecycle.archive) {
    return null;
  }
  const busy = publish.isPending || archive.isPending;
  const first = lifecycle.publish === 'first';

  const run = async (action: 'publish' | 'archive') => {
    const kind = lifecycle.publish;
    // El mensaje de la acción anterior no vale para esta: si falla, no debe quedar «publicado» a la vista.
    setDone(null);
    try {
      if (action === 'publish') {
        await publish.mutateAsync();
        setDone(kind);
      } else {
        await archive.mutateAsync();
        setDone(null);
      }
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void run(action);
        },
      });
    }
  };

  const confirmPublish = () => {
    Alert.alert(
      first ? t('plans:publish.firstTitle') : t('plans:publish.changesTitle'),
      first ? t('plans:publish.firstMessage') : t('plans:publish.changesMessage'),
      [
        { text: t('plans:publish.cancel'), style: 'cancel' },
        {
          text: t('plans:publish.confirm'),
          onPress: () => {
            void run('publish');
          },
        },
      ],
    );
  };

  const confirmArchive = () => {
    Alert.alert(t('plans:publish.archiveTitle'), t('plans:publish.archiveMessage'), [
      { text: t('plans:publish.cancel'), style: 'cancel' },
      {
        text: t('plans:publish.archiveConfirm'),
        style: 'destructive',
        onPress: () => {
          void run('archive');
        },
      },
    ]);
  };

  return (
    <Box gap={2} testID="publish-plan-block">
      <Text tone="secondary">
        {first ? t('plans:publish.draftHint') : t('plans:publish.activeHint')}
      </Text>
      {lifecycle.publish !== null ? (
        <Button
          testID="publish-plan"
          label={first ? t('plans:publish.publish') : t('plans:publish.publishChanges')}
          onPress={confirmPublish}
          loading={publish.isPending}
          disabled={busy}
        />
      ) : null}
      {lifecycle.archive ? (
        <Button
          testID="archive-plan"
          variant="secondary"
          label={t('plans:publish.archive')}
          onPress={confirmArchive}
          loading={archive.isPending}
          disabled={busy}
        />
      ) : null}
      {done !== null ? (
        <Text testID="publish-plan-done" accessibilityLiveRegion="polite">
          {done === 'first' ? t('plans:publish.donePublished') : t('plans:publish.doneChanges')}
        </Text>
      ) : null}
    </Box>
  );
}
