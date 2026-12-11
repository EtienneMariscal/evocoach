import { Tabs } from 'expo-router';
import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { useTheme } from '@/ui/theme';

/**
 * Colores de la cabecera y de la barra de pestañas, solo con tokens. Sin iconos hasta que el sistema de diseño los traiga.
 * Sin comprobar en un Android real (cinco pestañas con la fuente al máximo, objetivo de 48 dp, TalkBack): CLAUDE.md pide
 * hacerlo una vez por hito.
 */
function useTabsScreenOptions() {
  const theme = useTheme();

  return {
    headerStyle: { backgroundColor: theme.color.bg.surface },
    headerTintColor: theme.color.text.primary,
    headerTitleStyle: { ...theme.typography.heading, color: theme.color.text.primary },
    sceneStyle: { backgroundColor: theme.color.bg.canvas },
    tabBarStyle: {
      backgroundColor: theme.color.bg.surface,
      borderTopColor: theme.color.border.subtle,
    },
    tabBarActiveTintColor: theme.color.brand.primary,
    tabBarInactiveTintColor: theme.color.text.secondary,
    tabBarLabelStyle: theme.typography.label,
    // Sin esto la barra pinta un glifo de «icono que falta» en cada pestaña.
    tabBarIcon: () => null,
  };
}

/** Las pestañas del profesional: Panel, Clientes, Biblioteca y Ajustes. */
export function ProfessionalTabs() {
  const { t } = useTranslation(['navigation']);
  const options = useTabsScreenOptions();

  return (
    <Tabs screenOptions={options}>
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
    <Tabs screenOptions={headerRight === undefined ? options : { ...options, headerRight }}>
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
