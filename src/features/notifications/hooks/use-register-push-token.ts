import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { logger } from '@/core/logging';
import { getPushPermission } from '@/core/notifications';
import { useSessionUser } from '@/features/auth';

import { usePushRegistration } from './push-registration-store';
import { registerPushToken } from './register-push-token';

/**
 * Mantiene registrado el dispositivo de la cuenta con sesión (T8.5, ADR 0074): al entrar, y cada vez que la app vuelve a primer plano, si
 * el permiso de los avisos YA está concedido, registra el token (salvo con el token ya revocado por un cierre de sesión en marcha). Nunca pide el permiso: eso lo hace
 * la tarjeta de los ajustes, en su contexto. Sin sesión no hay nada registrado y se vacía lo que hubiera en memoria. Un fallo no se enseña
 * (la tarjeta de ajustes dice «no se ha podido» y deja reintentar): se registra sin datos.
 */
export function useRegisterPushToken(): void {
  const userId = useSessionUser()?.id;
  const { t } = useTranslation(['notifications']);
  const channelName = t('notifications:channel.name');

  useEffect(() => {
    if (userId === undefined) {
      usePushRegistration.getState().reset();
      return undefined;
    }
    let cancelled = false;
    const ensure = async (): Promise<void> => {
      const { userId: current, status } = usePushRegistration.getState();
      // «revoked» es un cierre de sesión en marcha (el token ya se revocó): no se vuelve a registrar mientras tanto.
      if (
        current === userId &&
        (status === 'registering' || status === 'registered' || status === 'revoked')
      ) {
        return;
      }
      try {
        if ((await getPushPermission()) !== 'granted' || cancelled) {
          return;
        }
        await registerPushToken(userId, channelName);
      } catch (error) {
        logger.warn('notifications.register_failed', error);
      }
    };
    void ensure();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void ensure();
      }
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [userId, channelName]);
}
