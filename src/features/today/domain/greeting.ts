/** Cómo se saluda a una persona: la primera palabra de su nombre («Lucía Martín Ruiz» → «Lucía»). `null` si no hay ninguna. */
export function firstName(fullName: string | null | undefined): string | null {
  return fullName?.trim().split(/\s+/u)[0] || null;
}
