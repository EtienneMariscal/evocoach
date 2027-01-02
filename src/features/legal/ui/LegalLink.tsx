import { Linking } from 'react-native';

import { LEGAL_PAGE_URL, type LegalPage } from '@/core/config';
import { AppError } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Button } from '@/ui/primitives';

/** Abre en el navegador una página de la web de evocoach: los términos, la política de privacidad o la ayuda (T9.8 y T9.1). */
export function LegalLink({ page }: { page: LegalPage }) {
  const { t } = useTranslation(['legal']);
  const { showError } = useToast();
  const labels: Record<LegalPage, string> = {
    terms: t('legal:pages.terms'),
    privacy: t('legal:pages.privacy'),
    support: t('legal:pages.support'),
  };
  return (
    <Button
      testID={`legal-${page}`}
      variant="ghost"
      label={labels[page]}
      accessibilityHint={t('legal:hint')}
      onPress={() => {
        Linking.openURL(LEGAL_PAGE_URL[page]).catch(() => {
          showError(new AppError('unknown'));
        });
      }}
    />
  );
}
