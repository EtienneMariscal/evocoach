# 0014 · Arranque de la sesión sin esperar a la red

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: T2.5 (la parte offline completa es T6.10)

## Contexto

El criterio de T2.5 es «el arranque en frío restaura la sesión sin parpadeo»: la pantalla de carga nativa se mantiene hasta
saber si hay sesión y lo primero que se ve ya es lo definitivo. La forma habitual, preguntar a `supabase-js`
(`getSession` o el evento `INITIAL_SESSION`), **renueva el token si caducó** (dura 1 h). Se comprobó con un test que, sin
red o con la red colgada, eso reintenta con espera creciente durante ~30 s: la pantalla de carga se quedaría puesta todo
ese tiempo, y al terminar `INITIAL_SESSION` llega como «sin sesión» aunque la sesión guardada siga ahí. Es justo el caso
que una app offline-first tiene que cubrir (abrirla al día siguiente en el metro) y contradice los presupuestos del plan §8.1
(arranque ≤ 3 s, «Hoy» offline ≤ 500 ms).

## Decisión

1. **El estado inicial sale del almacenamiento cifrado, sin red** (`readPersistedSession`): se lee la sesión guardada, se
   valida con Zod lo que `supabase-js` exige para darla por válida (tokens y caducidad) y se toma solo `id` y `email` del
   usuario. Una sesión ilegible o incompleta cuenta como «sin sesión». Una sesión con el token caducado **cuenta como con
   sesión**: se renovará cuando haya red.
2. **`INITIAL_SESSION` se ignora**; los demás eventos (`SIGNED_IN`, `SIGNED_OUT`, `TOKEN_REFRESHED`, `USER_UPDATED`,
   `PASSWORD_RECOVERY`) actualizan el estado. Si la renovación se rechaza (token revocado), `supabase-js` borra la sesión y
   emite `SIGNED_OUT`: la app abre y después pasa a «sin sesión». Con la red caída no se pierde nada: el token se renueva
   en el siguiente intento.
3. El almacén (Zustand) guarda **solo** `status` y `{ id, email }`, nunca tokens: esos viven en el cliente y en SecureStore.
4. La clave de almacenamiento se fija (`AUTH_STORAGE_KEY = 'evocoach-auth'`) en vez de la que deriva `supabase-js` del
   host, para poder leerla por nombre.
5. Si el cliente no se puede crear (entorno mal configurado) la sesión pasa a `failed` y la puerta de arranque enseña un
   aviso (con el motivo solo en desarrollo) en lugar de colgar o cerrar la app.

## Consecuencias

- La app abre al instante, también sin red. «Con sesión» al arrancar significa «hay una sesión guardada», no «el servidor la
  ha confirmado hoy»: la seguridad real la da la RLS, que rechaza un token revocado en cada petición.
- Mientras `supabase-js` reintenta la renovación en segundo plano, otras llamadas suyas pueden esperar a ese candado.
  Tratarlo bien (renovación diferida, que la cola de escrituras no se pierda al expirar, cerrar sesión con pendientes) es T6.10.
- Un cierre de sesión que llega antes de terminar la lectura inicial manda sobre ella (`restoreSession` solo actúa mientras
  se carga).

## Alternativas descartadas

| Opción                                                   | Por qué no                                                                                    |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Esperar a `INITIAL_SESSION` / `getSession`               | Pantalla de carga hasta ~30 s sin red; y llega «sin sesión» con una sesión guardada válida.   |
| `getSession` con un límite de tiempo y luego lo guardado | Mismo resultado en el caso normal, pero con un temporizador y dos caminos; leer directamente es más simple y determinista. |
| Guardar en Zustand la sesión completa                    | Copia los tokens a un almacén global en memoria sin necesidad.                                 |
