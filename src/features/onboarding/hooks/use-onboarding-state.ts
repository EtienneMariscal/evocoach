import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { isWaitingForNetwork, useRetryRead, userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { onboardingRepository } from '../data/onboarding-repository';
import type { ConsentAnswer, OnboardingState } from '../domain/onboarding';

const onboardingKeys = userQueryKeys('onboarding');

/** La clave de la consulta del estado del alta de una persona (por cuenta: no se mezcla con la de otra, ADR 0023). */
export const onboardingStateKey = (userId: string) => onboardingKeys.scoped(userId, 'state');

/**
 *   signed-out  no hay sesión
 *   loading     se está leyendo el perfil
 *   error       no se pudo leer (sin red, por ejemplo): se puede reintentar
 *   needed      la persona aún no ha completado el alta
 *   done        el alta está completa
 */
export type OnboardingStatus = 'signed-out' | 'loading' | 'error' | 'needed' | 'done';

/** Cambia el estado ya leído y lo vuelve a leer. Sin estado no se inventa uno. */
function useUpdateState() {
  const queryClient = useQueryClient();
  return useCallback(
    (userId: string, change: (state: OnboardingState) => OnboardingState): void => {
      const queryKey = onboardingStateKey(userId);
      queryClient.setQueryData<OnboardingState>(queryKey, (state) =>
        state === undefined ? undefined : change(state),
      );
      void queryClient.invalidateQueries({ queryKey });
    },
    [queryClient],
  );
}

/**
 * Anota que la cuenta se borrará en esa fecha, o que ya no (`null`), en cuanto lo confirma el servidor (T9.4): la navegación cambia de zona sin
 * esperar a otra lectura. Después se vuelve a leer, lo que además corta una lectura de antes que siguiera en marcha y taparía el cambio.
 */
export function useSetDeletesAt() {
  const update = useUpdateState();
  return useCallback(
    (userId: string, deletesAt: string | null): void => {
      update(userId, (state) => ({ ...state, deletesAt }));
    },
    [update],
  );
}

/** Anota lo que la persona acaba de contestar (ADR 0114), igual que la fecha de borrado: con la última respuesta, su zona se abre sola. */
export function useSetConsentAnswers() {
  const update = useUpdateState();
  return useCallback(
    (userId: string, answers: readonly ConsentAnswer[]): void => {
      update(userId, (state) => ({
        ...state,
        consents: [
          ...(state.consents ?? []).filter(
            ({ purpose }) => !answers.some((answer) => answer.purpose === purpose),
          ),
          ...answers,
        ],
      }));
    },
    [update],
  );
}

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
 * hasta poder leerlo; T6.7 (caché de consultas persistida) lo resuelve (ADR 0017): lo restaurado del disco queda invalidado y se
 * vuelve a leer aunque el `staleTime` sea infinito. Los reintentos los decide la política de la app (`shouldRetry`, en el `QueryClient`): solo lo pasajero (red, servidor), nunca un error de permisos o de datos.
 */
export function useOnboardingState(): OnboardingStateResult {
  const user = useSessionUser();
  const userId = user?.id;
  const query = useQuery({
    queryKey: onboardingStateKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => onboardingRepository.readState(userId),
    staleTime: Infinity,
  });

  const retryRead = useRetryRead();
  const retry = () => {
    void retryRead(query.refetch);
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
  if (isWaitingForNetwork(query)) {
    // Sin red la consulta espera a que vuelva (y sigue sola): hasta entonces es un error de red con «Reintentar», no «cargando».
    return { status: 'error', state: null, errorCode: 'network', retry };
  }
  return { status: 'loading', state: null, errorCode: null, retry };
}
