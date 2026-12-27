import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { userQueryKeys } from '@/core/query';
import { getSessionUser, useSessionUser } from '@/features/auth';
import { useForgetMyProfessional } from '@/features/links';
import { useSetPhotoConsent } from '@/features/photos';

import { consentsRepository } from '../data/consents-repository';
import { withConsent, type ConsentRecord, type RevocablePurpose } from '../domain/consent-status';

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

export type ConsentChange = { readonly purpose: RevocablePurpose; readonly granted: boolean };

/**
 * Da o retira un permiso. `change` lanza el `AppError`, y no un callback de `mutate`: el aviso sale aunque la pantalla se cierre mientras se
 * guarda. Al confirmar el servidor, lo que depende del permiso se pone al día SIN esperar a otra lectura (si esa fallara, la app seguiría
 * dejando subir fotos o enseñando a un profesional que ya no lo es):
 *   - fotos: la pantalla de subir vuelve a pedir el permiso (o deja de pedirlo);
 *   - datos de salud retirados: ya no hay profesional, y todo lo demás (el plan, «Hoy», los check-ins) se vuelve a leer.
 *
 * Cada cambio lleva la cuenta que lo pidió: «Reintentar» o la confirmación pueden pulsarse con otra sesión ya abierta, y el servidor actúa sobre
 * la del momento. Entonces no se manda nada.
 */
export function useChangeConsent() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const forgetMyProfessional = useForgetMyProfessional();
  const setPhotoConsent = useSetPhotoConsent();
  const mutation = useMutation({
    mutationFn: async ({
      owner,
      purpose,
      granted,
    }: ConsentChange & { owner: string | undefined }) => {
      if (owner === undefined || getSessionUser()?.id !== owner) {
        throw new AppError('auth');
      }
      return { owner, saved: await consentsRepository.record(purpose, granted) };
    },
    onSuccess: ({ owner, saved }) => {
      queryClient.setQueryData<readonly ConsentRecord[]>(consentsKey(owner), (records) =>
        // Sin lista no se inventa una de una sola fila: parecería que el resto no se ha preguntado nunca.
        records === undefined ? undefined : withConsent(records, saved),
      );
      if (saved.purpose === 'progress_photos') {
        setPhotoConsent(owner, saved.granted);
      }
      if (saved.purpose === 'health_data' && !saved.granted) {
        forgetMyProfessional(owner);
        void queryClient.invalidateQueries();
        return;
      }
      // Corta una lectura que ya estuviera en marcha: su respuesta, de antes del cambio, lo taparía.
      void queryClient.invalidateQueries({ queryKey: consentsKey(owner) });
    },
  });
  return {
    change: (next: ConsentChange) => mutation.mutateAsync({ ...next, owner: userId }),
    pending: mutation.isPending ? mutation.variables : null,
  };
}
