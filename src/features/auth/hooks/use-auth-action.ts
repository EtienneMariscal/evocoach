import { useCallback, useEffect, useRef, useState } from 'react';

import type { AppErrorCode } from '@/core/errors';

import type { AuthResult } from '../domain/auth-result';

/**
 * Lanza una acción de autenticación y lleva su estado: `pending` mientras espera y `error` con el código del último fallo.
 * `run` devuelve el resultado para que la pantalla decida a dónde ir. Si la pantalla ya no está, no toca el estado (una
 * sesión abierta puede sacar a la persona de la pantalla antes de que la acción termine).
 */
export function useAuthAction<Args extends unknown[]>(
  action: (...args: Args) => Promise<AuthResult>,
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
    async (...args: Args): Promise<AuthResult> => {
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
