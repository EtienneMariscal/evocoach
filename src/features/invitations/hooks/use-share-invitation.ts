import { useCallback } from 'react';
import { Share } from 'react-native';

import { readInviteLinkHost } from '@/core/config';
import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { useToast } from '@/features/feedback';

import { buildInvitationLink, formatInvitationCode, type Invitation } from '../domain/invitation';

/**
 * Abre la hoja de compartir del sistema con el mensaje de la invitación: el enlace (solo si esta compilación tiene dominio
 * de enlaces, T3.2 / ADR 0026), el código y su caducidad. El mensaje solo lleva eso: ni el nombre del profesional ni datos
 * del cliente. El código va siempre, también con enlace: quien no pueda abrirlo lo escribe a mano.
 * Cerrar la hoja sin elegir nada no es un fallo; que no se pueda abrir, sí (aviso con el texto del código `unknown`).
 */
export function useShareInvitation() {
  const { t } = useTranslation(['invitations']);
  const { showError } = useToast();

  return useCallback(
    (invitation: Invitation) => {
      const code = formatInvitationCode(invitation.code);
      const date = formatLongDate(invitation.expiresAt);
      const host = readInviteLinkHost();
      const message =
        host === null
          ? t('invitations:share.message', { code, date })
          : t('invitations:share.messageWithLink', {
              code,
              date,
              link: buildInvitationLink(host, invitation.code),
            });
      Share.share({ message }).catch((error: unknown) => {
        showError(error);
      });
    },
    [t, showError],
  );
}
