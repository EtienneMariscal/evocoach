import { useTranslation } from '@/core/i18n';

import { statusCount, type SyncStatus, type SyncStatusKind } from '../domain/sync-status';

/**
 * La marca de cada estado: el estado nunca va solo por color (`CLAUDE.md`, sistema de diseño), así que la insignia lleva además un
 * signo y un texto. El lector de pantalla lee el texto, no el signo (la insignia le da otro nombre).
 */
export const STATUS_MARKS: Record<SyncStatusKind, string> = {
  synced: '✓',
  syncing: '↻',
  pending: '…',
  waiting: '…',
  paused: '!',
  failed: '!',
};

/** Los textos de un estado de la sincronización: el corto de la insignia y el título y la explicación de la pantalla. */
export type StatusTexts = {
  readonly badge: string;
  readonly title: string;
  readonly description: string;
};

/** Da los textos de un estado, con el número de filas que corresponda (`statusCount`). */
export function useStatusTexts(): (status: SyncStatus) => StatusTexts {
  const { t } = useTranslation(['sync']);
  return (status) => {
    const count = statusCount(status) ?? 0;
    switch (status.kind) {
      case 'synced':
        return {
          badge: t('sync:badge.synced'),
          title: t('sync:status.synced.title'),
          description: t('sync:status.synced.description'),
        };
      case 'syncing':
        return {
          badge: t('sync:badge.syncing'),
          title: t('sync:status.syncing.title'),
          description: t('sync:status.syncing.description'),
        };
      case 'pending':
        return {
          badge: t('sync:badge.pending', { count }),
          title: t('sync:status.pending.title', { count }),
          description: t('sync:status.pending.description'),
        };
      case 'waiting':
        return {
          badge: t('sync:badge.waiting', { count }),
          title: t('sync:status.waiting.title', { count }),
          description: t('sync:status.waiting.description'),
        };
      case 'paused':
        return {
          badge: t('sync:badge.paused'),
          title: t('sync:status.paused.title'),
          description: t('sync:status.paused.description'),
        };
      case 'failed':
        return {
          badge: t('sync:badge.failed', { count }),
          title: t('sync:status.failed.title', { count }),
          description: t('sync:status.failed.description', { count }),
        };
    }
  };
}
