import { skipToken, useQuery } from '@tanstack/react-query';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useSessionUser } from '@/features/auth';

import { onboardingRepository } from '../data/onboarding-repository';
import type { OnboardingState } from '../domain/onboarding';

/** La clave de la consulta del estado del alta de una persona (por usuario: no se mezcla con la de otra cuenta). */
export const onboardingStateKey = (userId: string) => ['onboarding', 'state', userId] as const;

/**
 *   signed-out  no hay sesión
 *   loading     se está leyendo el perfil
 *   error       no se pudo leer (sin red, por ejemplo): se puede reintentar
 *   needed      la persona aún no ha completado el alta
 *   done        el alta está completa
 */
export type OnboardingStatus = 'signed-out' | 'loading' | 'error' | 'needed' | 'done';

export type OnboardingStateResult = {
  readonly status: OnboardingStatus;
  readonly state: OnboardingState | null;
  readonly errorCode: AppErrorCode | null;
  readonly retry: () => void;
};

/**
 * Lee del perfil si la persona con sesión ya completó el alta y con qué rol. El rol no cambia una vez fijado, así que el
 * dato no caduca (`staleTime` infinito); lo actualiza quien completa el alta o `invalidateQueries`. Lo usa la navegación por
 * rol (`useAppAccess`). Límite conocido: el dato solo vive en memoria, así que un arranque en frío sin red no sabe la zona
 * hasta poder leerlo; T6.7 (caché de consultas persistida) lo resuelve (ADR 0017). Los reintentos los decide la política de
 * la app (`shouldRetry`, en el `QueryClient`): solo lo pasajero (red, servidor), nunca un error de permisos o de datos.
 */
export function useOnboardingState(): OnboardingStateResult {
  const user = useSessionUser();
  const userId = user?.id;
  const query = useQuery({
    queryKey: onboardingStateKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => onboardingRepository.readState(userId),
    staleTime: Infinity,
  });

  const retry = () => {
    void query.refetch();
  };
  if (userId === undefined) {
    return { status: 'signed-out', state: null, errorCode: null, retry };
  }
  if (query.data !== undefined) {
    return {
      status: query.data.completed ? 'done' : 'needed',
      state: query.data,
      errorCode: null,
      retry,
    };
  }
  if (query.isError) {
    return { status: 'error', state: null, errorCode: mapSupabaseError(query.error).code, retry };
  }
  return { status: 'loading', state: null, errorCode: null, retry };
}
