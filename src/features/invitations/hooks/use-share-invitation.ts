import { useCallback } from 'react';
import { Share } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { useToast } from '@/features/feedback';

import { formatInvitationCode, type Invitation } from '../domain/invitation';

/**
 * Abre la hoja de compartir del sistema con el mensaje de la invitación (el código y su caducidad). El mensaje solo lleva el
 * código: ni el nombre del profesional ni datos del cliente. Cuando exista el enlace de invitación (T3.2) se añade aquí.
 * Cerrar la hoja sin elegir nada no es un fallo; que no se pueda abrir, sí (aviso con el texto del código `unknown`).
 */
export function useShareInvitation() {
  const { t } = useTranslation(['invitations']);
  const { showError } = useToast();

  return useCallback(
    (invitation: Invitation) => {
      const message = t('invitations:share.message', {
        code: formatInvitationCode(invitation.code),
        date: formatLongDate(invitation.expiresAt),
      });
      Share.share({ message }).catch((error: unknown) => {
        showError(error);
      });
    },
    [t, showError],
  );
}
