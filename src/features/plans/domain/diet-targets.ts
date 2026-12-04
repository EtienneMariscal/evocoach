import { z } from 'zod';

import { parseDecimal } from '@/core/utils/parse-decimal';

import { toCents, type Macros } from './nutrition';

/**
 * Los objetivos DIARIOS de una dieta (T4.10, plan §4.3 y §13). TypeScript puro.
 *
 * Son las cuatro columnas `kcal_target`, `protein_target_g`, `carbs_target_g` y `fat_target_g` de `plans` (`numeric(6, 1)`, migración
 * 005): cada una opcional (`null` = sin objetivo) y solo para planes de dieta. Valen para CADA día del plan: un día de entreno y
 * uno de descanso pueden tener comidas distintas, pero se comparan con lo mismo. El aviso no impide guardar nada: el profesional
 * manda, la app solo le enseña cuándo un día se aparta del objetivo.
 */
export const TARGET_METRICS = ['kcal', 'proteinG', 'carbsG', 'fatG'] as const;
export type TargetMetric = (typeof TARGET_METRICS)[number];

/** Los objetivos de un plan. Los nombres coinciden con los de `Macros`, para comparar un total con su objetivo por clave. */
export type DietTargets = { readonly [Metric in TargetMetric]: number | null };

/** Un plan sin ningún objetivo fijado. */
export const NO_TARGETS: DietTargets = { kcal: null, proteinG: null, carbsG: null, fatG: null };

/** Las columnas son `numeric(6, 1)`: un decimal como mucho. */
export const TARGET_DECIMALS = 1;
/** La comprobación `plans_targets_range` de la base de datos: kcal de 0 a 10 000 y cada macro de 0 a 1000 g. */
export const KCAL_TARGET_MAX = 10_000;
export const MACRO_TARGET_MAX = 1_000;

/** ¿Hay al menos un objetivo fijado? */
export function hasTargets(targets: DietTargets): boolean {
  return TARGET_METRICS.some((metric) => targets[metric] !== null);
}

/** Lo que hay en los campos del formulario: siempre texto; vacío = sin objetivo. */
export type TargetsFormValues = { [Metric in TargetMetric]: string };

export const EMPTY_TARGETS_FORM: TargetsFormValues = {
  kcal: '',
  proteinG: '',
  carbsG: '',
  fatG: '',
};

/** Códigos de validación (no textos): la pantalla los traduce con `plans:builder.validation.<código>`. */
export const TARGETS_FORM_ERROR_CODES = [
  'targetInvalid',
  'kcalTargetRange',
  'macroTargetRange',
] as const;
export type TargetsFormErrorCode = (typeof TARGETS_FORM_ERROR_CODES)[number];

export function isTargetsFormErrorCode(value: unknown): value is TargetsFormErrorCode {
  return TARGETS_FORM_ERROR_CODES.some((code) => code === value);
}

/** Un campo opcional: vacío vale; si hay algo, un número (coma o punto, sin signo) que no pase de `max`. */
function targetField(max: number, rangeCode: TargetsFormErrorCode) {
  return z.string().superRefine((text, ctx) => {
    if (text.trim() === '') {
      return;
    }
    const value = parseDecimal(text, TARGET_DECIMALS);
    if (value === null) {
      ctx.addIssue({ code: 'custom', message: 'targetInvalid' });
    } else if (value > max) {
      ctx.addIssue({ code: 'custom', message: rangeCode });
    }
  });
}

export const targetsFormSchema = z.object({
  kcal: targetField(KCAL_TARGET_MAX, 'kcalTargetRange'),
  proteinG: targetField(MACRO_TARGET_MAX, 'macroTargetRange'),
  carbsG: targetField(MACRO_TARGET_MAX, 'macroTargetRange'),
  fatG: targetField(MACRO_TARGET_MAX, 'macroTargetRange'),
});

const readTarget = (text: string): number | null =>
  text.trim() === '' ? null : parseDecimal(text, TARGET_DECIMALS);

/** Los objetivos escritos, o `null` si algún campo no pasa la validación. Los decimales de más se redondean como `numeric(6, 1)`. */
export function toTargets(values: TargetsFormValues): DietTargets | null {
  if (!targetsFormSchema.safeParse(values).success) {
    return null;
  }
  return {
    kcal: readTarget(values.kcal),
    proteinG: readTarget(values.proteinG),
    carbsG: readTarget(values.carbsG),
    fatG: readTarget(values.fatG),
  };
}

/**
 * Un objetivo guardado, en el campo del formulario: con coma decimal y SIN separador de miles. `formatDecimal` escribiría «10.000»
 * y al releerlo `parseDecimal` lo tomaría por 10: el campo tiene que poder volver a leerse tal cual.
 */
export function targetToText(value: number | null): string {
  return value === null ? '' : String(value).replace('.', ',');
}

/** Los objetivos guardados, en los campos del formulario. */
export function targetsToForm(targets: DietTargets): TargetsFormValues {
  return {
    kcal: targetToText(targets.kcal),
    proteinG: targetToText(targets.proteinG),
    carbsG: targetToText(targets.carbsG),
    fatG: targetToText(targets.fatG),
  };
}

/**
 * Cuánto puede apartarse un día de su objetivo sin avisar, en tanto por ciento del propio objetivo. Un ±5 % es lo corriente en
 * una pauta (100 kcal sobre 2000, 7,5 g sobre 150 g de proteína) y absorbe el redondeo de las raciones. Fijo por ahora (ADR 0037).
 */
export const DEVIATION_TOLERANCE_PERCENT = 5;

export type DeviationDirection = 'under' | 'over';

/** Una métrica de un día que se aparta del objetivo más de lo tolerado. */
export type Deviation = {
  readonly metric: TargetMetric;
  readonly direction: DeviationDirection;
  readonly target: number;
  readonly actual: number;
  /** Cuánto se aparta, siempre en positivo y exacto a la centésima. */
  readonly difference: number;
};

/**
 * Las métricas del `totals` (un día) que se apartan de su objetivo más de `DEVIATION_TOLERANCE_PERCENT`, por orden (kcal,
 * proteínas, carbohidratos, grasas). Las que no tienen objetivo no se comparan. Todo en centésimas ENTERAS, sin coma flotante:
 * estar JUSTO en el límite (2100 sobre 2000) está dentro, y un céntimo más, fuera. Con un objetivo de 0 no se tolera nada.
 */
export function targetDeviations(
  totals: Pick<Macros, TargetMetric>,
  targets: DietTargets,
): readonly Deviation[] {
  const found: Deviation[] = [];
  for (const metric of TARGET_METRICS) {
    const target = targets[metric];
    if (target === null) {
      continue;
    }
    const targetCents = toCents(target);
    const gapCents = toCents(totals[metric]) - targetCents;
    // |hueco| / objetivo ≤ 5 % ⇔ |hueco| · 100 ≤ objetivo · 5 (los dos en centésimas).
    if (Math.abs(gapCents) * 100 <= targetCents * DEVIATION_TOLERANCE_PERCENT) {
      continue;
    }
    found.push({
      metric,
      direction: gapCents < 0 ? 'under' : 'over',
      target,
      actual: totals[metric],
      difference: Math.abs(gapCents) / 100,
    });
  }
  return found;
}
