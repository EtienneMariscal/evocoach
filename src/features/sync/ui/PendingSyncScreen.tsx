import { useTranslation } from '@/core/i18n';
import type { OutboxEntry } from '@/core/offline';
import { formatLocalDay, formatLongDate, formatTime } from '@/core/utils/format-date';
import { ReadStatus } from '@/features/feedback';
import { Box, Button, Card, Screen, StackHeader, Text, type TextTone } from '@/ui/primitives';

import {
  canResolve,
  describeEntry,
  entryProgress,
  type EntryProgress,
  type EntryTitle,
} from '../domain/queue-entry';
import type { SyncStatusKind } from '../domain/sync-status';
import { useLastSynced } from '../hooks/use-last-synced';
import { usePendingSyncActions, type PendingSyncActions } from '../hooks/use-pending-sync-actions';
import { useQueueEntries, type QueueEntries } from '../hooks/use-queue-entries';
import { STATUS_MARKS, useStatusTexts } from './status-texts';

/** El tono del título de cada estado. Va además el signo y el texto: nunca solo color. */
const STATUS_TONES: Record<SyncStatusKind, TextTone> = {
  synced: 'success',
  syncing: 'info',
  pending: 'primary',
  waiting: 'warning',
  paused: 'danger',
  failed: 'danger',
};

const PROGRESS_TONES: Record<EntryProgress, TextTone> = {
  failed: 'danger',
  sending: 'info',
  retrying: 'warning',
  queued: 'secondary',
};

/** Los títulos de lo que se escribió, uno por tipo de fila (cada clave literal, para que el comprobador de textos las vea). */
function useEntryTitles(): Record<EntryTitle, string> {
  const { t } = useTranslation(['sync']);
  return {
    meal_done: t('sync:entry.title.meal_done'),
    meal_undone: t('sync:entry.title.meal_undone'),
    weight: t('sync:entry.title.weight'),
    measurement: t('sync:entry.title.measurement'),
    workout: t('sync:entry.title.workout'),
    workout_discarded: t('sync:entry.title.workout_discarded'),
    workout_set: t('sync:entry.title.workout_set'),
    workout_set_removed: t('sync:entry.title.workout_set_removed'),
    checkin: t('sync:entry.title.checkin'),
    unknown: t('sync:entry.title.unknown'),
  };
}

function useProgressTexts(): Record<EntryProgress, string> {
  const { t } = useTranslation(['sync']);
  return {
    queued: t('sync:entry.progress.queued'),
    sending: t('sync:entry.progress.sending'),
    retrying: t('sync:entry.progress.retrying'),
    failed: t('sync:entry.progress.failed'),
  };
}

const PROGRESS_MARKS: Record<EntryProgress, string> = {
  queued: '…',
  sending: '↻',
  retrying: '…',
  failed: '!',
};

type EntryCardProps = {
  entry: OutboxEntry;
  actions: PendingSyncActions;
  titles: Record<EntryTitle, string>;
  progressTexts: Record<EntryProgress, string>;
};

/** Una escritura guardada en el dispositivo: qué es, de qué día, en qué punto va y, si el servidor la rechazó, qué se puede hacer. */
function EntryCard({ entry, actions, titles, progressTexts }: EntryCardProps) {
  const { t } = useTranslation(['sync', 'errors']);
  const { title, localDate } = describeEntry(entry);
  const progress = entryProgress(entry);
  const details =
    localDate === null
      ? t('sync:entry.savedOn', { date: formatLongDate(new Date(entry.createdAt)) })
      : t('sync:entry.forDay', { date: formatLocalDay(localDate) });
  const reason = entry.lastError === null ? null : t(`errors:${entry.lastError}`);
  const busy = actions.busy !== null;
  const loading = actions.busy === entry.id;

  return (
    <Card testID={`pending-entry-${entry.id}`}>
      <Box gap={1}>
        <Text variant="bodyStrong">{titles[title]}</Text>
        <Text variant="secondary" tone="secondary">
          {details}
        </Text>
        <Box row gap={2}>
          <Box importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text variant="bodyStrong" tone={PROGRESS_TONES[progress]}>
              {PROGRESS_MARKS[progress]}
            </Text>
          </Box>
          <Box flex={1}>
            <Text tone={PROGRESS_TONES[progress]} variant="bodyStrong">
              {progressTexts[progress]}
            </Text>
          </Box>
        </Box>
        {reason === null ? null : (
          <Text variant="secondary" tone="secondary">
            {reason}
          </Text>
        )}
      </Box>
      {canResolve(entry) ? (
        <Box row wrap gap={2}>
          <Button
            testID={`pending-retry-${entry.id}`}
            variant="secondary"
            label={t('sync:entry.retry')}
            accessibilityLabel={t('sync:entry.retryLabel', { title: titles[title], details })}
            loading={loading}
            disabled={busy && !loading}
            onPress={() => {
              void actions.retry(entry.id);
            }}
          />
          <Button
            testID={`pending-discard-${entry.id}`}
            variant="ghost"
            label={t('sync:entry.discard')}
            accessibilityLabel={t('sync:entry.discardLabel', { title: titles[title], details })}
            disabled={busy}
            onPress={() => {
              void actions.discard(entry.id);
            }}
          />
        </Box>
      ) : null}
    </Card>
  );
}

function LastSynced() {
  const { t } = useTranslation(['sync']);
  const lastSynced = useLastSynced();
  return (
    <Box gap={1} testID="last-synced">
      <Text variant="secondary" tone="secondary">
        {t('sync:screen.lastSync.title')}
      </Text>
      <Text variant="bodyStrong">
        {lastSynced === null
          ? t('sync:screen.lastSync.never')
          : t('sync:screen.lastSync.at', {
              date: formatLongDate(lastSynced),
              time: formatTime(lastSynced),
            })}
      </Text>
    </Box>
  );
}

function Summary({ queue, actions }: { queue: QueueEntries; actions: PendingSyncActions }) {
  const { t } = useTranslation(['sync']);
  const textsOf = useStatusTexts();
  const { status } = queue;
  const texts = textsOf(status);

  return (
    <Card testID="sync-summary">
      <Box gap={2} accessibilityLiveRegion="polite">
        <Box row gap={2}>
          <Box importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text variant="heading" tone={STATUS_TONES[status.kind]}>
              {STATUS_MARKS[status.kind]}
            </Text>
          </Box>
          <Box flex={1}>
            <Text variant="heading" tone={STATUS_TONES[status.kind]} accessibilityRole="header">
              {texts.title}
            </Text>
          </Box>
        </Box>
        <Text tone="secondary">{texts.description}</Text>
      </Box>
      <LastSynced />
      <Button
        testID="sync-now"
        variant="secondary"
        label={t('sync:screen.syncNow')}
        accessibilityHint={t('sync:screen.syncNowHint')}
        loading={actions.busy === 'sync'}
        disabled={actions.busy !== null && actions.busy !== 'sync'}
        onPress={() => {
          void actions.syncNow();
        }}
      />
    </Card>
  );
}

/** Los registros del dispositivo no se han podido abrir o leer: qué significa y cómo volver a intentarlo. */
function Unavailable({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation(['sync']);
  return (
    <Card testID="pending-unavailable">
      <Text variant="heading" tone="danger" accessibilityRole="alert">
        {t('sync:screen.unavailable.title')}
      </Text>
      <Text accessibilityLiveRegion="polite">{t('sync:screen.unavailable.description')}</Text>
      <Button
        testID="pending-unavailable-retry"
        label={t('sync:screen.unavailable.retry')}
        onPress={onRetry}
      />
    </Card>
  );
}

/**
 * «Pendiente de sincronizar» (T6.9, ADR 0002 «Actualización (T6.9)»): cómo va la sincronización (con la última vez que se leyó el
 * servidor), «Sincronizar ahora» y las escrituras que hay en el dispositivo. Las rechazadas por el servidor van primero y se pueden
 * reintentar o descartar (con confirmación); las demás salen solas. No enseña el contenido de las filas, solo qué son y de qué día.
 */
export function PendingSyncScreen() {
  const { t } = useTranslation(['sync']);
  const { value: queue, failed, retry } = useQueueEntries();
  const actions = usePendingSyncActions();
  const titles = useEntryTitles();
  const progressTexts = useProgressTexts();

  return (
    <Screen density="client">
      <StackHeader title={t('sync:screen.title')} />
      {failed ? (
        <Unavailable onRetry={retry} />
      ) : queue === null ? (
        <ReadStatus
          failure={null}
          onRetry={retry}
          loadingMessage={t('sync:screen.loading')}
          retryLabel={t('sync:screen.unavailable.retry')}
        />
      ) : (
        <>
          <Summary queue={queue} actions={actions} />
          <Text variant="heading" accessibilityRole="header">
            {t('sync:screen.entries.title')}
          </Text>
          {queue.entries.length === 0 ? (
            <Text tone="secondary" testID="pending-empty">
              {t('sync:screen.entries.empty')}
            </Text>
          ) : (
            queue.entries.map((entry) => (
              <EntryCard
                key={entry.id}
                entry={entry}
                actions={actions}
                titles={titles}
                progressTexts={progressTexts}
              />
            ))
          )}
        </>
      )}
    </Screen>
  );
}
