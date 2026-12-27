import { useRef } from 'react';
import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { AccessLogCard } from '@/features/access';
import { QueryStatus, useRefreshErrorToast, useToast } from '@/features/feedback';
import type { Role } from '@/features/onboarding';
import { Button, Card, ListItem, Screen, StackHeader, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import {
  consentOverview,
  type ConsentChoice,
  type ConsentRecord,
  type RevocablePurpose,
} from '../domain/consent-status';
import { useChangeConsent, useConsents, type ConsentChange } from '../hooks/use-consents';
import { DataExportCard } from './DataExportCard';
import { DeleteAccountCard } from './DeleteAccountScreen';

type PurposeTexts = {
  readonly title: string;
  /** El mismo texto que leyó al decidirlo en el alta: es lo que consintió. */
  readonly description: string;
  readonly grant: string;
  readonly withdraw: string;
};

function usePurposeTexts(purpose: RevocablePurpose): PurposeTexts {
  const { t } = useTranslation(['privacy', 'onboarding']);
  switch (purpose) {
    case 'health_data':
      return {
        title: t('privacy:items.health_data.title'),
        description: t('onboarding:consents.items.health_data.description'),
        grant: t('privacy:items.health_data.grant'),
        withdraw: t('privacy:items.health_data.withdraw'),
      };
    case 'progress_photos':
      return {
        title: t('privacy:items.progress_photos.title'),
        description: t('onboarding:consents.items.progress_photos.description'),
        grant: t('privacy:items.progress_photos.grant'),
        withdraw: t('privacy:items.progress_photos.withdraw'),
      };
    case 'analytics':
      return {
        title: t('privacy:items.analytics.title'),
        description: t('onboarding:consents.items.analytics.description'),
        grant: t('privacy:items.analytics.grant'),
        withdraw: t('privacy:items.analytics.withdraw'),
      };
  }
}

function useStatusText({ status, at }: ConsentChoice): string {
  const { t } = useTranslation(['privacy']);
  const date = at === null ? '' : formatLongDate(at);
  switch (status) {
    case 'granted':
      return t('privacy:status.granted', { date });
    case 'refused':
      return t('privacy:status.refused', { date });
    case 'unanswered':
      return t('privacy:status.unanswered');
  }
}

function ChoiceCard({
  choice,
  density,
  busy,
  disabled,
  onChange,
}: {
  choice: ConsentChoice;
  density: Density;
  busy: boolean;
  disabled: boolean;
  onChange: (change: ConsentChange) => void;
}) {
  const { t } = useTranslation(['privacy']);
  const { purpose, status } = choice;
  const texts = usePurposeTexts(purpose);
  const statusText = useStatusText(choice);
  const granted = status === 'granted';
  return (
    <Card density={density} testID={`consent-${purpose}`}>
      <Text variant="heading" accessibilityRole="header">
        {texts.title}
      </Text>
      <Text tone="secondary">{texts.description}</Text>
      <Text
        variant="bodyStrong"
        accessibilityLiveRegion="polite"
        testID={`consent-status-${purpose}`}
      >
        {statusText}
      </Text>
      {purpose === 'progress_photos' && status === 'refused' ? (
        <Text testID="consent-photos-withheld">{t('privacy:items.progress_photos.withheld')}</Text>
      ) : null}
      <Button
        testID={`consent-action-${purpose}`}
        variant={granted ? 'secondary' : 'primary'}
        label={granted ? texts.withdraw : texts.grant}
        loading={busy}
        disabled={disabled}
        onPress={() => {
          onChange({ purpose, granted: !granted });
        }}
      />
    </Card>
  );
}

function AcceptedCard({
  accepted,
  density,
}: {
  accepted: readonly ConsentRecord[];
  density: Density;
}) {
  const { t } = useTranslation(['privacy']);
  if (accepted.length === 0) {
    return null;
  }
  return (
    <Card density={density} testID="consents-accepted">
      <Text variant="heading" accessibilityRole="header">
        {t('privacy:accepted.title')}
      </Text>
      <Text tone="secondary">{t('privacy:accepted.description')}</Text>
      {accepted.map(({ purpose, at }) => (
        <ListItem
          key={purpose}
          title={
            purpose === 'terms' ? t('privacy:accepted.terms') : t('privacy:accepted.privacyPolicy')
          }
          subtitle={t('privacy:accepted.at', { date: formatLongDate(at) })}
        />
      ))}
    </Card>
  );
}

/**
 * Los permisos que ha dado la persona, en las dos zonas (T9.2, ADR 0082): cada finalidad por separado, con lo que dijo y cuándo, y un botón para
 * darla o retirarla. Un toque basta, en los dos sentidos (retirar es tan fácil como dar, art. 7.3 del RGPD), salvo retirar los datos de salud:
 * termina el vínculo con el profesional y eso no se deshace, así que se dice antes lo que va a pasar.
 */
export function PrivacyScreen({ role }: { role: Role }) {
  const { t } = useTranslation(['privacy']);
  const density: Density = role === 'client' ? 'client' : 'pro';
  const consents = useConsents();
  useRefreshErrorToast(consents);
  const { change, pending } = useChangeConsent();
  const { showError } = useToast();
  // Un envío a la vez: `pending` llega con el siguiente dibujo y dos pulsaciones seguidas cabrían antes.
  const sending = useRef(false);

  const send = async (next: ConsentChange): Promise<void> => {
    if (sending.current) {
      return;
    }
    sending.current = true;
    try {
      await change(next);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void send(next);
        },
      });
    } finally {
      sending.current = false;
    }
  };

  const request = (next: ConsentChange): void => {
    if (next.purpose !== 'health_data' || next.granted) {
      void send(next);
      return;
    }
    Alert.alert(t('privacy:confirm.title'), t('privacy:confirm.message'), [
      { text: t('privacy:confirm.cancel'), style: 'cancel' },
      {
        text: t('privacy:confirm.confirm'),
        style: 'destructive',
        onPress: () => {
          void send(next);
        },
      },
    ]);
  };

  const overview = consents.data === undefined ? null : consentOverview(role, consents.data);
  return (
    <>
      <StackHeader title={t('privacy:title')} />
      <Screen density={density}>
        <Text>{t('privacy:description')}</Text>
        {overview === null ? (
          <QueryStatus
            query={consents}
            loadingMessage={t('privacy:loading')}
            retryLabel={t('privacy:retry')}
          />
        ) : (
          <>
            {overview.choices.map((choice) => (
              <ChoiceCard
                key={choice.purpose}
                choice={choice}
                density={density}
                busy={pending?.purpose === choice.purpose}
                disabled={pending !== null}
                onChange={request}
              />
            ))}
            <AcceptedCard accepted={overview.accepted} density={density} />
          </>
        )}
        {role === 'client' ? <AccessLogCard /> : null}
        <DataExportCard role={role} density={density} />
        <DeleteAccountCard role={role} density={density} />
      </Screen>
    </>
  );
}
