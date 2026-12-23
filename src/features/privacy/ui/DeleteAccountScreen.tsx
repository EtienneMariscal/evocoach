import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import type { Role } from '@/features/onboarding';
import { Button, Card, Checkbox, Screen, StackHeader, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import { useAccountDeletion } from '../hooks/use-account-deletion';

/** La entrada al borrado de la cuenta, al final de la pantalla de privacidad. */
export function DeleteAccountCard({ role, density }: { role: Role; density: Density }) {
  const { t } = useTranslation(['privacy']);
  const router = useRouter();
  return (
    <Card density={density} testID="delete-account-card">
      <Text variant="heading" accessibilityRole="header">
        {t('privacy:deletion.title')}
      </Text>
      <Text tone="secondary">{t('privacy:deletion.card')}</Text>
      <Button
        testID="delete-account-open"
        variant="secondary"
        label={t('privacy:deletion.open')}
        onPress={() => {
          router.push(
            role === 'client' ? '/client/delete-account' : '/professional/delete-account',
          );
        }}
      />
    </Card>
  );
}

/**
 * Pedir el borrado de la cuenta (T9.4, ADR 0084): qué pasa ya, qué pasa a los 14 días y una doble confirmación (la casilla y el aviso del sistema).
 * No manda a ningún sitio al terminar: la zona de la app se cierra sola y `AppNavigator` abre la de la cuenta en pausa.
 */
export function DeleteAccountScreen({ role }: { role: Role }) {
  const { t } = useTranslation(['privacy']);
  const density: Density = role === 'client' ? 'client' : 'pro';
  const { request, pending } = useAccountDeletion();
  const { showError } = useToast();
  const [understood, setUnderstood] = useState(false);
  // Un envío a la vez: `pending` llega con el siguiente dibujo y dos pulsaciones seguidas cabrían antes.
  const sending = useRef(false);

  const send = async (): Promise<void> => {
    if (sending.current) {
      return;
    }
    sending.current = true;
    try {
      await request();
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

  const confirm = (): void => {
    Alert.alert(t('privacy:deletion.confirm.title'), t('privacy:deletion.confirm.message'), [
      { text: t('privacy:deletion.confirm.cancel'), style: 'cancel' },
      {
        text: t('privacy:deletion.confirm.confirm'),
        style: 'destructive',
        onPress: () => {
          void send();
        },
      },
    ]);
  };

  return (
    <>
      <StackHeader title={t('privacy:deletion.title')} />
      <Screen density={density}>
        <Text>{t('privacy:deletion.intro')}</Text>
        <Card density={density}>
          <Text variant="heading" accessibilityRole="header">
            {t('privacy:deletion.now.title')}
          </Text>
          <Text>
            {role === 'client'
              ? t('privacy:deletion.now.client')
              : t('privacy:deletion.now.professional')}
          </Text>
        </Card>
        <Card density={density}>
          <Text variant="heading" accessibilityRole="header">
            {t('privacy:deletion.later.title')}
          </Text>
          <Text>
            {role === 'client'
              ? t('privacy:deletion.later.client')
              : t('privacy:deletion.later.professional')}
          </Text>
        </Card>
        <Checkbox
          testID="delete-account-understood"
          label={t('privacy:deletion.understood')}
          checked={understood}
          onCheckedChange={setUnderstood}
          disabled={pending}
        />
        <Button
          testID="delete-account-request"
          variant="danger"
          label={t('privacy:deletion.request')}
          disabled={!understood}
          loading={pending}
          onPress={confirm}
          fullWidth
        />
      </Screen>
    </>
  );
}
