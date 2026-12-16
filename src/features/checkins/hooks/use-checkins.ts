import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { checkinsRepository } from '../data/checkins-repository';
import type { QuestionInput } from '../domain/question';

const checkinsKeys = userQueryKeys('checkins');

/** Todo lo de cuestionarios de una cuenta: lo que hay que invalidar al escribir (la lista lleva el recuento de preguntas). */
export const checkinsKey = (userId: string) => checkinsKeys.user(userId);

/** La lista de cuestionarios del profesional. */
export const checkinTemplatesKey = (userId: string) => checkinsKeys.scoped(userId, 'list');

/** Un cuestionario con sus preguntas vigentes. Cuelga de la familia de la cuenta, así que `checkinsKey` también la invalida. */
export const checkinTemplateKey = (userId: string, templateId: string) =>
  checkinsKeys.scoped(userId, 'detail', templateId);

/** El cuestionario asignado a un cliente (T7.7). También cuelga de la familia de la cuenta: archivar un cuestionario lo invalida. */
export const checkinAssignmentKey = (userId: string, clientId: string) =>
  checkinsKeys.scoped(userId, 'assignment', clientId);

/** El check-in que el CLIENTE tiene por responder, con sus preguntas (T7.9, ADR 0066). */
export const pendingCheckinKey = (userId: string) => checkinsKeys.scoped(userId, 'pending');

/** Lo que el cliente lleva respondido de su check-in sin enviar (el borrador local). Solo vive en la caché de la cuenta. */
export const checkinDraftKey = (userId: string) => checkinsKeys.scoped(userId, 'draft');

/** La bandeja del profesional: los check-ins enviados sin revisar (T7.10, ADR 0067). */
export const checkinInboxKey = (userId: string) => checkinsKeys.scoped(userId, 'inbox');

/** Los check-ins enviados y revisados de un cliente: para el profesional, los de uno de sus clientes; para el cliente, los suyos. */
export const clientCheckinsKey = (userId: string, clientId: string) =>
  checkinsKeys.scoped(userId, 'records', clientId);

/** Un check-in enviado con sus respuestas y, si lo hay, el comentario del profesional. */
export const checkinRecordKey = (userId: string, checkinId: string) =>
  checkinsKeys.scoped(userId, 'record', checkinId);

/** Los cuestionarios vigentes del profesional, con cuántas preguntas tiene cada uno. */
export function useCheckinTemplates() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: checkinTemplatesKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => checkinsRepository.list(),
  });
}

/** Un cuestionario con sus preguntas vigentes, o `null` si ya no está (archivado, ajeno). */
export function useCheckinTemplate(templateId: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: checkinTemplateKey(userId ?? '', templateId),
    queryFn: userId === undefined ? skipToken : () => checkinsRepository.read(templateId),
  });
}

/**
 * Crea un cuestionario vacío y devuelve su id. Al terminar, también si falla, se invalida todo lo de cuestionarios de la cuenta. No
 * se devuelve la promesa de la invalidación: la pantalla abre el cuestionario nuevo sin esperar a que se refresque la lista. Los
 * fallos los muestra quien llama.
 */
export function useCreateCheckinTemplate() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => {
      if (userId === undefined) {
        return Promise.reject(new AppError('auth'));
      }
      return checkinsRepository.create(userId, name);
    },
    onSettled: () => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: checkinsKey(userId) });
      }
    },
  });
}

/**
 * Lo común de cada escritura sobre un cuestionario ya abierto: al terminar, también si falla, se vuelve a leer todo lo de
 * cuestionarios de la cuenta, y la escritura sigue «en curso» hasta que termina esa lectura (como en el constructor de planes, ADR
 * 0041): así la pantalla no ofrece actuar sobre una pregunta que acaba de cambiar con lo que se leyó antes de guardar.
 */
export function useTemplateMutation<Input, Output = void>(
  write: (input: Input) => Promise<Output>,
) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) =>
      userId === undefined ? Promise.reject(new AppError('auth')) : write(input),
    onSettled: () =>
      userId === undefined
        ? undefined
        : queryClient.invalidateQueries({ queryKey: checkinsKey(userId) }),
  });
}

/** Cambia el nombre del cuestionario. */
export function useRenameCheckinTemplate(templateId: string) {
  return useTemplateMutation<string>((name) => checkinsRepository.rename(templateId, name));
}

/** Archiva el cuestionario (no se borra: lo ya respondido sigue siendo de sus preguntas). */
export function useArchiveCheckinTemplate(templateId: string) {
  return useTemplateMutation<void>(() => checkinsRepository.archive(templateId));
}

/** Añade una pregunta al final del cuestionario. */
export function useAddQuestion(templateId: string) {
  return useTemplateMutation<QuestionInput, string>((input) =>
    checkinsRepository.addQuestion(templateId, input),
  );
}

/** Edita una pregunta: la vigente se archiva y se crea otra en su posición, en una sola transacción. */
export function useReplaceQuestion() {
  return useTemplateMutation<QuestionInput & { questionId: string }, string>(
    ({ questionId, ...input }) => checkinsRepository.replaceQuestion(questionId, input),
  );
}

/** Quita una pregunta del cuestionario (se archiva: sigue en el historial de quien ya la respondió). */
export function useArchiveQuestion() {
  return useTemplateMutation<string>((questionId) =>
    checkinsRepository.archiveQuestion(questionId),
  );
}

/** Pone las preguntas en el orden de la lista (la lista COMPLETA de las vigentes). */
export function useReorderQuestions(templateId: string) {
  return useTemplateMutation<readonly string[]>((questionIds) =>
    checkinsRepository.reorderQuestions(templateId, questionIds),
  );
}
