import { parseLocalTime } from '@/core/utils/local-time';

/**
 * Las preferencias de aviso de una cuenta (T8.9, ADR 0078). TypeScript puro. En la base hay una fila por tipo de aviso
 * (`notification_preferences`, migración 012) con sus propias horas silenciosas; la app ofrece activar cada tipo por separado y UNA sola
 * franja de silencio para todos, que se escribe igual en todas las filas.
 */

export type NotificationRole = 'professional' | 'client';

/** Los tipos que alguien envía hoy. Uno nuevo se añade aquí, en `KINDS_BY_ROLE` y con su texto en la tarjeta. */
export type PreferenceKind = 'plan_published' | 'checkin_due' | 'client_inactive';

const KINDS_BY_ROLE: Record<NotificationRole, readonly PreferenceKind[]> = {
  client: ['plan_published', 'checkin_due'],
  professional: ['client_inactive'],
};

/** Los avisos que puede recibir cada rol, en el orden en que se enseñan. */
export function preferenceKinds(role: NotificationRole): readonly PreferenceKind[] {
  return KINDS_BY_ROLE[role];
}

export interface QuietHours {
  /** `HH:MM`. El silencio incluye el inicio y no el fin, y puede cruzar la medianoche. */
  readonly start: string;
  readonly end: string;
}

export interface KindPreference {
  readonly kind: PreferenceKind;
  readonly enabled: boolean;
  readonly quiet: QuietHours | null;
}

export interface NotificationPreferences {
  /** Los tipos apagados: lo que no está aquí se recibe (sin fila en la base, el aviso se envía). */
  readonly disabled: readonly PreferenceKind[];
  readonly quiet: QuietHours | null;
}

/** De las filas guardadas a lo que enseña la tarjeta. Si las franjas no fueran iguales, vale la del primer tipo que tenga una. */
export function toPreferences(
  rows: readonly KindPreference[],
  role: NotificationRole,
): NotificationPreferences {
  const known = preferenceKinds(role).flatMap(
    (kind) => rows.find((row) => row.kind === kind) ?? [],
  );
  return {
    disabled: known.filter((row) => !row.enabled).map((row) => row.kind),
    quiet: known.find((row) => row.quiet !== null)?.quiet ?? null,
  };
}

/** De lo elegido a las filas que se guardan: todos los tipos del rol, con la misma franja. */
export function toRows(
  preferences: NotificationPreferences,
  role: NotificationRole,
): readonly KindPreference[] {
  return preferenceKinds(role).map((kind) => ({
    kind,
    enabled: !preferences.disabled.includes(kind),
    quiet: preferences.quiet,
  }));
}

/** Lo que hay en la tarjeta mientras se edita: las horas son texto, y se conservan aunque se desmarque la franja. */
export interface PreferencesDraft {
  readonly disabled: readonly PreferenceKind[];
  readonly quietOn: boolean;
  readonly start: string;
  readonly end: string;
}

/** La franja que se propone a quien la activa por primera vez. */
export const SUGGESTED_QUIET_HOURS: QuietHours = { start: '22:00', end: '08:00' };

export function toDraft(preferences: NotificationPreferences): PreferencesDraft {
  const { start, end } = preferences.quiet ?? SUGGESTED_QUIET_HOURS;
  return { disabled: preferences.disabled, quietOn: preferences.quiet !== null, start, end };
}

export function toggleKind(
  draft: PreferencesDraft,
  kind: PreferenceKind,
  enabled: boolean,
): PreferencesDraft {
  const others = draft.disabled.filter((item) => item !== kind);
  return { ...draft, disabled: enabled ? others : [...others, kind] };
}

export type QuietHoursError = 'required' | 'invalid' | 'same';

export type PreferencesParse =
  | { readonly ok: true; readonly preferences: NotificationPreferences }
  | {
      readonly ok: false;
      readonly start: QuietHoursError | undefined;
      readonly end: QuietHoursError | undefined;
    };

const timeError = (text: string, parsed: string | null): QuietHoursError | undefined => {
  if (parsed !== null) {
    return undefined;
  }
  return text.trim() === '' ? 'required' : 'invalid';
};

/** Lee el borrador. Con la franja desactivada las horas no cuentan, aunque estén mal escritas. */
export function parseDraft(draft: PreferencesDraft): PreferencesParse {
  if (!draft.quietOn) {
    return { ok: true, preferences: { disabled: draft.disabled, quiet: null } };
  }
  const start = parseLocalTime(draft.start);
  const end = parseLocalTime(draft.end);
  if (start === null || end === null) {
    return { ok: false, start: timeError(draft.start, start), end: timeError(draft.end, end) };
  }
  // La base lo rechaza: dos horas iguales no dicen si es silencio todo el día o ninguno.
  if (start === end) {
    return { ok: false, start: undefined, end: 'same' };
  }
  return { ok: true, preferences: { disabled: draft.disabled, quiet: { start, end } } };
}

const samePreferences = (a: NotificationPreferences, b: NotificationPreferences): boolean =>
  a.quiet?.start === b.quiet?.start &&
  a.quiet?.end === b.quiet?.end &&
  a.disabled.length === b.disabled.length &&
  a.disabled.every((kind) => b.disabled.includes(kind));

/** Si el borrador es válido y distinto de lo guardado: lo único que se puede guardar. */
export function isPreferencesChange(
  draft: PreferencesDraft,
  saved: NotificationPreferences,
): boolean {
  const parsed = parseDraft(draft);
  return parsed.ok && !samePreferences(parsed.preferences, saved);
}
