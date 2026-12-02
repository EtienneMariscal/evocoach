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
 *
 * `assetsReady` es `false` mientras falte algo más que el primer fotograma necesita (las fuentes del diseño): la sesión se lee
 * igualmente en paralelo, pero la pantalla de carga no se quita hasta que todo esté listo, para no enseñar un texto con la
 * fuente del sistema que cambia a la del diseño medio segundo después.
 */
export function SessionGate({
  children,
  assetsReady = true,
}: {
  children: ReactNode;
  assetsReady?: boolean;
}) {
  useSessionBootstrap();
  const status = useSessionStatus();

  useEffect(() => {
    if (status !== 'loading' && assetsReady) {
      releaseSplash();
    }
  }, [status, assetsReady]);

  if (status === 'loading' || !assetsReady) {
    return null;
  }
  if (status === 'failed') {
    return <BootFailed />;
  }
  return <>{children}</>;
}
