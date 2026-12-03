import { useEffect } from 'react';

import { setLogContext } from '@/core/logging';

import { roleForLogs, type AppAccess } from '../domain/access';

/** Anota en los registros el rol de la zona en la que está la persona (etiqueta `role` de Sentry; ADR 0024). */
export function useReportRoleToLogs(access: AppAccess): void {
  useEffect(() => {
    const role = roleForLogs(access);
    if (role !== undefined) {
      setLogContext({ role });
    }
  }, [access]);
}
