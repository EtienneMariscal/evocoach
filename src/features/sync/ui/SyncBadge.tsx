import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button, type ButtonVariant } from '@/ui/primitives';

import type { SyncStatusKind } from '../domain/sync-status';
import { useSyncStatus } from '../hooks/use-sync-status';
import { STATUS_MARKS, useStatusTexts } from './status-texts';

/**
 * El énfasis de cada estado: lo normal discreto (solo texto), lo que está esperando con contorno y lo que necesita a la persona
 * (sesión caducada, registros rechazados) lleno. Nunca es lo único que distingue: va el signo y el texto.
 */
const VARIANTS: Record<SyncStatusKind, ButtonVariant> = {
  synced: 'ghost',
  syncing: 'ghost',
  pending: 'secondary',
  waiting: 'secondary',
  paused: 'danger',
  failed: 'danger',
};

/**
 * La insignia de sincronización de la cabecera de la zona del cliente (T6.9, ADR 0002): «Sincronizado», «Sincronizando», «3
 * pendientes», «2 en espera», «Sesión caducada» o «1 con error». Se actualiza sola y, al pulsarla, abre la pantalla de pendientes.
 * No se pinta hasta que se sabe el estado (la sesión de sincronización se abre al entrar en la zona).
 */
export function SyncBadge() {
  const { t } = useTranslation(['sync']);
  const router = useRouter();
  const status = useSyncStatus();
  const textsOf = useStatusTexts();

  if (status === null) {
    return null;
  }
  const { badge } = textsOf(status);
  return (
    <Button
      testID="sync-badge"
      variant={VARIANTS[status.kind]}
      label={t('sync:badge.label', { mark: STATUS_MARKS[status.kind], text: badge })}
      accessibilityLabel={t('sync:badge.prefix', { status: badge })}
      accessibilityHint={t('sync:badge.hint')}
      onPress={() => {
        // `navigate` y no `push`: un segundo toque sobre la pantalla ya abierta no apila otra copia encima.
        router.navigate('/client/pending-sync');
      }}
    />
  );
}
