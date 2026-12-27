import { useRef, useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { useToast } from '@/features/feedback';
import { useOnboardingState } from '@/features/onboarding';
import { SyncHost, useGuardedSignOut } from '@/features/sync';
import { Button, Screen, Text } from '@/ui/primitives';

import { useAccountDeletion } from '../hooks/use-account-deletion';
import { DataExportCard } from './DataExportCard';

/**
 * Lo único que ve quien ha pedido borrar su cuenta, hasta que se borre (T9.4, ADR 0084): cuándo será, cómo cancelarlo y cómo llevarse antes
 * sus datos (ADR 0091). Al cancelarlo, la app vuelve sola a su zona.
 *
 * El cliente sigue con su sincronización en marcha (`SyncHost`): lo que registró antes de pedirlo termina de llegar, por si cancela, y al cerrar la
 * sesión se le pregunta por lo que no haya llegado y se borra del móvil, como en su zona.
 */
export function AccountLeavingScreen() {
  const { t } = useTranslation(['privacy']);
  const { state } = useOnboardingState();
  const { cancel, pending } = useAccountDeletion();
  const signOut = useGuardedSignOut();
  const { showError } = useToast();
  const sending = useRef(false);
  // Al cancelarlo la fecha desaparece antes que la pantalla: mientras se cierra, el título conserva la que tenía.
  const [opened] = useState(state?.deletesAt);
  const deletesAt = state?.deletesAt ?? opened ?? '';

  const send = async (): Promise<void> => {
    if (sending.current) {
      return;
    }
    sending.current = true;
    try {
      await cancel();
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void send();
        },
      });
    } finally {
      sending.current = false;
    }
  };

  return (
    <>
      {state?.role === 'client' ? <SyncHost /> : null}
      <Screen testID="account-leaving">
        <Text variant="title" accessibilityRole="header">
          {t('privacy:leaving.title', { date: formatLongDate(deletesAt) })}
        </Text>
        <Text>{t('privacy:leaving.body')}</Text>
        <Button
          testID="account-leaving-cancel"
          label={t('privacy:leaving.cancel')}
          loading={pending}
          disabled={signOut.pending}
          onPress={() => void send()}
          fullWidth
        />
        <Button
          testID="account-leaving-sign-out"
          variant="secondary"
          label={t('privacy:leaving.signOut')}
          loading={signOut.pending}
          disabled={pending}
          onPress={() => void signOut.run()}
          fullWidth
        />
        {state?.role ? <DataExportCard role={state.role} density="client" /> : null}
      </Screen>
    </>
  );
}
