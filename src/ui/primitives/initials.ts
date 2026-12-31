/** Las iniciales de un nombre: la de la primera palabra y la de la última («María del Carmen Ruiz» → «MR»). Vacío si no hay letras. */
export function initials(name: string): string {
  const letters = name
    .split(/\s+/u)
    .map((word) => /\p{L}/u.exec(word)?.[0])
    .filter((letter) => letter !== undefined);
  const first = letters[0] ?? '';
  const last = letters.length > 1 ? (letters[letters.length - 1] ?? '') : '';
  return `${first}${last}`.toLocaleUpperCase('es-ES');
}
