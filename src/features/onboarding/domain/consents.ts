import type { ConsentAnswer, Role } from './onboarding';

/**
 * Las finalidades que pide la app. La base admite una más, `analytics` (medir el uso): no se pide porque la app no mide nada (ADR 0112).
 */
export const CONSENT_PURPOSES = [
  'terms',
  'privacy_policy',
  'health_data',
  'progress_photos',
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/**
 * La versión del texto que se acepta con cada finalidad (ADR 0114). Con un cambio importante se sube el PRIMER número y la app vuelve a
 * preguntar a quien contestó con uno menor; con uno que no cambia nada (una errata), el segundo, y no pregunta a nadie. Cada una lleva la suya
 * para no volver a pedir el permiso de la salud por un cambio en los términos. Las de `terms` y `privacy_policy` son las de las páginas de
 * la web (lo comprueba `__tests__/legal-versions.test.ts`); las de los permisos, las de su texto en `onboarding.json`.
 *
 * PROVISIONALES hasta que se publiquen los textos definitivos (T9.1). Formato: números separados por puntos (lo exige la base de datos).
 */
export const CONSENT_VERSIONS: Readonly<Record<ConsentPurpose, string>> = {
  terms: '0.1',
  privacy_policy: '0.1',
  health_data: '0.1',
  progress_photos: '0.1',
};
/** De dónde viene el consentimiento (uno de los valores que admite la base de datos). */
export const CONSENT_SOURCE = 'onboarding';

/** El consentimiento que se pide, por finalidad: `true` si la persona lo ha dado. */
export type ConsentChoices = Readonly<Partial<Record<ConsentPurpose, boolean>>>;

type ConsentSet = {
  readonly required: readonly ConsentPurpose[];
  readonly optional: readonly ConsentPurpose[];
};

// Sin casillas premarcadas (plan §7.2). Obligatorias: sin ellas no se puede usar la app (términos, política de privacidad y, para
// quien registra datos de salud, el consentimiento explícito del art. 9.2.a del RGPD). Opcional: las fotos.
const BY_ROLE: Readonly<Record<Role, ConsentSet>> = {
  professional: { required: ['terms', 'privacy_policy'], optional: [] },
  client: {
    required: ['terms', 'privacy_policy', 'health_data'],
    optional: ['progress_photos'],
  },
};

export function consentsFor(role: Role): ConsentSet {
  return BY_ROLE[role];
}

/** `true` cuando se han dado todos los consentimientos obligatorios del rol. */
export function hasRequiredConsents(role: Role, choices: ConsentChoices): boolean {
  return BY_ROLE[role].required.every((purpose) => choices[purpose] === true);
}

/**
 * Lo que hay que registrar: las obligatorias (dadas) y las opcionales con la elección de la persona, también cuando es «no»
 * (así queda constancia de que se preguntó y de que dijo que no). Un consentimiento que no es de su rol no se registra.
 */
export function consentsToRecord(
  role: Role,
  choices: ConsentChoices,
): readonly { readonly purpose: ConsentPurpose; readonly granted: boolean }[] {
  const { required, optional } = BY_ROLE[role];
  return [
    ...required.map((purpose) => ({ purpose, granted: true })),
    ...optional.map((purpose) => ({ purpose, granted: choices[purpose] === true })),
  ];
}

/** Lo que se acepta para tener cuenta. Lo demás son permisos: se dan y se retiran. */
function isAcceptance(purpose: ConsentPurpose): boolean {
  return purpose === 'terms' || purpose === 'privacy_policy';
}

/** El primer número de una versión: el que cambia cuando hay que volver a preguntar. */
function edition(version: string): number {
  return Number.parseInt(version, 10);
}

/**
 * Lo que hay que volver a preguntar a quien ya tiene cuenta (ADR 0114): lo que aceptó con un texto anterior, y los permisos que DIO con uno
 * anterior. Un permiso que no dio o que retiró no se pregunta otra vez. Sin constancia de haber aceptado los términos o la política, se piden.
 * `undefined` es que aún no se sabe (una caché de antes): no se pregunta nada.
 */
export function consentsToRenew(
  role: Role,
  answers: readonly ConsentAnswer[] | undefined,
): readonly ConsentPurpose[] {
  if (answers === undefined) {
    return [];
  }
  const { required, optional } = BY_ROLE[role];
  return [...required, ...optional].filter((purpose) => {
    const last = answers.find((answer) => answer.purpose === purpose);
    if (last === undefined || !last.granted) {
      return isAcceptance(purpose);
    }
    return edition(last.version) < edition(CONSENT_VERSIONS[purpose]);
  });
}
