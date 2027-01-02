import { useMutation } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { getSessionUser, useSessionUser } from '@/features/auth';

import { reportsRepository } from '../data/reports-repository';
import type { Report } from '../domain/report-form';

/** Envía una denuncia. Con otra sesión ya abierta («Reintentar» puede pulsarse después) no se manda: saldría en nombre de otra persona. */
export function useSendReport() {
  const owner = useSessionUser()?.id;
  return useMutation({
    mutationFn: async (report: Report) => {
      if (owner === undefined || getSessionUser()?.id !== owner) {
        throw new AppError('auth');
      }
      await reportsRepository.send(report);
    },
  });
}
