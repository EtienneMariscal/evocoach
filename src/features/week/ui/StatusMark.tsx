import { Box, Text } from '@/ui/primitives';

type Props = {
  /** El signo (`✓`, `–`, `✕`): el estado nunca va solo por color, y el texto de al lado ya lo dice con palabras. */
  glyph: string;
  tone: 'success' | 'warning' | 'danger';
  testID?: string;
};

/** El signo de un estado, oculto al lector de pantalla: la frase que lo acompaña lo describe y repetirlo sería ruido. */
export function StatusMark({ glyph, tone, testID }: Props) {
  return (
    <Box
      testID={testID}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Text variant="bodyStrong" tone={tone}>
        {glyph}
      </Text>
    </Box>
  );
}
