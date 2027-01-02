import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button } from '@/ui/primitives';

/** Denuncia a la otra persona: el cliente a su profesional o, con `clientId`, el profesional a ese cliente (ADR 0113). */
export function ReportPersonButton({ name, clientId }: { name: string; clientId?: string }) {
  const { t } = useTranslation(['reports']);
  const router = useRouter();
  return (
    <Button
      testID="report-person"
      variant="ghost"
      label={t('reports:open.person')}
      accessibilityLabel={t('reports:open.personFor', { name })}
      onPress={() => {
        router.push(
          clientId === undefined
            ? '/client/report'
            : { pathname: '/professional/client/[id]/report', params: { id: clientId } },
        );
      }}
      fullWidth
    />
  );
}

/** Denuncia la foto de un cliente que el profesional tiene delante. */
export function ReportPhotoButton({ clientId, photoId }: { clientId: string; photoId: string }) {
  const { t } = useTranslation(['reports']);
  const router = useRouter();
  return (
    <Button
      testID="report-photo"
      variant="ghost"
      label={t('reports:open.photo')}
      onPress={() => {
        router.push({
          pathname: '/professional/client/[id]/report',
          params: { id: clientId, photoId },
        });
      }}
      fullWidth
    />
  );
}
