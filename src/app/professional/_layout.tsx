import { Stack } from 'expo-router';

// Zona del profesional: solo se abre con el rol de profesional (guarda en `AppNavigator`). Las pestañas llevan su cabecera.
export default function ProfessionalLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
