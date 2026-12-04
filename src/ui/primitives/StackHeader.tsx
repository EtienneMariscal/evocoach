import { Stack } from 'expo-router';

import { useTheme } from '../theme';

/**
 * La cabecera de una pantalla que está FUERA de las pestañas (alta, edición, ficha): título con los tokens del tema. Se pinta
 * dentro de la pantalla y configura la cabecera de su ruta.
 */
export function StackHeader({ title }: { title: string }) {
  const theme = useTheme();
  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title,
        headerStyle: { backgroundColor: theme.color.bg.surface },
        headerTintColor: theme.color.text.primary,
        headerTitleStyle: { ...theme.typography.heading, color: theme.color.text.primary },
        contentStyle: { backgroundColor: theme.color.bg.canvas },
      }}
    />
  );
}
