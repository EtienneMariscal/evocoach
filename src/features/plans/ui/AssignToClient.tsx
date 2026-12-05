import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button } from '@/ui/primitives';

/** «Asignar a un cliente» en una plantilla (T4.16, ADR 0043): abre la pantalla de asignar con esta plantilla. */
export function AssignToClient({ templateId }: { templateId: string }) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  return (
    <Button
      testID="assign-to-client"
      label={t('plans:assign.open')}
      onPress={() => {
        router.push(`/professional/plan/${templateId}/assign`);
      }}
    />
  );
}
