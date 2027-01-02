import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { userQueryKeys } from '@/core/query';
import { getSessionUser, useSessionUser } from '@/features/auth';
import { useForgetMyProfessional } from '@/features/links';
import { CONSENT_VERSIONS, useSetConsentAnswers, type ConsentPurpose } from '@/features/onboarding';
import { useSetPhotoConsent } from '@/features/photos';

import { consentsRepository } from '../data/consents-repository';
import {
  isHealthConsentWithdrawn,
  withConsent,
  type ConsentRecord,
  type RevocablePurpose,
} from '../domain/consent-status';

export const privacyKeys = userQueryKeys('privacy');

const consentsKey = (userId: string) => privacyKeys.scoped(userId, 'consents');

/** Lo último que ha dicho la persona con sesión sobre cada finalidad. */
export function useConsents() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: consentsKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => consentsRepository.current(userId),
  });
}

/** Cada cambio lleva la cuenta que lo pidió: «Reintentar» o la confirmación pueden pulsarse con otra sesión ya abierta, y el servidor actúa sobre la del momento. */
function requireOwner(owner: string | undefined): string {
  if (owner === undefined || getSessionUser()?.id !== owner) {
    throw new AppError('auth');
  }
  return owner;
}

/**
 * Pone al día lo que depende de lo que el servidor acaba de confirmar SIN esperar a otra lectura (si esa fallara, la app seguiría dejando subir
 * fotos o enseñando a un profesional que ya no lo es):
 *   - fotos: la pantalla de subir vuelve a pedir el permiso (o deja de pedirlo);
 *   - datos de salud retirados: ya no hay profesional, y todo lo demás (el plan, «Hoy», los check-ins) se vuelve a leer.
 */
function useApplySaved() {
  const queryClient = useQueryClient();
  const forgetMyProfessional = useForgetMyProfessional();
  const setPhotoConsent = useSetPhotoConsent();
  return (owner: string, saved: readonly ConsentRecord[]): void => {
    queryClient.setQueryData<readonly ConsentRecord[]>(consentsKey(owner), (records) =>
      // Sin lista no se inventa una a medias: parecería que el resto no se ha preguntado nunca.
      records === undefined ? undefined : saved.reduce(withConsent, records),
    );
    const photos = saved.find(({ purpose }) => purpose === 'progress_photos');
    if (photos !== undefined) {
      setPhotoConsent(owner, photos.granted);
    }
    if (isHealthConsentWithdrawn(saved)) {
      forgetMyProfessional(owner);
      void queryClient.invalidateQueries();
      return;
    }
    // Corta una lectura que ya estuviera en marcha: su respuesta, de antes del cambio, lo taparía.
    void queryClient.invalidateQueries({ queryKey: consentsKey(owner) });
  };
}

export type ConsentChange = { readonly purpose: RevocablePurpose; readonly granted: boolean };

/**
 * Da o retira un permiso. `change` lanza el `AppError`, y no un callback de `mutate`: el aviso sale aunque la pantalla se cierre mientras se
 * guarda. Con otra sesión ya abierta no se manda nada.
 */
export function useChangeConsent() {
  const userId = useSessionUser()?.id;
  const applySaved = useApplySaved();
  const mutation = useMutation({
    mutationFn: async ({
      owner,
      purpose,
      granted,
    }: ConsentChange & { owner: string | undefined }) => ({
      owner: requireOwner(owner),
      saved: await consentsRepository.record(purpose, granted, 'settings'),
    }),
    onSuccess: ({ owner, saved }) => {
      applySaved(owner, [saved]);
    },
  });
  return {
    change: (next: ConsentChange) => mutation.mutateAsync({ ...next, owner: userId }),
    pending: mutation.isPending ? mutation.variables : null,
  };
}

export type RenewedAnswer = { readonly purpose: ConsentPurpose; readonly granted: boolean };

/**
 * Guarda lo que se contesta cuando ha cambiado un texto (ADR 0114), una respuesta detrás de otra. Si falla a medias se repite entero: guardar lo
 * que ya consta no añade nada. Al confirmar la última, la zona de la persona se abre sola.
 */
export function useRenewConsents() {
  const userId = useSessionUser()?.id;
  const applySaved = useApplySaved();
  const setAnswers = useSetConsentAnswers();
  const mutation = useMutation({
    mutationFn: async ({
      owner,
      answers,
    }: {
      owner: string | undefined;
      answers: readonly RenewedAnswer[];
    }) => {
      const saved: ConsentRecord[] = [];
      for (const { purpose, granted } of answers) {
        requireOwner(owner);
        saved.push(await consentsRepository.record(purpose, granted, 'app'));
      }
      return { owner: requireOwner(owner), saved };
    },
    onSuccess: ({ owner, saved }) => {
      applySaved(owner, saved);
      setAnswers(
        owner,
        saved.map(({ purpose, granted }) => ({
          purpose,
          granted,
          version: CONSENT_VERSIONS[purpose],
        })),
      );
    },
  });
  return {
    renew: (answers: readonly RenewedAnswer[]) => mutation.mutateAsync({ owner: userId, answers }),
    pending: mutation.isPending,
    failed: mutation.isError,
  };
}
