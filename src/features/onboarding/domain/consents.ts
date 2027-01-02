import type { Role } from './onboarding';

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
 * Versión de los textos legales que se enseñan. PROVISIONAL: los textos definitivos llegan con T9.1 (con revisión legal); al
 * publicarlos se sube la versión y `record_consent` guarda una fila nueva por cada finalidad. Formato: números separados por
 * puntos (lo exige la base de datos).
 */
export const POLICY_VERSION = '0.1';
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
