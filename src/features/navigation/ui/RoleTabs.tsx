import { Tabs } from 'expo-router';
import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { Box, Text } from '@/ui/primitives';
import { useBarTitleStyle, useTheme } from '@/ui/theme';

type TabLabelProps = { focused: boolean; children: string };

/**
 * El nombre de una pestaña. La barra tiene el alto fijo y hasta cinco nombres en el ancho del móvil: la letra crece hasta donde caben enteros (T10.1, ADR 0099).
 * Cada pantalla repite el suyo, más grande, en la cabecera.
 */
function TabLabel({ focused, children }: TabLabelProps) {
  const theme = useTheme();
  return (
    <Box flex={1} justify="center">
      <Text
        variant="label"
        tone={focused ? 'brand' : 'secondary'}
        align="center"
        maxFontSizeMultiplier={theme.maxFixedScale.bar}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {children}
      </Text>
    </Box>
  );
}

/** Colores de la cabecera y de la barra de pestañas, solo con tokens. Sin iconos hasta que el sistema de diseño los traiga. */
function useTabsScreenOptions() {
  const theme = useTheme();
  const titleStyle = useBarTitleStyle();

  return {
    headerStyle: { backgroundColor: theme.color.bg.surface },
    headerTintColor: theme.color.text.primary,
    headerTitleStyle: { ...titleStyle, color: theme.color.text.primary },
    sceneStyle: { backgroundColor: theme.color.bg.canvas },
    tabBarStyle: {
      backgroundColor: theme.color.bg.surface,
      borderTopColor: theme.color.border.subtle,
    },
    tabBarLabel: (props: TabLabelProps) => <TabLabel {...props} />,
    // Sin esto la barra pinta un glifo de «icono que falta» en cada pestaña; y aun vacío, su hueco empujaría el nombre hacia abajo.
    tabBarIcon: () => null,
    tabBarIconStyle: { display: 'none' as const },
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
