import { Fragment, type ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { LegalLink } from '@/features/legal';
import { Box, Button, Card, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import type { Announcement } from '../domain/announcement';
import { useMarkAnnouncementRead, useUnreadAnnouncements } from '../hooks/use-announcements';

function AnnouncementCard({ notice, density }: { notice: Announcement; density: Density }) {
  const { t } = useTranslation(['announcements']);
  const { showError } = useToast();
  const { mutateAsync, isPending } = useMarkAnnouncementRead();

  const markRead = async (): Promise<void> => {
    try {
      await mutateAsync(notice.id);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void markRead();
        },
      });
    }
  };

  return (
    <Card density={density} testID="announcement">
      <Text variant="label" tone="secondary">
        {t('announcements:from')}
      </Text>
      <Text variant="heading" accessibilityRole="header">
        {notice.title}
      </Text>
      <Text>{notice.body}</Text>
      {notice.link === null ? null : (
        <Box align="flex-start">
          <LegalLink page={notice.link} />
        </Box>
      )}
      <Button
        testID="announcement-read"
        label={t('announcements:read')}
        accessibilityLabel={t('announcements:readFor', { title: notice.title })}
        loading={isPending}
        onPress={() => void markRead()}
        fullWidth
      />
    </Card>
  );
}

/**
 * Los avisos nuestros para todas las cuentas (ADR 0115), arriba de «Hoy» y del panel del profesional hasta que se pulsa «Entendido», que deja
 * anotado que se ha leído. Sin avisos, o si no se pueden leer, no ocupa nada: no es lo que la persona ha venido a ver.
 */
export function AnnouncementCards({
  density,
  separator,
}: {
  density: Density;
  /** Lo que va detrás de cada uno donde nadie más los separa, como en la cabecera de una lista. */
  separator?: ReactNode;
}) {
  const { data = [] } = useUnreadAnnouncements();
  return data.map((notice) => (
    <Fragment key={notice.id}>
      <AnnouncementCard notice={notice} density={density} />
      {separator}
    </Fragment>
  ));
}
