import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { discardPendingInvitation, useHasPendingInvitation } from '@/features/onboarding';
import { ReportPersonButton } from '@/features/reports';
import { Button, Card, Text } from '@/ui/primitives';

import type { MyProfessional } from '../domain/link';
import { useEndLinkFlow } from '../hooks/use-end-link';
import { useMyProfessional } from '../hooks/use-my-professional';

function LinkedCard({ link }: { link: MyProfessional }) {
  const { t } = useTranslation(['links']);

  // Quien ya tiene profesional no necesita el código de un enlace que abrió: se olvida (T3.3, ADR 0027). Depende de que haya
  // uno: un enlace abierto con esta tarjeta ya en pantalla lo guarda DESPUÉS de montarse, y debe borrarse igual.
  const hasPending = useHasPendingInvitation();
  useEffect(() => {
    if (hasPending) {
      discardPendingInvitation();
    }
  }, [hasPending]);

  // Dejar al profesional (T3.5, ADR 0028): confirma, termina el vínculo y la tarjeta se vuelve a leer sola («Aún no tienes
  // profesional»). Mientras se envía, el botón queda ocupado.
  const unlink = useEndLinkFlow();
  const unlinking = unlink.pendingLinkId === link.linkId;

  return (
    <Card>
      <Text variant="label" tone="secondary" accessibilityRole="header">
        {t('links:mine.title')}
      </Text>
      <Text variant="heading">{link.fullName}</Text>
      {link.businessName === null ? null : (
        <Text tone="secondary">{t('links:mine.business', { name: link.businessName })}</Text>
      )}
      <Text tone="secondary">
        {t('links:mine.since', { date: formatLongDate(link.startedAt) })}
      </Text>
      <Button
        variant="secondary"
        label={t('links:unlink.client.action')}
        loading={unlinking}
        onPress={() => {
          unlink.confirm({
            side: 'client',
            linkId: link.linkId,
            professionalName: link.fullName,
          });
        }}
      />
      <ReportPersonButton name={link.fullName} />
    </Card>
  );
}

function NoProfessionalCard() {
  const { t } = useTranslation(['links']);
  const router = useRouter();
  const fromLink = useHasPendingInvitation();

  return (
    <Card>
      <Text variant="heading" accessibilityRole="header">
        {t('links:none.title')}
      </Text>
      <Text tone="secondary">{t('links:none.description')}</Text>
      {fromLink ? <Text accessibilityLiveRegion="polite">{t('links:none.fromLink')}</Text> : null}
      <Button
        label={t('links:none.action')}
        onPress={() => {
          router.push('/client/invitation-code');
        }}
        fullWidth
      />
    </Card>
  );
}

/**
 * El vínculo del cliente, en «Hoy» (T3.3): su profesional, o cómo vincularse con uno si no tiene (por ejemplo, tras dejar al
 * anterior, T3.5). El nombre llega por la RPC `my_professional`. Mientras carga o si falla, lo dice con texto y, si falla,
 * ofrece «Reintentar».
 */
export function MyProfessionalCard() {
  const { t } = useTranslation(['links']);
  const link = useMyProfessional();
  useRefreshErrorToast(link);

  if (link.data !== undefined) {
    return link.data === null ? <NoProfessionalCard /> : <LinkedCard link={link.data} />;
  }

  return (
    <Card>
      <QueryStatus query={link} loadingMessage={t('links:loading')} retryLabel={t('links:retry')} />
    </Card>
  );
}
