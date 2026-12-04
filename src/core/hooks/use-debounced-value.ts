import { useEffect, useState } from 'react';

/**
 * Devuelve `value` solo cuando ha pasado `delayMs` sin que cambie. Sirve para no lanzar una búsqueda por cada tecla (plan §8.1:
 * debounce de 250 ms). El primer valor se devuelve al instante, y un valor que vuelve a ser el de antes cancela la espera.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (Object.is(debounced, value)) {
      return;
    }
    const timer = setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs, debounced]);

  return debounced;
}
