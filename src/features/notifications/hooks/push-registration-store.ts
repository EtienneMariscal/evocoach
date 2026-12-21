import { create } from 'zustand';

import type { PushRegistrationStatus } from '../domain/push-card';

type PushRegistrationState = {
  /** La cuenta a la que pertenece lo de abajo; `null` sin sesión. */
  readonly userId: string | null;
  readonly status: PushRegistrationStatus;
  /** El token que esta cuenta registró en ESTE arranque de la app: es el que se revoca al cerrar la sesión. */
  readonly token: string | null;
  readonly begin: (userId: string) => void;
  readonly succeed: (userId: string, token: string) => void;
  readonly fail: (userId: string) => void;
  readonly revoked: () => void;
  readonly reset: () => void;
};

/**
 * Cómo va el registro del token de ESTE dispositivo para la cuenta con sesión (T8.5, ADR 0074). Solo en memoria: el token no se guarda en
 * el dispositivo (cada arranque con el permiso concedido lo vuelve a registrar) y no sale de este almacén más que para revocarlo.
 * Las escrituras de otra cuenta (`userId` distinto) se ignoran: un registro que acaba tarde no pisa a la cuenta que ya entró.
 */
export const usePushRegistration = create<PushRegistrationState>()((set, get) => ({
  userId: null,
  status: 'idle',
  token: null,
  begin: (userId) => {
    set({ userId, status: 'registering', token: null });
  },
  succeed: (userId, token) => {
    if (get().userId === userId) {
      set({ status: 'registered', token });
    }
  },
  fail: (userId) => {
    if (get().userId === userId) {
      set({ status: 'failed', token: null });
    }
  },
  revoked: () => {
    set({ status: 'revoked', token: null });
  },
  reset: () => {
    set({ userId: null, status: 'idle', token: null });
  },
}));
