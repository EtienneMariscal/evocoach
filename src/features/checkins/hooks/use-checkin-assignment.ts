import { skipToken, useQuery } from '@tanstack/react-query';

import { useSessionUser } from '@/features/auth';

import { checkinAssignmentRepository } from '../data/assignment-repository';
import type { AssignmentInput } from '../domain/assignment';
import { checkinAssignmentKey, useTemplateMutation } from './use-checkins';

/** El cuestionario de check-in de un cliente y su día, o `null` si no tiene (T7.7, ADR 0064). */
export function useCheckinAssignment(clientId: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: checkinAssignmentKey(userId ?? '', clientId),
    queryFn: userId === undefined ? skipToken : () => checkinAssignmentRepository.read(clientId),
  });
}

/**
 * Asigna (o cambia) el cuestionario y el día de un cliente. Como el resto de escrituras de cuestionarios, al terminar (también si
 * falla) se vuelve a leer todo lo de la cuenta y la escritura no termina hasta entonces.
 */
export function useAssignCheckin(clientId: string) {
  return useTemplateMutation<AssignmentInput>((input) =>
    checkinAssignmentRepository.assign(clientId, input),
  );
}

/** Quita el cuestionario y el día de un cliente. */
export function useClearCheckinAssignment(clientId: string) {
  return useTemplateMutation<void>(() => checkinAssignmentRepository.clear(clientId));
}
