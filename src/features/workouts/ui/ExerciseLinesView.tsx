import { Box, Text } from '@/ui/primitives';

import type { ExerciseLines } from './exercise-lines';

/** Las series y repeticiones, y debajo (si los hay) el descanso y el RPE. */
export function ExerciseLinesView({ lines }: { lines: ExerciseLines }) {
  return (
    <Box gap={1}>
      <Text variant="bodyStrong">{lines.volume}</Text>
      {lines.rest === null && lines.rpe === null ? null : (
        <Box row wrap gap={3}>
          {lines.rest === null ? null : (
            <Text variant="secondary" tone="secondary">
              {lines.rest}
            </Text>
          )}
          {lines.rpe === null ? null : (
            <Text variant="secondary" tone="secondary">
              {lines.rpe}
            </Text>
          )}
        </Box>
      )}
    </Box>
  );
}
