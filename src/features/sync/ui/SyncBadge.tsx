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

/** La marca de «No disponible»: la misma que la de lo que necesita a la persona. */
const UNAVAILABLE_MARK = STATUS_MARKS.failed;

/**
 * La insignia de sincronización de la cabecera de la zona del cliente (T6.9, ADR 0002): «Sincronizado», «Sincronizando», «3
 * pendientes», «2 en espera», «Sesión caducada» o «1 con error». Se actualiza sola y, al pulsarla, abre la pantalla de pendientes.
 * No se pinta hasta que se sabe el estado (la sesión de sincronización se abre al entrar en la zona). Si los registros del dispositivo no
 * se pueden abrir dice «No disponible»: es lo único que lo recuerda cuando el aviso ya se ha cerrado.
 */
export function SyncBadge() {
  const { t } = useTranslation(['sync']);
  const router = useRouter();
  const { status, failed } = useSyncStatus();
  const textsOf = useStatusTexts();

  if (status === null && !failed) {
    return null;
  }
  const badge = status === null ? t('sync:badge.unavailable') : textsOf(status).badge;
  return (
    <Button
      testID="sync-badge"
      oneLine
      variant={status === null ? 'danger' : VARIANTS[status.kind]}
      label={t('sync:badge.label', {
        mark: status === null ? UNAVAILABLE_MARK : STATUS_MARKS[status.kind],
        text: badge,
      })}
      accessibilityLabel={t('sync:badge.prefix', { status: badge })}
      accessibilityHint={t('sync:badge.hint')}
      onPress={() => {
        // `navigate` y no `push`: un segundo toque sobre la pantalla ya abierta no apila otra copia encima.
        router.navigate('/client/pending-sync');
      }}
    />
  );
}
