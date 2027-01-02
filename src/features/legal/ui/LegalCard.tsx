import { useTranslation } from '@/core/i18n';
import { Card, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import { LegalLink } from './LegalLink';

/** La ayuda, los términos y la política de privacidad, en los ajustes de las dos zonas (T9.8 y T9.1). */
export function LegalCard({ density }: { density: Density }) {
  const { t } = useTranslation(['legal']);
  return (
    <Card density={density}>
      <Text variant="heading" accessibilityRole="header">
        {t('legal:title')}
      </Text>
      <LegalLink page="support" />
      <LegalLink page="terms" />
      <LegalLink page="privacy" />
    </Card>
  );
}
