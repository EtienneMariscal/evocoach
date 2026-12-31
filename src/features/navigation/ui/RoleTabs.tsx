import { Tabs } from 'expo-router';
import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import type { IconName } from '@/ui/primitives';
import { useBarTitleStyle, useTheme } from '@/ui/theme';

import { FloatingTabBar } from './FloatingTabBar';

/** El icono de cada pestaña, por el nombre de su ruta (diseño, ADR 0104). */
const PROFESSIONAL_ICONS = {
  index: 'home',
  clients: 'users',
  library: 'library',
  settings: 'user',
} as const satisfies Record<string, IconName>;
const CLIENT_ICONS = {
  index: 'home',
  plan: 'calendar',
  progress: 'trend',
  'check-in': 'checkin',
  settings: 'user',
} as const satisfies Record<string, IconName>;

/** Colores de la cabecera y del fondo de las pestañas, solo con tokens. */
function useTabsScreenOptions() {
  const theme = useTheme();
  const titleStyle = useBarTitleStyle();

  return {
    headerStyle: { backgroundColor: theme.color.bg.surface },
    headerTintColor: theme.color.text.primary,
    headerTitleStyle: { ...titleStyle, color: theme.color.text.primary },
    sceneStyle: { backgroundColor: theme.color.bg.canvas },
  };
}

/** Las pestañas del profesional: Panel, Clientes, Biblioteca y Ajustes. */
export function ProfessionalTabs() {
  const { t } = useTranslation(['navigation']);
  const options = useTabsScreenOptions();

  return (
    <Tabs
      screenOptions={options}
      tabBar={(props) => <FloatingTabBar {...props} icons={PROFESSIONAL_ICONS} />}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('navigation:professional.panel.title'),
          tabBarButtonTestID: 'tab-panel',
        }}
      />
      <Tabs.Screen
        name="clients"
        options={{
          title: t('navigation:professional.clients.title'),
          tabBarButtonTestID: 'tab-clients',
        }}
      />
      <Tabs.Screen
        name="library"
        options={{
          title: t('navigation:professional.library.title'),
          tabBarButtonTestID: 'tab-library',
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('navigation:professional.settings.title'),
          tabBarButtonTestID: 'tab-settings',
        }}
      />
    </Tabs>
  );
}

/**
 * Las pestañas del cliente: Hoy, Plan, Progreso, Check-in y Ajustes. `headerRight` es lo que va al final de la cabecera de todas
 * ellas (la ruta pasa la insignia de sincronización, T6.9: `navigation` no importa `sync`).
 */
export function ClientTabs({ headerRight }: { headerRight?: () => ReactNode }) {
  const { t } = useTranslation(['navigation']);
  const options = useTabsScreenOptions();

  return (
    <Tabs
      screenOptions={headerRight === undefined ? options : { ...options, headerRight }}
      tabBar={(props) => <FloatingTabBar {...props} icons={CLIENT_ICONS} />}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('navigation:client.today.title'), tabBarButtonTestID: 'tab-today' }}
      />
      <Tabs.Screen
        name="plan"
        options={{ title: t('navigation:client.plan.title'), tabBarButtonTestID: 'tab-plan' }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          title: t('navigation:client.progress.title'),
          tabBarButtonTestID: 'tab-progress',
        }}
      />
      <Tabs.Screen
        name="check-in"
        options={{
          title: t('navigation:client.checkin.title'),
          tabBarButtonTestID: 'tab-check-in',
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('navigation:client.settings.title'),
          tabBarButtonTestID: 'tab-settings',
        }}
      />
    </Tabs>
  );
}
