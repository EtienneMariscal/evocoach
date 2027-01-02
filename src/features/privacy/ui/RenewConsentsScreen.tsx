import { useRef, useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { useIsOnline } from '@/core/query';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';
import {
  ConsentCheckbox,
  consentsToRenew,
  useOnboardingState,
  type ConsentChoices,
  type ConsentPurpose,
} from '@/features/onboarding';
import { SyncHost, useGuardedSignOut } from '@/features/sync';
import { Box, Button, Card, Screen, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import { isRevocable, renewedAnswers } from '../domain/consent-status';
import { useConfirmHealthWithdrawal } from '../hooks/use-confirm-health-withdrawal';
import { useRenewConsents } from '../hooks/use-consents';
import { useRenewalStore } from '../hooks/use-renewal-due';
import { DataExportCard } from './DataExportCard';
import { DeleteAccountCard } from './DeleteAccountScreen';

/** Sin red, o si no se ha podido guardar, se deja seguir: puede ser a mitad de un entreno, y un fallo nuestro no le cierra la app a nadie. */
function PostponeCard({ density }: { density: Density }) {
  const { t } = useTranslation(['privacy']);
  const userId = useSessionUser()?.id ?? null;
  return (
    <Card density={density}>
      <Text accessibilityLiveRegion="polite">{t('privacy:renewal.unavailable')}</Text>
      <Button
        testID="renewal-postpone"
        variant="secondary"
        label={t('privacy:renewal.postpone')}
        onPress={() => {
          useRenewalStore.setState({ postponedBy: userId });
        }}
        fullWidth
      />
    </Card>
  );
}

/**
 * Lo único que ve quien aceptó una versión anterior de los términos, de la política o de un permiso, hasta que conteste (ADR 0114). Nada sale
 * marcado. Los términos y la política hacen falta para seguir; un permiso sin marcar queda retirado. Quien no esté de acuerdo puede llevarse sus
 * datos, borrar la cuenta o cerrar la sesión. Al contestar, la app vuelve sola a su zona.
 *
 * El cliente sigue con su sincronización en marcha (`SyncHost`), como en la cuenta en pausa.
 */
export function RenewConsentsScreen() {
  const { t } = useTranslation(['privacy']);
  const { state } = useOnboardingState();
  const role = state?.role ?? null;
  const due = role === null ? [] : consentsToRenew(role, state?.consents);
  // Al contestar no queda nada que preguntar antes de que la pantalla se cierre: mientras tanto, conserva lo que preguntó.
  const [opened] = useState(due);
  const asked = due.length > 0 ? due : opened;
  const acceptances = asked.filter((purpose) => !isRevocable(purpose));
  const permissions = asked.filter(isRevocable);

  const [choices, setChoices] = useState<ConsentChoices>({});
  const { renew, pending, failed } = useRenewConsents();
  const confirmWithdrawal = useConfirmHealthWithdrawal();
  const signOut = useGuardedSignOut();
  const { showError } = useToast();
  const online = useIsOnline();
  // Un envío a la vez: `pending` llega con el siguiente dibujo y dos pulsaciones seguidas cabrían antes.
  const sending = useRef(false);

  const answers = renewedAnswers(asked, choices);
  const send = async (): Promise<void> => {
    if (sending.current) {
      return;
    }
    sending.current = true;
    try {
      await renew(answers);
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
  const submit = (): void => {
    if (answers.some(({ purpose, granted }) => purpose === 'health_data' && !granted)) {
      confirmWithdrawal(() => {
        void send();
      });
      return;
    }
    void send();
  };

  if (role === null) {
    return null;
  }
  const density: Density = role === 'client' ? 'client' : 'pro';
  const renderGroup = (purposes: readonly ConsentPurpose[]) =>
    purposes.map((purpose) => (
      <ConsentCheckbox
        key={purpose}
        purpose={purpose}
        checked={choices[purpose] === true}
        disabled={pending}
        onChange={(changed, checked) => {
          setChoices((current) => ({ ...current, [changed]: checked }));
        }}
      />
    ));
  return (
    <>
      {role === 'client' ? <SyncHost /> : null}
      <Screen density={density} testID="renew-consents">
        <Text variant="title" accessibilityRole="header">
          {t('privacy:renewal.title')}
        </Text>
        <Text>{t('privacy:renewal.body')}</Text>
        {online && !failed ? null : <PostponeCard density={density} />}
        {acceptances.length > 0 ? <Box gap={1}>{renderGroup(acceptances)}</Box> : null}
        {permissions.length > 0 ? (
          <Box gap={1}>
            <Text variant="label">{t('privacy:renewal.permissions')}</Text>
            <Text tone="secondary">{t('privacy:renewal.permissionsHint')}</Text>
            {renderGroup(permissions)}
          </Box>
        ) : null}
        <Button
          testID="renewal-submit"
          label={t('privacy:renewal.submit')}
          disabled={!acceptances.every((purpose) => choices[purpose] === true)}
          loading={pending}
          onPress={submit}
          fullWidth
        />
        <Text tone="secondary">{t('privacy:renewal.decline')}</Text>
        <DataExportCard role={role} density={density} />
        <DeleteAccountCard density={density} href="/renewal/delete-account" />
        <Button
          testID="renewal-sign-out"
          variant="secondary"
          label={t('privacy:leaving.signOut')}
          loading={signOut.pending}
          disabled={pending}
          onPress={() => void signOut.run()}
          fullWidth
        />
      </Screen>
    </>
  );
}
