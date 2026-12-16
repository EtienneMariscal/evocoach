/** El valor de un parámetro de ruta: `string`, o una lista si se repite (se toma el primero); vacío si no viene. */
export function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}
