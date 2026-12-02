import { Stack } from 'expo-router';

// Zona del cliente: solo se abre con el rol de cliente (guarda en `AppNavigator`). Las pestañas llevan su cabecera.
export default function ClientLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
