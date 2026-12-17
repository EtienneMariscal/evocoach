/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';

import {
  computeAdherence,
  type Diet,
  type MealRecord,
  type Routine,
  type WorkoutRecord,
} from '../src/features/adherence';

/**
 * Contrato entre el dominio de adherencia (T5.11, ADR 0051) y su versión SQL (T8.1, migración 028, ADR 0069): «datos de prueba iguales, cifra
 * igual». Los casos viven en UN solo sitio, `supabase/tests/database/support/adherence_cases.psql`, y los lee esta prueba contra
 * `computeAdherence` y `038_adherence_sql.test.sql` contra `private.adherence_counts`. Si alguien cambia una de las dos cuentas sin la otra,
 * una de las dos pruebas falla; si cambia los casos, fallan las dos hasta que ambas den lo que dicen.
 */

const ROOT = path.resolve(__dirname, '..');
const CASES_FILE = path.join(ROOT, 'supabase/tests/database/support/adherence_cases.psql');
const PGTAP_FILE = path.join(ROOT, 'supabase/tests/database/038_adherence_sql.test.sql');
const MARKER = '$cases$';

type Tally = readonly [planned: number, done: number];

type CaseDay = { weekdays: readonly number[]; meals?: readonly string[] };
type CasePlan = { startsOn: string | null; publishedOn: string; days: readonly CaseDay[] };

type AdherenceCase = {
  name: string;
  period: readonly [from: string, to: string];
  diet: CasePlan | null;
  routine: CasePlan | null;
  meals: readonly (readonly [date: string, meal: string, status: MealRecord['status']])[];
  workouts: readonly (readonly [date: string, status: WorkoutRecord['status']])[];
  expected: { meals: Tally; workouts: Tally; percent: number | null };
};

/** El JSON entre los dos marcadores `$cases$`: lo mismo que lee el SQL, sin pasarlo por ninguna otra copia. */
function loadCases(): AdherenceCase[] {
  const text = fs.readFileSync(CASES_FILE, 'utf8');
  const start = text.indexOf(MARKER);
  const end = text.indexOf(MARKER, start + MARKER.length);
  if (start < 0 || end < 0) {
    throw new Error(`${CASES_FILE}: faltan los marcadores ${MARKER}`);
  }
  const parsed: unknown = JSON.parse(text.slice(start + MARKER.length, end));
  if (!Array.isArray(parsed)) {
    throw new Error(`${CASES_FILE}: los casos no son una lista`);
  }
  return parsed as AdherenceCase[];
}

const CASES = loadCases();

/** La misma cadena que arma el SQL: planificadas y hechas de comidas y de entrenos, y el porcentaje. */
const summary = (meals: Tally, workouts: Tally, percent: number | null) =>
  `${meals[0]}/${meals[1]}/${workouts[0]}/${workouts[1]}/${percent === null ? 'null' : percent}`;

function domainResult(item: AdherenceCase): string {
  const diet: Diet | null =
    item.diet === null
      ? null
      : {
          startsOn: item.diet.startsOn,
          publishedOn: item.diet.publishedOn,
          days: item.diet.days.map((day) => ({ weekdays: day.weekdays, mealIds: day.meals ?? [] })),
        };
  const routine: Routine | null =
    item.routine === null
      ? null
      : {
          startsOn: item.routine.startsOn,
          publishedOn: item.routine.publishedOn,
          days: item.routine.days.map((day) => ({ weekdays: day.weekdays })),
        };
  const result = computeAdherence({
    period: { from: item.period[0], to: item.period[1] },
    diet,
    routine,
    meals: item.meals.map(([localDate, mealId, status]) => ({ mealId, localDate, status })),
    workouts: item.workouts.map(([localDate, status]) => ({ localDate, status })),
  });
  return summary(
    [result.meals.planned, result.meals.done],
    [result.workouts.planned, result.workouts.done],
    result.percent,
  );
}

describe('adherencia: el dominio y el SQL comparten sus casos', () => {
  it('hay casos y todos tienen nombre distinto', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(CASES.map((item) => item.name)).size).toBe(CASES.length);
  });

  it.each(CASES.map((item) => [item.name, item] as const))('%s', (_name, item) => {
    expect(domainResult(item)).toBe(
      summary(item.expected.meals, item.expected.workouts, item.expected.percent),
    );
  });

  it('los casos cubren lo que separa una cuenta correcta de una cercana', () => {
    const json = JSON.stringify(CASES);
    // Cada estado de registro y cada forma de decidir qué día toca aparecen al menos una vez.
    for (const status of ['"done"', '"skipped"', '"completed"', '"in_progress"']) {
      expect(json).toContain(status);
    }
    expect(CASES.some((item) => item.diet?.days.some((day) => day.weekdays.length > 0))).toBe(true);
    expect(CASES.some((item) => item.diet?.days.every((day) => day.weekdays.length === 0))).toBe(
      true,
    );
    expect(CASES.some((item) => item.routine?.days.some((day) => day.weekdays.length > 0))).toBe(
      true,
    );
    expect(CASES.some((item) => item.routine?.days.every((day) => day.weekdays.length === 0))).toBe(
      true,
    );
    expect(CASES.some((item) => item.expected.percent === null)).toBe(true);
    expect(CASES.some((item) => item.expected.percent === 0)).toBe(true);
  });

  it('la prueba de pgTAP lee los mismos casos del mismo fichero', () => {
    const pgtap = fs.readFileSync(PGTAP_FILE, 'utf8');
    expect(pgtap).toContain('\\ir support/adherence_cases.psql');
    expect(pgtap).toContain('pg_temp.adherence_cases()');
  });
});
