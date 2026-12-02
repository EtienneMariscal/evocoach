import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { Box, Screen, Text } from '@/ui/primitives';

import type { AuthErrorCode } from '../domain/auth-error';

type AuthLayoutProps = {
  title: string;
  /** Una frase que explica qué se pide. */
  description?: string;
  children: ReactNode;
};

/** Marco común de las pantallas de acceso: título, explicación y el formulario debajo. */
export function AuthLayout({ title, description, children }: AuthLayoutProps) {
  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {description !== undefined ? <Text tone="secondary">{description}</Text> : null}
      <Box gap={4}>{children}</Box>
    </Screen>
  );
}

/**
 * El fallo de la última acción. Siempre sale el texto del código de error de la app (`errors:<código>`), nunca el mensaje del
 * servidor. Se anuncia al aparecer y el fallo no depende solo del color: es un texto.
 */
export function FormError({ code }: { code: AuthErrorCode | null }) {
  const { t } = useTranslation(['errors']);
  if (code === null) {
    return null;
  }
  return (
    <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {t(`errors:${code}`)}
    </Text>
  );
}
