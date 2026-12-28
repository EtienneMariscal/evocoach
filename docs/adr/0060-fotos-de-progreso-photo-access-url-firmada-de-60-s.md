# 0060 · Fotos de progreso III: `photo-access`, una URL firmada de 60 s con el acceso registrado

- **Estado**: Aceptada
- **Fecha**: 2026-12-14
- **Tarea relacionada**: T7.3 (plan §13, M7: «Edge Function `photo-access` + tests Deno»; aceptación: «Sin vínculo/consentimiento → 403; URL
  caduca a 60 s»). Con una migración (023) y sin dependencias nuevas en la app. Sin despliegue: la función NO está desplegada en ningún
  proyecto (ver «No verificado»).

## Contexto

El profesional lee los metadatos de las fotos de un cliente con vínculo activo y consentimiento (migración 011), pero NO tiene ninguna
política sobre `storage.objects` (013): el archivo solo puede llegarle por una URL que firme alguien con la clave secreta. Esa pieza es la
Edge Function `photo-access`. El plan (§6.2, §7.2) le pide tres cosas: verificar vínculo y consentimiento en cada firma, escribir
`access_logs` y devolver una URL de 60 s, con límite por usuario. El cliente también puede pedir la suya por aquí (plan §6.2: «App
(profesional/cliente)»), aunque con su sesión ya lee su propia carpeta.

Dos hechos del entorno condicionan el diseño: el CI no ejecuta Deno (`db-check` levanta Postgres, Auth y Storage con `-x edge-runtime`;
ADR 0007 dejó `deno test` «para T1.17» y no llegó) y Deno no está instalado en la máquina de desarrollo; sí corren Jest y pgTAP en el CI.

## Decisiones

1. **La autorización, el límite y el registro viven en SQL**, en `public.request_photo_access(p_photo_id uuid) returns text`
   (migración 023: envoltura `SECURITY INVOKER` sobre `private.request_photo_access`, `SECURITY DEFINER`, `search_path` vacío, `EXECUTE` solo
   para `authenticated`; patrón de ADR 0012). Con la sesión de quien pide: sin usuario, `forbidden`; limita a 120 peticiones cada 10
   minutos por usuario (`rate_limited`); busca la foto entre las del propio usuario o las de `private.my_photo_client_ids()` (el mismo
   ayudante que la política de lectura de `progress_photos`: vínculo activo y consentimiento vigente); si no está, `forbidden` (existir,
   ser ajena o no estar consentida es lo mismo: no se enseña qué ids existen); si quien pide NO es el dueño, inserta en `access_logs`
   (`view_photo`, `progress_photo`, el id, vía `photo-access`) en la misma transacción; devuelve `storage_path`, la ruta que guarda la fila.
   Así la parte que decide quién ve qué queda bajo pgTAP en CI (`031`, 53 comprobaciones) y no en código Deno que nada ejecuta, y una
   prueba cruza las 18 combinaciones de seis cuentas y tres fotos para exigir que **pedir una foto y verla bajo la RLS de `progress_photos`
   coincidan**: la función y la política no pueden separarse sin que falle. Se vuelve a comprobar vínculo y consentimiento en cada petición.
2. **Nadie recibe permisos nuevos sobre `access_logs`.** La migración 011 dejó el registro abierto «a T7.3 (`service_role`)»; no hace falta:
   escribe la función definer, y quien firma (la única pieza con la clave secreta) no puede tocar el registro. La prueba lo fija (ningún rol
   de la API tiene más que `SELECT`). **El dueño no deja registro** cuando mira sus propias fotos: el registro es de los accesos de otros
   (plan §7.2). **Se registra antes de firmar**: sin fila no hay ruta y, por tanto, no hay URL. Si la firma falla después, el registro dice que
   alguien pidió una foto sin recibirla (sobreinforma); firmar primero permitiría una URL sin registro, que es lo contrario de lo que
   se quiere. Cada firma deja su fila (no hay deduplicación): el límite de 120 cada 10 minutos acota el ruido que un profesional puede
   meter en el registro del cliente.
3. **La Edge Function solo firma** (`supabase/functions/photo-access/`). POST con `{ photoId }` (contrato Zod en
   `shared/contracts/photo-access.ts`, ADR 0007): lee `Authorization: Bearer <sesión>`, valida el cuerpo, llama a `request_photo_access` con un
   cliente de la sesión de quien pide, comprueba que la ruta devuelta tiene la forma `{uuid}/{uuid}.jpg` (defensa en profundidad: la función
   solo firma fotos de progreso, nunca `..`, otro bucket ni otra extensión), la firma con la clave secreta (`createSignedUrl`, 60 s,
   bucket `progress-photos`) y responde `{ url, expiresInSeconds: 60 }` con `Cache-Control: no-store`. **La ruta no la manda nadie**: el
   cuerpo solo lleva el id y lo que sobre se descarta (comprobado de extremo a extremo). Errores `{ error: { code, message } }` con códigos del
   catálogo de la app (ADR 0018): `validation` 400 (y 405), `auth` 401, `forbidden` 403, `not_found` 404 (la fila se ve pero el archivo no
   está), `rate_limited` 429, `server` 500. La respuesta de error nunca repite la sesión, el id ni la ruta, y el registro de la función
   (`console.error`) solo lleva un código.
4. **Claves y verificación de la sesión.** `verify_jwt` queda **activo** y explícito en `supabase/config.jsonc` (la plataforma valida
   JWT legados HS256 y los de las claves de firma asimétricas, que es nuestro caso; docs «Authorization headers»): rechaza antes de
   ejecutar nada lo que no sea una sesión de usuario, y desplegar con `--no-verify-jwt` sería un cambio visible. No hace falta
   `getUser()`: `request_photo_access` pasa por PostgREST, que valida el JWT de nuevo, y su `auth.uid()` es quien registra y limita. Las
   claves salen de `SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS` (JSON por nombre, la `default`) o, en el CLI local, de
   `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY`. `supabase-js` queda fijado en la misma versión que la app (`2.120.0`) en el
   `deno.json` de la función. No se usa el SDK `@supabase/server` (la documentación lo recomienda para funciones nuevas): es una dependencia
   que no se ha evaluado y esta función solo necesita dos clientes. **Nota (2026-12-28):** las lee con `_shared/platform.ts`, como las otras cuatro
   funciones: sin ninguna `default` vale la única que haya y, al final, las antiguas (`anon` y `service_role`), que esta función no usaba.
5. **La lógica no toca Deno y la ejecuta Jest.** `handler.ts` (flujo y respuestas, con sus dependencias inyectadas) y `errors.ts` (traducción de
   los fallos de PostgREST y Storage) no importan nada de Deno ni de Supabase; `index.ts` solo los conecta con `supabase-js` y
   `Deno.serve`. Las pruebas viven en `supabase/functions/photo-access/__tests__/` y corren en `npm test`, es decir, en el CI. Para eso:
   Jest deja de ignorar `supabase/functions/*/__tests__/` (sigue ignorando el resto de `supabase/`), y `tsc` y ESLint solo excluyen
   `supabase/functions/*/index.ts` (antes, todo `supabase/functions`). Los imports de la lógica llevan la extensión `.ts` como los
   contratos (lo que exige Deno) y las pruebas importan sin ella. Esto matiza el punto 4 de ADR 0007.
6. **`contracts-ping` y el contrato `ping` se borran** (ADR 0007: «desechables: se borran cuando haya un contrato real (T7.3 o antes)»).
   `common.ts` conserva `localDateSchema` y la forma de error genérica `apiErrorSchema`; la prueba de `photo-access` comprueba que su error
   sigue siéndolo.

## Verificado

Medido el 2026-12-14 en local con Supabase CLI 3.4.0, edge-runtime 1.79.5 (Deno 2.1.4) y la migración 023 aplicada con `db reset`:

| Comprobación | Resultado |
| --- | --- |
| `supabase test db` completo | 35 ficheros, 3334 comprobaciones verdes (031: 53; las 18 combinaciones función/RLS, el límite, el vínculo y el consentimiento en cada petición) |
| Mutaciones de la migración contra 031 | 40: 39 detectadas y 1 equivalente declarada (quitar la guarda de «sin usuario»: la búsqueda tampoco encuentra nada), 0 supervivientes |
| Jest de la lógica de la función y del contrato | 151 pruebas (`handler`, `errors`, contrato); las del contrato incluyen que cada código es del catálogo de errores de la app |
| Mutaciones de esa lógica y del contrato | 84: 70 detectadas a la primera y 14 supervivientes (rutas con `.jpeg`, mayúsculas solo en un grupo, `PGRST301` sin el HTTP, precedencia de `statusCode`, la lista cerrada de códigos…) cubiertas con casos nuevos: 84 de 84 |
| Función real (`supabase start`, sesiones de los usuarios de la semilla, foto subida a Storage, consentimiento por RPC) | 29/29: sin sesión, con la clave publicable como sesión y con una inventada → 401; sin consentimiento → 403 y sin registro; con consentimiento → 200 con URL; el token de la URL firma exactamente la ruta de la fila y `exp - iat = 60`; la URL sirve los 134 bytes de la foto como `image/jpeg`; queda UNA fila en `access_logs` (quién, de quién, `view_photo`, `progress_photo`, id, `photo-access`); otro profesional → 403; id inexistente → 403; la dueña → 200 sin registro; campos de ruta en el cuerpo ignorados; cuerpo no JSON o id no UUID → 400; GET → 405; archivo ausente → 404; tras retirar el consentimiento → 403 al instante; pasados 60 s la URL deja de servir (`InvalidJWT`, «exp claim») |

## No verificado

- **Ningún despliegue.** No se ha desplegado a staging ni a producción, y no se ha ejecutado con claves asimétricas: la plataforma alojada
  valida `verify_jwt` con ellas, y el local usa el JWT legado. Lista para el primer despliegue (con permiso): desplegar
  (`supabase functions deploy photo-access`, comprobar que `verify_jwt` queda activo), repetir con staging la prueba de arriba, y mirar
  que `SUPABASE_PUBLISHABLE_KEYS` y `SUPABASE_SECRET_KEYS` llegan con el formato JSON esperado.
- **El host de la URL.** En local, `SUPABASE_URL` dentro del runtime es la red interna (`http://kong:8000`): la URL firmada de local no abre
  desde el móvil sin cambiarle el host. En el proyecto alojado es la URL pública del proyecto; falta verlo en staging.
- **`deno check` de `index.ts`: ya lo comprueba el CI (2026-12-14).** Era la única parte que ninguna herramienta del repo miraba (excluida
  de `tsc` y ESLint). El job `edge-check` de `.github/workflows/ci.yml` ejecuta ahora `deno check` y `deno lint` sobre el `index.ts` de cada
  función (y lo que importa: `handler.ts`, `errors.ts` y `shared/contracts/`), con Deno 2.1.4 (el de edge-runtime 1.79.5) y el `deno.json` de
  la función. Sigue sin ejecutarse en local (no hay Deno en la máquina) y comprobar tipos no es ejecutar: el 29/29 contra el Supabase
  local sigue siendo la única prueba de comportamiento de `index.ts`.
- **El visor de la app** (T7.4: ADR 0061; T7.5: ADR 0062) y la prueba en un móvil.
- **La carga:** el límite de 120 cada 10 minutos es una estimación. **Nota (2026-12-15, ADR 0062):** T7.5 no lo toca: el visor del profesional
  enseña primero una lista sin imágenes y pide una URL por cada foto que se abre, así que una galería de miniaturas (que sí lo acercaría) no existe.

## Alternativas descartadas

| Opción | Por qué no |
| --- | --- |
| La función comprueba vínculo y consentimiento leyendo con `service_role` | Duplica en Deno lo que la RLS ya decide, sin pgTAP ni CI que lo ejecuten, y da a la pieza con la clave secreta más superficie |
| La función lee `progress_photos` con la sesión de quien pide (la RLS decide) y registra con `service_role` | Obliga a conceder INSERT sobre `access_logs` a `service_role`, y el límite y el registro quedarían fuera de una transacción con la decisión |
| Una política de lectura en `storage.objects` para el profesional | Es lo que 013 descartó: el profesional leería con su sesión sin registro ni límite ni caducidad |
| Firmar antes y registrar después | Una URL que existe sin que quede registro |
| Deduplicar el registro (una fila por foto y profesional en una ventana) | El registro dejaría de decir cuándo; el límite ya acota el ruido |
| `deno test` en `supabase/functions` | No hay Deno en la máquina; en el CI solo está para `deno check` y `deno lint` (ver «No verificado»), y `deno test` es otra tarea. La lógica en Jest se ejecuta ya en cada PR |
| El SDK `@supabase/server` | Dependencia nueva sin evaluar; dos clientes de `supabase-js` bastan |
| Un parámetro `path` o `bucket` en la petición | Es justo lo que 013 prohíbe: la ruta solo sale de `progress_photos.storage_path` |

## Consecuencias

- T7.5 (visor del profesional) llama a la función con `supabase.functions.invoke('photo-access', { body: { photoId } })`
  y valida la respuesta con `photoAccessResponseSchema`. La URL es una credencial al portador durante 60 s: no se guarda, no se registra y
  `expo-image` no la cachea en disco (plan §7.2). T7.5 añade la pantalla segura (T9.12, `FLAG_SECURE`).
  **Nota (2026-12-15, ADR 0061):** esto decía que T7.4 (galería del cliente) también la llamaría. No: el cliente firma sus propias URLs con su
  sesión bajo la política de lectura de su carpeta (migración 013), que es lo que dice la regla 5 de `CLAUDE.md`; pasar por la función añadiría
  un salto por miniatura y dejaría la galería rota hasta desplegarla.
- Retirar el consentimiento de fotos (T9.2, T9.3) surte efecto en la siguiente petición; una URL ya firmada sobrevive hasta 60 s (011).
- El registro de accesos de la ficha y de lo demás que lee el profesional es `log_client_access` (T9.7); `access_logs` no es un registro
  completo (011) y las pantallas no deben prometer «todos los accesos».
- Un perfil que se borra deja sus filas de `access_logs` con `actor_id` nulo (011); la retención de 12 meses es T9.9.
- Un cambio de esta función que toque la autorización va en SQL y con su prueba pgTAP; el `index.ts` no debe decidir nada.
