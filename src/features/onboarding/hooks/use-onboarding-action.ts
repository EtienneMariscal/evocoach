import { useCallback, useEffect, useRef, useState } from 'react';

import type { AppErrorCode } from '@/core/errors';

import type { OnboardingOutcome } from '../domain/onboarding-outcome';

/**
 * Lanza una acción del alta y lleva su estado: `pending` mientras espera y `error` con el código del último fallo. `run`
 * devuelve el resultado para que la pantalla decida a dónde ir. Si la pantalla ya no está, no toca el estado (completar el
 * alta puede sacar a la persona de la pantalla antes de que la acción termine).
 */
export function useOnboardingAction<Args extends unknown[], T extends object>(
  action: (...args: Args) => Promise<OnboardingOutcome<T>>,
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AppErrorCode | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (...args: Args): Promise<OnboardingOutcome<T>> => {
      setPending(true);
      setError(null);
      const result = await action(...args);
      if (mounted.current) {
        setPending(false);
        setError(result.ok ? null : result.error);
      }
      return result;
    },
    [action],
  );

  return { run, pending, error };
}
