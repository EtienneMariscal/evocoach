import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { AppError, toAppError } from '@/core/errors';
import { getSessionUser, useSessionUser } from '@/features/auth';

import { dataExportRepository } from '../data/data-export-repository';
import { privacyKeys } from './use-consents';

/** Pedir y bajar son de la cuenta que pulsó: «Reintentar» puede pulsarse con otra sesión ya abierta. Entonces no se manda nada. */
function assertOwner(owner: string | undefined): asserts owner is string {
  if (owner === undefined || getSessionUser()?.id !== owner) {
    throw new AppError('auth');
  }
}

/**
 * La copia de los datos de la cuenta (T9.6, ADR 0091). El servidor prepara un archivo por llamada: `prepare` llama hasta que está lista, y si se corta,
 * volver a llamarlo sigue por donde iba. Las dos acciones lanzan el `AppError`, y no un callback de `mutate`: el aviso sale aunque la pantalla se cierre.
 */
export function useDataExport() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const [prepared, setPrepared] = useState(0);
  const key = (owner: string) => privacyKeys.scoped(owner, 'export');
  const ready = useQuery({
    queryKey: key(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => dataExportRepository.ready(),
    // Caduca en un día: guardada en el disco, al abrir la app se ofrecería una que ya no está.
    meta: { persist: false },
  });

  const preparing = useMutation({
    mutationFn: async (owner: string | undefined) => {
      let copy;
      setPrepared(0);
      do {
        assertOwner(owner);
        copy = await dataExportRepository.prepare();
        setPrepared(copy.files);
      } while (copy.expiresAt === null);
      queryClient.setQueryData(key(owner), copy);
    },
  });

  const downloading = useMutation({
    mutationFn: async ({ owner, file }: { owner: string | undefined; file: number }) => {
      assertOwner(owner);
      try {
        return await dataExportRepository.downloadUrl(file);
      } catch (error) {
        if (toAppError(error).code === 'not_found') {
          // Ha caducado con la pantalla abierta: se vuelve a ofrecer prepararla.
          queryClient.setQueryData(key(owner), null);
        }
        throw error;
      }
    },
  });

  return {
    /** La que se puede descargar, o `null`. */
    copy: ready.data ?? null,
    prepare: () => preparing.mutateAsync(userId),
    /** Cuántos archivos lleva, mientras la prepara. */
    prepared: preparing.isPending ? prepared : null,
    downloadUrl: (file: number) => downloading.mutateAsync({ owner: userId, file }),
    downloading: downloading.isPending ? downloading.variables.file : null,
  };
}
