import { Screen, Text } from '@/ui/primitives';

/** Por qué una pantalla de edición no enseña su formulario (la ficha ya no está o es del catálogo). Se sale con la flecha de la cabecera. */
export function EditStatus({ message }: { message: string }) {
  return (
    <Screen density="pro">
      <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
        {message}
      </Text>
    </Screen>
  );
}
