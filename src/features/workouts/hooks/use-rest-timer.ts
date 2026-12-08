import { useCallback, useEffect, useState } from 'react';

import {
  REST_EXTEND_SECONDS,
  extendedRestEnd,
  restEndsAt,
  secondsLeft,
} from '../domain/rest-timer';

/** Cada cuánto se repinta el contador mientras corre: una vez por segundo. */
const TICK_MS = 1000;

export type RestTimer = {
  /** Los segundos que quedan, o `null` si no hay descanso en marcha. `0` = ya ha acabado. */
  readonly remaining: number | null;
  /** Empieza un descanso de `seconds` (sustituye al que hubiera). */
  readonly start: (seconds: number) => void;
  /** Suma `REST_EXTEND_SECONDS` al descanso (si ya había acabado, empieza otro de esa duración). */
  readonly extend: () => void;
  /** Quita el descanso (el contador desaparece). */
  readonly skip: () => void;
};

/**
 * El temporizador de descanso de una sesión de entreno (T5.4, ADR 0052). Guarda el INSTANTE en que acaba y calcula lo que queda
 * contra el reloj en cada segundo (`rest-timer.ts`): al volver de segundo plano marca lo que de verdad queda. Se para solo al llegar
 * a cero (el intervalo vive mientras queda tiempo). Solo está en memoria: cerrar la pantalla lo borra.
 */
export function useRestTimer(): RestTimer {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const running = endsAt !== null && now < endsAt;

  useEffect(() => {
    if (!running) {
      return;
    }
    const interval = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(interval);
    };
  }, [running]);

  const start = useCallback((seconds: number) => {
    const current = Date.now();
    setNow(current);
    setEndsAt(restEndsAt(current, seconds));
  }, []);

  const extend = useCallback(() => {
    const current = Date.now();
    setNow(current);
    setEndsAt((end) => (end === null ? end : extendedRestEnd(end, current, REST_EXTEND_SECONDS)));
  }, []);

  const skip = useCallback(() => {
    setEndsAt(null);
  }, []);

  return { remaining: endsAt === null ? null : secondsLeft(endsAt, now), start, extend, skip };
}
