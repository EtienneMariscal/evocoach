import { consentsFor, type ConsentPurpose, type Role } from '@/features/onboarding';

/** Lo último que ha dicho la persona sobre una finalidad, y cuándo (instante ISO). */
export type ConsentRecord = {
  readonly purpose: ConsentPurpose;
  readonly granted: boolean;
  readonly at: string;
};

/** Las que se dan y se retiran. Los términos y la política se aceptan para tener cuenta: dejar de aceptarlos es borrarla (T9.4). */
export type RevocablePurpose = Exclude<ConsentPurpose, 'terms' | 'privacy_policy'>;

function isRevocable(purpose: ConsentPurpose): purpose is RevocablePurpose {
  return purpose !== 'terms' && purpose !== 'privacy_policy';
}

/**
 *   granted     dado
 *   refused     no dado: lo retiró, o dijo que no en el alta (de lo guardado no se distingue, y para la persona es lo mismo)
 *   unanswered  nunca se le ha preguntado
 */
export type ConsentStatus = 'granted' | 'refused' | 'unanswered';

export type ConsentChoice = {
  readonly purpose: RevocablePurpose;
  readonly status: ConsentStatus;
  readonly at: string | null;
};

export type ConsentOverview = {
  /** Lo que aceptó para tener cuenta, con su fecha. */
  readonly accepted: readonly ConsentRecord[];
  /** Lo que puede cambiar ahora, en el orden en que se preguntó en el alta. */
  readonly choices: readonly ConsentChoice[];
};

/** Lo que se enseña a una persona según su rol: solo las finalidades que se le piden a ese rol (ADR 0016). */
export function consentOverview(role: Role, records: readonly ConsentRecord[]): ConsentOverview {
  const { required, optional } = consentsFor(role);
  const purposes = [...required, ...optional];
  const find = (purpose: ConsentPurpose) => records.find((record) => record.purpose === purpose);
  return {
    accepted: purposes.flatMap((purpose) => {
      const record = isRevocable(purpose) ? undefined : find(purpose);
      return record?.granted === true ? [record] : [];
    }),
    choices: purposes.filter(isRevocable).map((purpose) => {
      const record = find(purpose);
      if (record === undefined) {
        return { purpose, status: 'unanswered', at: null };
      }
      return { purpose, status: record.granted ? 'granted' : 'refused', at: record.at };
    }),
  };
}

/**
 * `true` si la persona ha retirado el permiso de sus datos de salud: sin él la base no guarda peso, medidas ni fotos y no la vincula con
 * nadie (migración 035). No tener ninguna respuesta no cuenta, igual que en la base.
 */
export function isHealthConsentWithdrawn(records: readonly ConsentRecord[]): boolean {
  return records.some((record) => record.purpose === 'health_data' && !record.granted);
}

/** Los registros con una respuesta nueva en lugar de la que hubiera para esa finalidad. */
export function withConsent(
  records: readonly ConsentRecord[],
  next: ConsentRecord,
): readonly ConsentRecord[] {
  return [...records.filter((record) => record.purpose !== next.purpose), next];
}
