import { z } from 'zod';

/** Los motivos, en el orden en que se ofrecen: los del apartado 7 de los términos de uso. Los mismos que `report_reason` en la base. */
export const REPORT_REASONS = [
  'sexual',
  'minor',
  'harassment',
  'danger',
  'impersonation',
  'privacy',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** El mismo límite que `content_reports_details_valid` (migración 050). */
export const REPORT_DETAILS_MAX_LENGTH = 2000;

export type ReportFormValues = {
  reason: ReportReason | null;
  details: string;
};

export const EMPTY_REPORT_FORM: ReportFormValues = { reason: null, details: '' };

/** Lo que se envía. `clientId` solo lo lleva un profesional: un cliente denuncia siempre a su profesional. */
export type Report = {
  readonly reason: ReportReason;
  readonly details: string | null;
  readonly clientId: string | null;
  readonly photoId: string | null;
};

/** Qué se denuncia, según desde dónde se entra. */
export type ReportTarget = Pick<Report, 'clientId' | 'photoId'>;

/** Hace falta un motivo y, si no se denuncia una foto concreta, decir qué es: sin eso no hay forma de encontrarlo. */
export const reportFormSchema = (target: ReportTarget) =>
  z.object({
    reason: z
      .enum(REPORT_REASONS)
      .nullable()
      .refine((reason) => reason !== null),
    details: z
      .string()
      .trim()
      .refine((details) => details !== '' || target.photoId !== null),
  });

/** La denuncia lista para enviar, o `null` si falta el motivo. */
export function toReport(
  { reason, details }: ReportFormValues,
  target: ReportTarget,
): Report | null {
  const text = details.trim();
  return reason === null ? null : { ...target, reason, details: text === '' ? null : text };
}
