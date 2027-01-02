/** Un aviso para todas las cuentas que la persona aún no ha marcado como leído (ADR 0115). */
export type Announcement = {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  /** La página de la web que se enlaza debajo, si lleva. */
  readonly link: 'terms' | 'privacy' | 'support' | null;
};
