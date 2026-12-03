/**
 * El vínculo del cliente con su profesional (T3.3). TypeScript puro. Un cliente tiene como mucho uno abierto (1:1, plan §4.3);
 * lo crea el canje de una invitación (en el alta o después) y lo termina cualquiera de las dos partes (T3.5).
 */
export type MyProfessional = {
  /** El id del vínculo, para terminarlo (`end_link`). */
  readonly linkId: string;
  /** Instante ISO-8601 en UTC. */
  readonly startedAt: string;
  readonly fullName: string;
  readonly businessName: string | null;
};
