import { useCallback, useEffect, useState } from 'react';

/**
 * Cuenta atrás en segundos que arranca al montarse (el código acaba de enviarse) y se puede reiniciar. Sirve para no dejar
 * pedir otro código antes de que el servidor lo permita.
 */
export function useCooldown(seconds: number) {
  const [remaining, setRemaining] = useState(seconds);

  useEffect(() => {
    if (remaining <= 0) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setRemaining((current) => current - 1);
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [remaining]);

  const restart = useCallback(() => {
    setRemaining(seconds);
  }, [seconds]);

  return { remaining, restart };
}
