import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { plansRepository } from '../data/plans-repository';
import type { AssignInput } from '../domain/assign-form';
import type { PlanInput } from '../domain/plan-form';

const plansKeys = userQueryKeys('plans');

/** Todo lo de planes de una cuenta: lo que hay que invalidar al crear uno (cualquier lista puede cambiar). */
export const plansKey = (userId: string) => plansKeys.user(userId);

/** La lista de planes de un cliente, o de las plantillas con `null`. */
export const plansListKey = (userId: string, clientId: string | null) =>
  plansKeys.scoped(userId, 'list', clientId ?? 'templates');

/** Un plan con su estructura (T4.8). Cuelga de la familia de la cuenta, así que `plansKey` también la invalida. */
export const planDetailKey = (userId: string, planId: string) =>
  plansKeys.scoped(userId, 'detail', planId);

/** Los planes de un cliente (`clientId`) o las plantillas del profesional (`null`). */
export function usePlans(clientId: string | null) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: plansListKey(userId ?? '', clientId),
    queryFn: userId === undefined ? skipToken : () => plansRepository.list(clientId),
  });
}

/** Qué clientes tienen dieta o rutina vigente (filtros de Clientes, ADR 0106). Publicar y archivar la invalidan, como todo lo de planes. */
export function useActivePlans() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: plansKeys.scoped(userId ?? '', 'active'),
    queryFn: userId === undefined ? skipToken : () => plansRepository.active(),
  });
}

/**
 * Guarda un plan como plantilla nueva (T4.15, ADR 0042) y devuelve el id de la plantilla. Al terminar, también si falla, se
 * invalida la lista de plantillas (la única que cambia: el plan de origen no se toca). Como en `useCreatePlan`, no se devuelve la
 * promesa de la invalidación: la pantalla abre la plantilla sin esperar a que se refresque la lista. Los fallos los muestra quien llama.
 */
export function useSaveAsTemplate(planId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => {
      if (userId === undefined) {
        return Promise.reject(new AppError('auth'));
      }
      return plansRepository.saveAsTemplate(planId, name);
    },
    onSettled: () => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: plansListKey(userId, null) });
      }
    },
  });
}

/**
 * Asigna una plantilla a un cliente (T4.16, ADR 0043): copia la plantilla como borrador del cliente y devuelve el id del plan nuevo.
 * Al terminar, también si falla, se invalida la lista de planes de ESE cliente (la única que cambia: la plantilla no se toca). Como
 * en `useCreatePlan`, no se devuelve la promesa de la invalidación: la pantalla abre el plan nuevo sin esperar a la lista. Los
 * fallos los muestra quien llama.
 */
export function useAssignTemplate(templateId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, startsOn }: AssignInput & { clientId: string }) => {
      if (userId === undefined) {
        return Promise.reject(new AppError('auth'));
      }
      return plansRepository.assignTemplate(templateId, clientId, startsOn);
    },
    onSettled: (_plan, _error, { clientId }) => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: plansListKey(userId, clientId) });
      }
    },
  });
}

/**
 * Publica (borrador → activo, o los cambios de un plan activo) o archiva el plan de un cliente (T4.17, ADR 0044). Las dos
 * mutaciones devuelven el plan como queda y, al terminar, también si fallan, invalidan todo lo de planes de la cuenta: publicar
 * archiva OTRO plan del mismo cliente (el activo anterior) y cambia el estado de este, así que cambian su ficha, la lista de planes
 * del cliente y el plan que se está viendo. Como en `useCreatePlan`, no se devuelve la promesa de la invalidación. Los fallos los
 * muestra quien llama.
 */
function usePlanTransition(action: 'publish' | 'archive', planId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => {
      if (userId === undefined) {
        return Promise.reject(new AppError('auth'));
      }
      return action === 'publish'
        ? plansRepository.publish(planId)
        : plansRepository.archive(planId);
    },
    onSettled: () => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: plansKey(userId) });
      }
    },
  });
}

export const usePublishPlan = (planId: string) => usePlanTransition('publish', planId);

export const useArchivePlan = (planId: string) => usePlanTransition('archive', planId);

/**
 * Crea un plan vacío (borrador) para un cliente o, con `null`, una plantilla. Al terminar, también si falla, se invalida todo lo de
 * planes de la cuenta. No se devuelve la promesa de la invalidación (TanStack la esperaría antes de dar la mutación por hecha: la
 * pantalla no tiene que aguardar a que se refresque la lista para volver atrás). Los fallos los muestra quien llama.
 */
export function useCreatePlan(clientId: string | null) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PlanInput) => {
      if (userId === undefined) {
        return Promise.reject(new AppError('auth'));
      }
      return plansRepository.create(userId, clientId, input);
    },
    onSettled: () => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: plansKey(userId) });
      }
    },
  });
}
