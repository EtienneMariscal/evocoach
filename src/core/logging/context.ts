/** El rol de la persona con sesión, tal como se anota en los registros. Un conjunto cerrado: nunca un dato de la persona. */
export type LogRole = 'professional' | 'client';

/**
 * Lo que acompaña a todos los registros que salgan desde que se fija (ADR 0024). Por ahora solo el rol: es una etiqueta
 * técnica (plan §12: «etiquetas: rol, variante, build (sin PII)») que permite separar en Sentry los fallos de la zona del
 * profesional de los del cliente. Nunca el id de la persona ni su correo: Sentry no asocia usuarios (ADR 0021).
 */
export type LogContext = {
  readonly role: LogRole | null;
};

export type LogContextListener = (context: LogContext) => void;

const EMPTY_CONTEXT: LogContext = { role: null };

let current: LogContext = EMPTY_CONTEXT;
const listeners = new Set<LogContextListener>();

export function getLogContext(): LogContext {
  return current;
}

/** Fija parte del contexto. Avisa a los destinos solo si algo cambia. Nunca lanza: el registro no puede romper la app. */
export function setLogContext(change: { readonly role?: LogRole | null }): void {
  const next: LogContext = { role: change.role === undefined ? current.role : change.role };
  if (next.role === current.role) {
    return;
  }
  current = next;
  for (const listener of listeners) {
    try {
      listener(current);
    } catch {
      // Un destino que falla no impide avisar al resto.
    }
  }
}

/** Añade un destino del contexto (el de Sentry). Devuelve la función que lo quita. */
export function addLogContextListener(listener: LogContextListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Solo para pruebas: vacía el contexto y quita los destinos. */
export function resetLogContext(): void {
  current = EMPTY_CONTEXT;
  listeners.clear();
}
