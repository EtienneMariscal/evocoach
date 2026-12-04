import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { Screen, Text } from '@/ui/primitives';

import { PlansPanel } from './PlansPanel';

type Props = {
  /** El selector de sección de la Biblioteca. */
  switcher: ReactNode;
};

/** La sección «Plantillas» de la Biblioteca (T4.7): los planes del profesional que no son de ningún cliente. */
export function TemplatesScreen({ switcher }: Props) {
  const { t } = useTranslation(['plans']);
  return (
    <Screen density="pro">
      {switcher}
      <Text tone="secondary">{t('plans:templates.intro')}</Text>
      <PlansPanel clientId={null} />
    </Screen>
  );
}
