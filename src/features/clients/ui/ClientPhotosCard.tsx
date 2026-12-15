import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button, Card, Text } from '@/ui/primitives';

/**
 * La entrada a las fotos de progreso del cliente, en su pestaña «Seguimiento» (T7.5, ADR 0062). Solo lleva a la lista: no lee ninguna
 * foto ni pide ningún archivo hasta que el profesional abre una, y avisa de que cada foto que se abre queda registrada. Las pantallas
 * son de `features/photos` (esta feature no las importa: la ruta es lo que las une).
 */
export function ClientPhotosCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['clients']);
  const router = useRouter();
  return (
    <Card density="pro" testID="client-photos-card">
      <Text variant="heading">{t('clients:detail.photos.title')}</Text>
      <Text tone="secondary">{t('clients:detail.photos.description')}</Text>
      <Button
        testID="client-photos-open"
        variant="secondary"
        label={t('clients:detail.photos.open')}
        accessibilityHint={t('clients:detail.photos.openHint')}
        onPress={() => {
          router.push({ pathname: '/professional/client/[id]/photos', params: { id: clientId } });
        }}
      />
    </Card>
  );
}
