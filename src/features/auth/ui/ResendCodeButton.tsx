import { useState } from 'react';

import type { AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { Box, Button, Text } from '@/ui/primitives';

import type { AuthResult } from '../domain/auth-result';
import { RESEND_COOLDOWN_SECONDS } from '../domain/credentials';
import { useCooldown } from '../hooks/use-cooldown';
import { FormError } from './AuthLayout';

type ResendCodeButtonProps = {
  /** Vuelve a mandar el código. */
  resend: () => Promise<AuthResult>;
  pending: boolean;
  error: AppErrorCode | null;
};

/**
 * «Reenviar código», con la espera que exige el servidor (60 s) a la vista: mientras corre, el botón está desactivado y
 * dice cuánto falta. El código acaba de enviarse al abrir la pantalla, así que la espera empieza ya.
 */
export function ResendCodeButton({ resend, pending, error }: ResendCodeButtonProps) {
  const { t } = useTranslation(['auth']);
  const { remaining, restart } = useCooldown(RESEND_COOLDOWN_SECONDS);
  const [sent, setSent] = useState(false);

  const onPress = () => {
    void resend().then((result) => {
      setSent(result.ok);
      if (result.ok) {
        restart();
      }
    });
  };

  return (
    <Box gap={2}>
      <Button
        variant="secondary"
        label={
          remaining > 0
            ? t('auth:verify.resendIn', { seconds: remaining })
            : t('auth:verify.resend')
        }
        onPress={onPress}
        disabled={remaining > 0}
        loading={pending}
        fullWidth
      />
      {sent ? (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('auth:verify.resent')}
        </Text>
      ) : null}
      <FormError code={error} />
    </Box>
  );
}
