import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { AppError } from '@/core/errors';
import { useToast } from '@/features/feedback';

import { parseInvitationLinkCode } from '../domain/invitation-link';
import { usePendingInvitation } from '../hooks/pending-invitation-store';

/**
 * La ruta `/invite/<código>` (T3.2): a donde llega el enlace de invitación, sea `evocoach://invite/<código>` o el App Link
 * `https://<dominio>/invite/<código>`. No es de ninguna zona (`AppNavigator` la deja abierta, como `/`): llega en frío con
 * el acceso aún sin resolver, así que no decide nada. Guarda el código, que el alta de cliente mostrará ya escrito, y deja
 * que el ancla lleve a la persona a donde le toque (acceso, alta o su zona). Un código que no es un código se avisa y se
 * descarta: el enlace pudo cortarse al copiarlo.
 */
export function InviteLinkScreen() {
  const { code: param } = useLocalSearchParams<{ code: string }>();
  const save = usePendingInvitation((state) => state.save);
  const { showError } = useToast();

  useEffect(() => {
    const code = parseInvitationLinkCode(param);
    if (code === null) {
      showError(new AppError('invitation_invalid'));
    } else {
      save(code);
    }
  }, [param, save, showError]);

  return <Redirect href="/" />;
}
