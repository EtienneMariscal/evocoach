import { useCallback, useEffect, useState } from 'react';

import {
  REST_STEP_SECONDS,
  extendedRestEnd,
  reducedRestEnd,
  restEndsAt,
  secondsLeft,
} from '../domain/rest-timer';

/** Cada cuánto se repinta el contador mientras corre: una vez por segundo. */
const TICK_MS = 1000;

export type RestTimer = {
  /** Los segundos que quedan, o `null` si no hay descanso en marcha. `0` = ya ha acabado. */
  readonly remaining: number | null;
  /** Los segundos del descanso entero, con lo que se le haya sumado: lo que queda se mide contra ellos. */
  readonly total: number;
  /** Empieza un descanso de `seconds` (sustituye al que hubiera). */
  readonly start: (seconds: number) => void;
  /** Suma `REST_STEP_SECONDS` al descanso (si ya había acabado, empieza otro de esa duración). */
  readonly extend: () => void;
  /** Resta `REST_STEP_SECONDS` al descanso (si queda menos, acaba). */
  readonly reduce: () => void;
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
  const [total, setTotal] = useState(0);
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
    setTotal(seconds);
  }, []);

  /** Mueve el final del descanso en marcha con `move`; sin ninguno no hace nada. */
  const adjust = useCallback(
    (move: typeof extendedRestEnd) => {
      if (endsAt === null) {
        return;
      }
      const current = Date.now();
      const end = move(endsAt, current, REST_STEP_SECONDS);
      const left = secondsLeft(end, current);
      setNow(current);
      setEndsAt(end);
      // Alargar uno terminado empieza otro; si no, el entero solo crece cuando lo que queda ya no cabe en él.
      setTotal((value) => (current >= endsAt ? left : Math.max(value, left)));
    },
    [endsAt],
  );
  const extend = useCallback(() => {
    adjust(extendedRestEnd);
  }, [adjust]);
  const reduce = useCallback(() => {
    adjust(reducedRestEnd);
  }, [adjust]);

  const skip = useCallback(() => {
    setEndsAt(null);
  }, []);

  const remaining = endsAt === null ? null : secondsLeft(endsAt, now);
  return { remaining, total, start, extend, reduce, skip };
}
