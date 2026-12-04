import { AppError } from '@/core/errors';

/**
 * ¿Falló una edición porque la fila ya había cambiado desde que se leyó? (T4.14, ADR 0041.) El repositorio lo señala con el código
 * `conflict`: otro dispositivo (u otra pestaña) guardó antes. La pantalla cierra entonces el editor para que se vea lo que hay
 * ahora, en vez de dejar al usuario volver a pulsar «Guardar» sin haberlo visto.
 */
export function isStaleEdit(error: unknown): boolean {
  return error instanceof AppError && error.code === 'conflict';
}
