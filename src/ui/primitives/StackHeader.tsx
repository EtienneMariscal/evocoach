import { Stack } from 'expo-router';

import { useBarTextStyle, useTheme } from '../theme';

/**
 * La cabecera de una pantalla que está FUERA de las pestañas (alta, edición, ficha): título con los tokens del tema. Se pinta
 * dentro de la pantalla y configura la cabecera de su ruta.
 */
export function StackHeader({ title }: { title: string }) {
  const theme = useTheme();
  const titleStyle = useBarTextStyle('heading');
  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title,
        headerStyle: { backgroundColor: theme.color.bg.surface },
        headerTintColor: theme.color.text.primary,
        headerTitleStyle: { ...titleStyle, color: theme.color.text.primary },
        contentStyle: { backgroundColor: theme.color.bg.canvas },
      }}
    />
  );
}
