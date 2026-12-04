import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Text } from '@/ui/primitives';

import type { MacroTotals, Macros } from '../domain/nutrition';

type Props = {
  /** Qué suma esto: «Total de la comida», «150 g»… Va delante de las cifras. */
  label: string;
  /** Los macros de un ítem o los totales de una comida o de un día (con la fibra completa o no). */
  macros: Macros | MacroTotals;
  testID?: string;
};

/**
 * Las cifras de un ítem, de una comida o de un día en una línea: kcal, proteínas, carbohidratos y grasas, y debajo la fibra. Las
 * kcal se enseñan enteras y los gramos con un decimal; los valores que guarda la base de datos son a la centésima. La fibra es
 * opcional (un alimento puede no tenerla): si falta en alguno de los sumados se dice que el total está incompleto, y si falta
 * en todos, «sin datos» (que no es un 0).
 */
export function MacroLine({ label, macros, testID }: Props) {
  const { t } = useTranslation(['plans']);
  const incomplete = 'fiberIncomplete' in macros && macros.fiberIncomplete;
  const fiber =
    macros.fiberG === null
      ? t('plans:builder.macros.fiberNone')
      : incomplete
        ? t('plans:builder.macros.fiberIncomplete', { fiber: formatDecimal(macros.fiberG, 1) })
        : t('plans:builder.macros.fiber', { fiber: formatDecimal(macros.fiberG, 1) });
  return (
    <Box testID={testID}>
      <Text variant="bodyStrong" accessibilityLiveRegion="polite">
        {t('plans:builder.macros.line', {
          label,
          kcal: formatDecimal(macros.kcal, 0),
          protein: formatDecimal(macros.proteinG, 1),
          carbs: formatDecimal(macros.carbsG, 1),
          fat: formatDecimal(macros.fatG, 1),
        })}
      </Text>
      <Text variant="secondary" tone="secondary">
        {fiber}
      </Text>
    </Box>
  );
}
