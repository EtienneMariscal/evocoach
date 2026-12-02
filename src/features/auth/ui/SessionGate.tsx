import { useEffect, type ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { Screen, Text } from '@/ui/primitives';

import { useBootFailureReason, useSessionStatus } from '../hooks/use-session';
import { useSessionBootstrap } from '../hooks/use-session-bootstrap';
import { releaseSplash } from './splash';

function BootFailed() {
  const { t } = useTranslation(['auth']);
  const reason = useBootFailureReason();

  return (
    <Screen>
      <Text variant="title">{t('auth:bootFailed.title')}</Text>
      <Text>{t('auth:bootFailed.message')}</Text>
      {__DEV__ && reason !== null ? (
        <Text variant="caption" tone="secondary" selectable>
          {reason}
        </Text>
      ) : null}
    </Screen>
  );
}

/**
 * Puerta de arranque de la app: inicia la sesión y no deja pasar a las pantallas hasta saber si la hay. Mientras tanto no
 * pinta nada y la pantalla de carga nativa (`holdSplash`) sigue puesta; al saberlo la quita. Va dentro del `ThemeProvider`.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  useSessionBootstrap();
  const status = useSessionStatus();

  useEffect(() => {
    if (status !== 'loading') {
      releaseSplash();
    }
  }, [status]);

  if (status === 'loading') {
    return null;
  }
  if (status === 'failed') {
    return <BootFailed />;
  }
  return <>{children}</>;
}
