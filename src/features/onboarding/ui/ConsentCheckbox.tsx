import type { LegalPage } from '@/core/config';
import { useTranslation } from '@/core/i18n';
import { LegalLink } from '@/features/legal';
import { Box, Checkbox } from '@/ui/primitives';

import type { ConsentPurpose } from '../domain/consents';

/** El texto al que se refiere cada casilla. */
const PAGE: Readonly<Partial<Record<ConsentPurpose, LegalPage>>> = {
  terms: 'terms',
  privacy_policy: 'privacy',
};

/** Una casilla y, si habla de un texto legal, el enlace para leerlo justo debajo. */
export function ConsentCheckbox({
  purpose,
  checked,
  disabled,
  onChange,
}: {
  purpose: ConsentPurpose;
  checked: boolean;
  disabled: boolean;
  onChange: (purpose: ConsentPurpose, checked: boolean) => void;
}) {
  const { t } = useTranslation(['onboarding']);
  const page = PAGE[purpose];

  return (
    <Box>
      <Checkbox
        testID={`consent-${purpose}`}
        label={t(`onboarding:consents.items.${purpose}.title`)}
        description={t(`onboarding:consents.items.${purpose}.description`)}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => {
          onChange(purpose, next);
        }}
      />
      {page === undefined ? null : (
        <Box align="flex-start">
          <LegalLink page={page} />
        </Box>
      )}
    </Box>
  );
}
