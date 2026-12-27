# 0027 · El profesional del cliente y el canje del código fuera del alta

- **Estado**: Aceptada
- **Fecha**: 2026-12-03
- **Tarea relacionada**: T3.3 (plan §13, M3). Enmienda un punto del ADR 0026 (el código pendiente de un cliente).

## Contexto

El alta de un cliente (ADR 0016) pide el código de invitación y, en su único envío final, `complete_onboarding` fija el rol y
canjea el código. Esa es la única vía hoy para vincularse. Quedan dos huecos:

- Un cliente que **dejó a su profesional** (T3.5) o cuyo vínculo terminó el profesional no tiene cómo vincularse con otro: el alta
  ya está hecha. Tampoco hay sitio donde un cliente vea **quién es su profesional** (la pestaña «Hoy» es un marcador).
- El cliente **no puede leer `profiles`** de su profesional (RLS de la migración 002: solo se ve el propio perfil, y el profesional
  ve el de sus clientes activos, no al revés). Sí lee su vínculo (`client_links_select_own`) y el perfil profesional
  (`professional_profiles_select_linked`, quitada después por la migración 030, ADR 0073), pero el nombre vive en `profiles`.

El código de un enlace (T3.2) sigue la regla del ADR 0026: se borra cuando el alta ya está hecha. Esa regla supone que quien
termina el alta ya está vinculado (el alta del cliente lo canjea) o es profesional. Con el canje fuera del alta deja de valer
para un cliente sin profesional: abrir el enlace de un profesional nuevo cuando acaba de dejar al anterior es justo el caso de uso.

## Decisión

1. **Una RPC `my_professional()`** (migración 014) en lugar de abrir `profiles` al cliente con una política nueva. Devuelve
   `{link_id, started_at, professional: {full_name, business_name, specialties}}` del vínculo activo del usuario actual, o `null`.
   - Dos capas, como las demás (ADR 0012): `public.my_professional` (`SECURITY INVOKER`, una sentencia, `EXECUTE` solo para
     `authenticated`) y `private.my_professional` (`SECURITY DEFINER`, `search_path` vacío, en el esquema que la API no expone).
   - Solo mira `auth.uid()` y solo vínculos `active`: terminado el vínculo, el nombre deja de verse al instante. Un profesional o
     alguien sin rol recibe `null`.
   - No cuenta en el limitador (10 por hora y 30 al día, que comparten `preview_invitation`, `redeem_invitation` y la rama de
     cliente de `complete_onboarding`): no recibe ningún código ni deja adivinar nada.
   - Se devuelve el `link_id` porque el cliente lo necesita para terminar el vínculo (`end_link`, T3.5) sin leer `client_links`.
   - Una política nueva sobre `profiles` abriría toda la fila (zona horaria, idioma, avatar) a quien tuviera un vínculo; la RPC
     entrega solo tres campos y se puede retirar sin tocar las políticas.
2. **Una feature `links` (`src/features/links`)** con su dominio (`MyProfessional`), su repositorio (`myProfessional`, `redeem`) y
   sus hooks (`useMyProfessional`, `useRedeemInvitation`). El repositorio valida la respuesta con Zod; una respuesta sin forma de
   vínculo (falta el bloque del profesional o su nombre) es un `AppError` `unknown`, no un vínculo a medias. Los fallos de
   `redeem_invitation` que dependen del código llegan como `{ok:false, error}` (así el intento cuenta en el limitador, como en
   ADR 0016) y el repositorio los lanza como `AppError` con ese código.
3. **«Hoy» enseña el profesional.** Con vínculo, una tarjeta «Tu profesional» (nombre, negocio si lo hay y desde cuándo). Sin él,
   «Aún no tienes profesional» con el botón «Introducir mi código». La consulta lleva la clave por cuenta (ADR 0023) y el
   «Reintentar» de un fallo la vuelve a pedir.
4. **El canje fuera del alta reutiliza el paso del alta.** `InvitationCodeStep` (de `features/onboarding`, exportado) pide el
   código, lo comprueba con `preview_invitation` y enseña quién invita; qué se hace al confirmar lo decide quien lo usa: el alta lo
   guarda en su borrador y `RedeemInvitationScreen` (`src/app/client/invitation-code.tsx`, ruta de la zona del cliente) llama a
   `redeem_invitation`. Se comprueba antes de canjear para que la persona confirme quién invita (es el mismo contrato que en el
   alta, y un código ajeno mal escrito no vincula a nadie). `links` importa de `onboarding` (índice), nunca al revés.
   - Si el canje falla (caducó entre medias, límite de intentos…), el texto del código de error sale bajo la tarjeta y se
     puede elegir otro código; con `already_linked` (el vínculo se creó desde otro dispositivo) vuelve a «Hoy», que ya enseña a
     su profesional, como tras un canje bueno; el fallo anterior no reaparece en la tarjeta del código siguiente.
   - Con el canje hecho se vuelve a leer el vínculo, **también si falló** (puede que el canje ocurriera en otro dispositivo), y
     se vuelve a «Hoy».
5. **Enmienda al ADR 0026: el código del enlace solo se olvida si no sirve.** Con el alta hecha, un **profesional** no canjea
   códigos y lo descarta (como antes). Un **cliente** lo **conserva**: si no tiene profesional, «Hoy» le avisa («Has abierto una
   invitación: tu código ya está escrito») y el campo del canje lo trae escrito, sin comprobarse solo (mismas razones que en el
   ADR 0026: no gastar intentos, y una acción explícita). Si ya tiene profesional, la tarjeta «Tu profesional» lo descarta. La
   regla vive en `useDiscardDraftWhenFinished` (depende del código, no solo del estado: un enlace abierto con el alta ya completa
   lo guarda **después** del cambio de estado) y en `LinkedCard`.

## Alternativas descartadas

- **Política de `SELECT` sobre `profiles` para el cliente con vínculo activo.** Abre toda la fila para leer un nombre, y el
  cliente nunca necesita el resto; cambiar políticas existentes exige tests nuevos y su propia revisión. La RPC es más estrecha.
- **Guardar el nombre del profesional en `client_links` (copia).** Duplica un dato que cambia (nombre, negocio) y obliga a
  mantenerlo sincronizado; además el negocio y las especialidades viven en otra tabla.
- **Canjear directamente al escribir el código, sin la tarjeta de confirmación.** Un código ajeno vincula a quien lo escribe sin
  ver con quién; el alta ya lo evita y aquí el contrato debe ser el mismo.
- **Reutilizar toda `InviteCodeScreen` del alta para el canje.** Mezcla dos destinos (guardar en el borrador y llamar al servidor)
  en una pantalla con lógica de rol; extraer el paso deja a cada uno su efecto.
- **Que `features/onboarding` importe `links`** para saber si hay profesional al descartar el código. Crea un ciclo
  (`links` → `onboarding` → `links`); el descarte vive en `links` (tarjeta) y en `onboarding` (rol), cada uno con lo que sabe.

## Consecuencias

- **El cliente ve a su profesional y puede vincularse con otro** sin pasar por el alta, el requisito previo de T3.5 (que terminará
  el vínculo con el `link_id` que ya devuelve la RPC).
- **Nombre y negocio llegan tal cual los escribió el profesional** (`full_name`, `business_name`): cadenas libres que se pintan en
  el móvil de otra persona. React Native no interpreta marcado, pero los caracteres de control o de dirección del texto (bidi)
  pueden desordenar lo que se lee. _Hecho en T10.5 (migración 046, ADR 0096): la base los rechaza en los dos nombres._
- **N:M.** `my_professional()` devuelve un solo vínculo porque el índice parcial lo asegura (1:1, plan §4.3). Si algún día un
  cliente tiene varios profesionales, la RPC pasará a devolver una lista y «Hoy» a pintar varias tarjetas: es una migración
  nueva (`my_professionals`), no un cambio de la actual.
- **Borrado de cuenta (T9.4).** Si el profesional tiene `deleted_at`, la RPC debe ocultar su nombre («Profesional eliminado», plan
  §4.7): hoy esa columna no se mira porque ningún flujo la rellena. **Actualización (T9.4, ADR 0084):** se decidió lo contrario. Durante los 14
  días de gracia el nombre se sigue viendo (el profesional aún puede arrepentirse) y al borrarse la cuenta el vínculo desaparece con ella.
- **No verificado en un Android real:** ni el aspecto de la tarjeta con fuente grande y TalkBack (el aviso del enlace es una región
  viva `polite`), ni el flujo con el teclado del móvil. Las pruebas son de Jest (`src/__tests__/links.test.tsx`: «Hoy» con y sin
  profesional, con aviso de enlace, error y reintento; canje normalizado, confirmación, fallo y «otro código»; «Atrás»),
  del repositorio (forma de la respuesta, errores sin el mensaje del servidor), `invite-link.test.tsx` (la regla de descarte) y
  pgTAP (`014_my_professional.test.sql`: un cliente ve solo su profesional activo, terminado el vínculo ya no, un profesional o un
  usuario sin rol reciben `null`, `anon` no ejecuta, la función no se puede llamar sin autenticar).
