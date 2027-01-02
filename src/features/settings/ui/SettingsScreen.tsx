import { Link } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { useSessionUser } from '@/features/auth';
import { InactivityThresholdCard } from '@/features/dashboard';
import { LegalCard } from '@/features/legal';
import { NotificationPreferencesCard, NotificationsCard } from '@/features/notifications';
import { PrivacyCard } from '@/features/privacy';
import { RemindersCard } from '@/features/reminders';
import { useGuardedSignOut } from '@/features/sync';
import { Box, Button, Card, ListItem, RadioOption, Screen, Text } from '@/ui/primitives';
import { useThemePreference, type Density } from '@/ui/theme';

/**
 * Los ajustes de cada zona (T2.12): apariencia (tema), idioma y cuenta (cerrar sesión). Es la misma pantalla para las dos
 * zonas; solo cambia la densidad (`pro` o `client`).
 *
 * El tema se guarda en el dispositivo cada vez que se cambia (`ThemeProvider` avisa y `_layout.tsx` lo persiste), así que no
 * hay botón de guardar. El idioma es solo informativo mientras la app esté únicamente en español (fase 2: catalán e inglés).
 * `children` son los ajustes propios de un rol (los del profesional, T8.4), que van arriba; los avisos (T8.5) y la
 * privacidad (T9.2) son de los dos roles, y qué se enseña a cada uno lo decide `role`.
 *
 * «Cerrar sesión» se queda al final: es donde lo busca la gente y el flujo E2E que la cierra.
 */
export function SettingsScreen({
  density,
  role,
  children,
}: {
  density: Density;
  role: ComponentProps<typeof NotificationPreferencesCard>['role'];
  children?: ReactNode;
}) {
  const { t } = useTranslation(['settings']);
  const { preference, setPreference } = useThemePreference();
  const user = useSessionUser();
  // Cierra la sesión avisando de lo que aún no está en el servidor (T6.10): el profesional no tiene cola y cierra tal cual.
  const signOut = useGuardedSignOut();

  return (
    <Screen density={density}>
      {children}
      <NotificationsCard density={density} />
      <NotificationPreferencesCard density={density} role={role} />
      <PrivacyCard density={density} role={role} />
      <Card density={density}>
        <Text variant="heading" accessibilityRole="header">
          {t('settings:appearance.title')}
        </Text>
        <Box accessibilityRole="radiogroup" accessibilityLabel={t('settings:appearance.title')}>
          <RadioOption
            testID="theme-system"
            label={t('settings:appearance.system')}
            description={t('settings:appearance.systemHint')}
            selected={preference === 'system'}
            onSelect={() => {
              setPreference('system');
            }}
          />
          <RadioOption
            testID="theme-light"
            label={t('settings:appearance.light')}
            selected={preference === 'light'}
            onSelect={() => {
              setPreference('light');
            }}
          />
          <RadioOption
            testID="theme-dark"
            label={t('settings:appearance.dark')}
            selected={preference === 'dark'}
            onSelect={() => {
              setPreference('dark');
            }}
          />
        </Box>
      </Card>

      <Card density={density}>
        <Text variant="heading" accessibilityRole="header">
          {t('settings:language.title')}
        </Text>
        <ListItem title={t('settings:language.current')} />
      </Card>

      <LegalCard density={density} />

      <Card density={density}>
        <Text variant="heading" accessibilityRole="header">
          {t('settings:account.title')}
        </Text>
        {user === null ? null : (
          <ListItem title={t('settings:account.signedInAs')} subtitle={user.email ?? undefined} />
        )}
        <Button
          variant="secondary"
          label={t('settings:account.signOut')}
          onPress={() => void signOut.run()}
          loading={signOut.pending}
        />
      </Card>

      {__DEV__ ? (
        <Box gap={2}>
          <Link href="/dev/gallery">
            {/* eslint-disable-next-line i18next/no-literal-string -- enlace de desarrollo, solo con __DEV__ */}
            <Text tone="brand">Galería de componentes</Text>
          </Link>
          <Link href="/dev/monitoring">
            {/* eslint-disable-next-line i18next/no-literal-string -- enlace de desarrollo, solo con __DEV__ */}
            <Text tone="brand">Comprobar Sentry</Text>
          </Link>
        </Box>
      ) : null}
    </Screen>
  );
}

export function ProfessionalSettingsScreen() {
  return (
    <SettingsScreen density="pro" role="professional">
      <InactivityThresholdCard density="pro" />
    </SettingsScreen>
  );
}

export function ClientSettingsScreen() {
  return (
    <SettingsScreen density="client" role="client">
      <RemindersCard />
    </SettingsScreen>
  );
}
