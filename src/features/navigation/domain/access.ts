/**
 * A qué zona de la app puede entrar la persona. Es lo único que deciden las guardas de la raíz (`AppNavigator`):
 *
 *   loading       aún no se sabe (se está leyendo la sesión o el perfil): no se enseña nada con datos
 *   error         no se pudo saber (sin red, por ejemplo): se puede reintentar o cerrar la sesión
 *   auth          pantallas de acceso: sin sesión, o con ella pero eligiendo contraseña nueva (recuperación)
 *   onboarding    con sesión pero sin el alta completa
 *   professional  alta completa con el rol de profesional
 *   client        alta completa con el rol de cliente
 *   renewal       ha cambiado algo de lo que aceptó y aún no ha contestado (ADR 0114)
 *   leaving       ha pedido borrar la cuenta: solo puede cancelarlo o cerrar la sesión (T9.4, ADR 0084)
 *
 * Las zonas son EXCLUYENTES: quien está en una no puede abrir las rutas de otra, ni por enlace ni navegando.
 */
export type AppAccess =
  'loading' | 'error' | 'auth' | 'onboarding' | 'professional' | 'client' | 'renewal' | 'leaving';

/** Estado de la sesión (lo mismo que `SessionStatus` de la feature de acceso; TypeScript avisa si divergen). */
export type SessionPhase = 'loading' | 'signed-out' | 'signed-in' | 'failed';

/** Estado del alta (lo mismo que `OnboardingStatus` de la feature de alta; TypeScript avisa si divergen). */
export type OnboardingPhase = 'signed-out' | 'loading' | 'error' | 'needed' | 'done';

export type AccessInput = {
  readonly session: SessionPhase;
  /** `true` mientras se cambia la contraseña con el código de recuperación: la sesión ya está abierta, la contraseña no. */
  readonly recoveringPassword: boolean;
  readonly onboarding: OnboardingPhase;
  readonly role: 'professional' | 'client' | null;
  /** `true` si hay que volver a preguntarle por algo que aceptó. */
  readonly renewing: boolean;
  /** `true` si hay un borrado de la cuenta pedido y sin cancelar. */
  readonly leaving: boolean;
};

/**
 * El rol que se anota en los registros (la etiqueta `role` de Sentry, ADR 0024) mientras se está en una zona:
 *   professional / client   el de la zona
 *   null                    fuera de las dos zonas (acceso, alta, textos por aceptar, cuenta que se borra): se quita la etiqueta
 *   undefined               aún no se sabe (carga, fallo de lectura): se deja la que hubiera, para no parpadear
 */
export function roleForLogs(access: AppAccess): 'professional' | 'client' | null | undefined {
  switch (access) {
    case 'professional':
    case 'client':
      return access;
    case 'auth':
    case 'onboarding':
    case 'renewal':
    case 'leaving':
      return null;
    case 'loading':
    case 'error':
      return undefined;
  }
}

/**
 * Decide la zona a partir de la sesión y del estado del alta. Pura: sin red ni estado. Ante la duda, nunca abre una zona
 * de datos: sin saber el rol (o con un estado incoherente) la respuesta es `loading` o `error`, no una zona.
 */
export function resolveAccess(input: AccessInput): AppAccess {
  switch (input.session) {
    case 'failed':
      // `SessionGate` no deja llegar hasta aquí con el arranque fallido; por si acaso, no se abre nada.
      return 'error';
    case 'loading':
      return 'loading';
    case 'signed-out':
      return 'auth';
    case 'signed-in':
      break;
  }

  if (input.recoveringPassword) {
    return 'auth';
  }
  switch (input.onboarding) {
    case 'signed-out':
      // Sesión y perfil no pueden discrepar; si pasara un instante, es la pantalla de acceso.
      return 'auth';
    case 'loading':
      return 'loading';
    case 'error':
      return 'error';
    case 'needed':
      return input.leaving ? 'leaving' : 'onboarding';
    case 'done':
      if (input.leaving) {
        return 'leaving';
      }
      // Con el alta completa el rol siempre está; si faltara, no se adivina uno.
      if (input.role === null) {
        return 'error';
      }
      return input.renewing ? 'renewal' : input.role;
  }
}
