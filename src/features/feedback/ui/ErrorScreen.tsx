import { toAppError } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { Button, Icon, Screen, Text } from '@/ui/primitives';

type ErrorScreenProps = {
  /** Lo que falló: se enseña el texto de su código, NUNCA su mensaje (puede repetir datos de la persona). */
  error: unknown;
  /** Vuelve a intentarlo. */
  onRetry: () => void;
};

/**
 * La pantalla de error de una zona o de toda la app (plan §3.6: «pantallas de error con acción»). Explica qué pasó con el
 * texto del código del error y ofrece reintentar; el fallo se anuncia al aparecer.
 */
export function ErrorScreen({ error, onRetry }: ErrorScreenProps) {
  const { t } = useTranslation(['feedback', 'errors']);
  const { userMessageKey } = toAppError(error);

  return (
    <Screen>
      <Icon name="alert" size="lg" tone="danger" />
      <Text variant="title" accessibilityRole="header">
        {t('feedback:error.title')}
      </Text>
      <Text tone="secondary" accessibilityRole="alert" accessibilityLiveRegion="polite">
        {t(userMessageKey)}
      </Text>
      <Button icon="refresh" label={t('feedback:error.retry')} onPress={onRetry} fullWidth />
    </Screen>
  );
}
