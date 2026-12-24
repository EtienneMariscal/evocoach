# 0067 · Check-ins semanales: la bandeja del profesional, la revisión con comentario y el historial del cliente

- **Estado**: Aceptada
- **Fecha**: 2026-12-16
- **Tarea relacionada**: T7.10 (plan §13, M7: «Bandeja del profesional + respuestas + feedback (`review_checkin`)»; aceptación: «Feedback
  visible al cliente»). Migración 027 (`review_checkin`); sin dependencias npm nuevas y sin módulos nativos (no hace falta otra build).

## Contexto

T7.8 (ADR 0065) crea cada semana el check-in del cliente y T7.9 (ADR 0066) le deja responderlo, también sin conexión. Falta el otro
lado: que el profesional vea lo que llega, lo revise y le deje un comentario al cliente, y que el cliente lo lea. La tabla ya tenía el
estado `reviewed` y la columna `professional_feedback` (migración 009, con sus triggers: solo el profesional al que va dirigido revisa,
solo desde `submitted`, y una vez revisado nada cambia), pero ninguna forma de escribirlos: `checkins` es de solo lectura para la API.

## Decisiones

1. **Una RPC para revisar: `review_checkin(p_checkin_id, p_feedback default null)`** (migración 027), con el patrón de las anteriores
   (ADR 0012): `public.review_checkin` INVOKER de una sentencia y EXECUTE solo para `authenticated`; `private.review_checkin` DEFINER con
   `search_path` vacío que comprueba ella misma quién llama. Pasa el check-in de `submitted` a `reviewed`, anota `reviewed_at` y guarda el
   comentario. Errores estables: `forbidden` (no es profesional, o el check-in no existe o no va dirigido a quien llama: no se
   distingue), `not_linked` (el cliente ya no tiene vínculo activo con quien llama), `conflict` (no está `submitted`) y `validation`.
2. **El comentario es opcional.** Nulo, vacío o solo espacios y saltos de línea = revisado SIN comentario (un profesional puede dar un
   check-in por visto sin escribir nada). Si hay, se guarda sin los espacios de los extremos, de 1 a 2000 caracteres y con algo visible
   (lo mismo que ya exigía `checkins_feedback_valid`; sin esto, un comentario malo daría un error del CHECK en vez de `validation`).
3. **Revisar dos veces NO es idempotente, a propósito.** La segunda llamada da `conflict` y no pisa el comentario de la primera: a
   diferencia de un envío del cliente (que se reintenta desde la cola y por eso `already_submitted` cuenta como hecho), revisar es una
   acción de una persona con conexión; dos dispositivos del mismo profesional que revisan a la vez deben enterarse de que otro ganó. La
   pantalla, ante un `conflict`, vuelve a leer y pasa a enseñar el comentario que quedó, sin «Reintentar» (un conflicto no es pasajero).
   Bloquea el check-in (`for update`) y después el vínculo (`for share`), el mismo orden que `submit_checkin`.
4. **Las lecturas son consultas bajo RLS, sin RPC nuevas** (`checkinRecordsRepository`). La RLS de la 009 ya deja al profesional leer
   los check-ins dirigidos a él de clientes con vínculo activo y al cliente, los suyos (también tras terminar el vínculo: son sus datos).
   - `inbox()`: los `submitted`, el que más lleva esperando primero (`submitted_at` ascendente; el orden se repite en el dominio
     para que sea siempre el mismo), con el nombre del cliente por la clave foránea compuesta `profiles!checkins_client_fkey(full_name)`.
     Tope de 100 (`INBOX_LIMIT`); si se llena, la pantalla lo dice. Sin paginar: el panel con paginación llega con T8.2.
   - `forClient(clientId)`: los `submitted` y `reviewed` de un cliente, el día más reciente primero, tope de 60 (más de un año de
     check-ins semanales). Sirve a las dos partes: el profesional con el id de su cliente y el cliente con el suyo; la RLS decide qué se ve.
   - `read(id)`: el check-in con sus `checkin_answers` embebidas. Cada respuesta guarda la copia del texto y del tipo de su pregunta, así
     que se ve tal como se contestó aunque el profesional haya editado o quitado la pregunta después. No guarda su posición, así que una
     segunda consulta pide `id, position` de las preguntas de la plantilla (TAMBIÉN las archivadas: son las ya contestadas) y las
     respuestas se ordenan como el cuestionario; las de una pregunta que ya no existe (el profesional se dio de baja y se borró su
     cuestionario) van al final, por texto. Un check-in `pending` no se lee aquí (no tiene respuestas): da `null`.
   - Las filas se validan con Zod; una respuesta cuyo valor no tiene la forma de su tipo (`checkin_answers_value_type`) lanza `unknown`
     sin enseñar el contenido.
5. **Profesional: tres sitios y una pantalla.** El botón «Check-ins por revisar» de la pestaña Clientes abre `/professional/checkins`
   (`CheckinInboxScreen`); la pestaña «Check-ins» de la ficha (`ClientCheckinsPanel`) enseña el cuestionario asignado (T7.7) y, debajo, los
   check-ins recibidos de ESE cliente con su estado en texto (por revisar, revisado, revisado con comentario), y cualquiera de las dos
   listas abre `/professional/checkin/[id]` (`ReviewCheckinScreen`): quién lo envía y cuándo, las respuestas (`AnswerList`, formateadas por
   tipo: «8 de 10», número con coma decimal, «Sí»/«No», opciones separadas por comas) y el formulario del comentario o, si ya está
   revisado, el comentario que se dio. Tras revisar, la pantalla se queda y pasa a enseñar el resultado (no se navega atrás: es la
   confirmación). La mutación (`useReviewCheckin`, como el resto de escrituras de cuestionarios) no termina hasta releer todo lo de
   check-ins de la cuenta: así la bandeja y la ficha ya no lo ofrecen como pendiente.
6. **Cliente: historial bajo el check-in pendiente.** La pestaña «Check-in» (`CheckinScreen`) añade `CheckinHistory`: los check-ins ya
   enviados, el más reciente primero, con su estado en texto (enviado y pendiente de revisión, revisado, revisado con comentario de tu
   profesional). Cada fila abre `/client/checkin/sent/[id]` (`SentCheckinScreen`, solo lectura): cuándo lo envió, sus respuestas y el
   comentario de su profesional, o que aún no lo ha revisado. La pestaña se relee al recuperar el foco (`useRefreshMyCheckinsOnFocus`,
   sin reiniciar una lectura en curso): sin eso el comentario no aparecería hasta reiniciar la app, porque las pestañas siguen montadas.
   Un check-in recién enviado sin red sale en el historial cuando llega al servidor; hasta entonces está en «Pendiente de sincronizar»
   y, desde el 2026-12-24, encima del historial un texto dice que está enviado y espera (`useCheckinWaiting` de `sync`, que une la ruta).
7. **Revisar exige conexión.** Los planes y todo lo del profesional se editan en línea (plan §3.5); no se encola. Leer sí funciona sin red
   con lo que ya estaba en la caché persistida (T6.7), con el aviso de siempre cuando una relectura falla (ADR 0023).
8. **El formulario repite lo que comprueba la RPC** (`domain/feedback-form.ts`): vacío o en blanco es «sin comentario» (`toFeedback` da
   `null`), hasta 2000 caracteres contados como la base (por caracteres, no por unidades UTF-16) y con algo visible (`isVisibleText`, el
   mismo criterio de invisibles que `private.is_visible_text`). Los errores son códigos (`tooLong`, `invisible`) que la pantalla traduce con
   `checkins:review.feedback.errors.<código>`. Es comodidad, no seguridad: la base de datos sigue siendo la que manda.

## Límites conocidos (decididos)

- **El cliente no recibe un aviso push al ser revisado.** Haría falta un tipo nuevo en `notification_kind` (`checkin_reviewed`: el
  enum no lo tiene) y el envío de notificaciones no existe aún; se añade con T8.7 y T8.11 (que traen también el enlace a la pantalla). Hasta
  entonces, lo ve al abrir su pestaña «Check-in». Tampoco hay indicador de «sin leer».
- **Abrir las respuestas no deja registro de acceso.** `access_logs` ya tiene la acción `view_checkin`, pero escribirla es el registro de
  accesos (T9.7), que recorre todas las pantallas del profesional a la vez.
- **Los check-ins pendientes de responder no salen en las listas del profesional** (no hay nada que ver); cuántos hay sin responder es una cifra
  del panel (T8.3).
- **Un check-in revisado no se corrige.** Los triggers de la 009 lo impiden (`reviewed checkin is immutable`); un comentario nuevo
  sería otro mecanismo (mensajes, fase 2).
- **Sin paginar:** 100 en la bandeja y 60 en el historial. Pasados esos topes la pantalla lo dice (bandeja) o enseña los más recientes (historial).
- **Las preguntas que el cliente dejó sin contestar no se enseñan:** el servidor no las guarda y la plantilla pudo cambiar después.
- Tras terminar el vínculo, el profesional deja de leer los check-ins (RLS) y la RPC da `not_linked`; el cliente conserva su historial y
  los comentarios.

## Seguridad

Una función nueva y ninguna tabla, política ni permiso: `private.review_checkin` comprueba rol de profesional, que el check-in es suyo, que el
vínculo sigue activo y el estado, antes de escribir, y `public.review_checkin` no eleva privilegios; las dos con `search_path` vacío, sin
EXECUTE para `anon` ni `public`, y la guarda estructural del CI las revisa. La API sigue sin poder escribir `checkins`. El comentario del
profesional es dato personal del cliente: no se registra (`logger` no lo recibe), los errores que se enseñan son los textos de un código y
nunca el mensaje del servidor, y viaja y se guarda como el resto (TLS, RLS, y la caché en disco cifrada por cuenta).

## Verificado

- `npm run check` en verde: 281 suites y 5761 pruebas, `i18n:check` con 1163 claves definidas y 989 usadas (sin faltantes ni huérfanas), capas sin violaciones (582 módulos).
- **pgTAP** (`supabase test db`): 39 ficheros en verde, con 3567 pruebas en la pasada completa (la 035 pasó después de 49 a 52 pruebas y se ejecutó sola, verde), con la guarda estructural (`099`). La nueva `035_review_checkin.test.sql` (52 pruebas)
  cubre la estructura y los permisos (solo `authenticated`, `anon` sin EXECUTE, DEFINER solo en `private`), quién puede revisar (el cliente, un
  usuario sin rol, otro profesional, uno sin vínculo y un check-in que no existe: `forbidden`), los límites del comentario (2001 caracteres con
  ASCII y con acentos, y los invisibles U+2800 y U+3164: `validation`), los estados (pendiente y ya revisado: `conflict`, sin pisar el primer
  comentario), el comentario recortado, nulo, vacío y omitido, los 2000 caracteres justos (4000 bytes), quién lee el resultado (el cliente sí,
  los demás no), que la API no puede escribir `checkins`, y el fin del vínculo (`not_linked`; el profesional ya no lee; el cliente conserva el
  comentario), incluido el caso de un vínculo activo con OTRA parte.
- **Contra PostgREST real** (Supabase local, guion de una sola vez, no está en el repositorio): las mismas consultas de `checkinRecordsRepository`
  (bandeja con el perfil embebido como objeto, lista por cliente con el filtro de estados, detalle con las seis formas de respuesta y las
  posiciones del cuestionario) y la RPC por HTTP con sesiones reales de los usuarios semilla (27 comprobaciones: éxito, `forbidden`, `conflict`,
  `validation`, el cliente lee el comentario, el profesional pierde la lectura al terminar el vínculo). Sin fallos.
- **Pruebas nuevas** (pantallas reales con repositorios simulados y la ruta real de `src/app`): dominio (`records`, `feedback-form`), filas y
  repositorio (cada filtro, orden y tope, la forma de cada tipo de respuesta, la forma rota que lanza `unknown`), hooks (claves, `skipToken`
  sin sesión, el foco sin reiniciar una relectura en curso, la mutación que no termina hasta releer) y `checkin-review.test.tsx` /
  `client-checkin-history.test.tsx` (bandeja, límite, vacío, error con «Reintentar», revisar con y sin comentario, comentario largo e
  invisible, conflicto, botón ocupado, historial del cliente, comentario visible al cliente, relectura al volver a la pestaña).
- **Mutación** (guiones aparte, un cambio cada vez, solo las pruebas de su zona): 109 mutantes sobre el dominio, las filas, el repositorio, los
  hooks y las seis pantallas, y 26 sobre `private.review_checkin` contra `035`. A la primera sobrevivieron 10 + 4; se miraron: siete eran
  carencias de las pruebas y se añadieron (un instante inválido que debe ir primero aunque el id lo desempate al revés; el tope en cifras y
  no con la constante; las posiciones del cuestionario frente al orden alfabético; el foco que no reinicia una relectura con datos en pantalla;
  el botón ocupado mientras se envía; y un vínculo activo del profesional con otro cliente y del cliente con otro profesional, que `not_linked`
  tiene que seguir rechazando). Los siete que quedan son **equivalentes** y se dejan: copiar la lista con `[...x]` o `x.slice()`; aceptar un
  valor numérico o de texto con `!== null` en vez de `typeof` (el esquema Zod de la fila ya lo garantiza); la guarda de sesión del foco (sin
  sesión ninguna consulta tiene esa clave); el separador entre filas de la bandeja (solo visual); y, en SQL, la comprobación de rol
  profesional y la de `auth.uid()` nulo, que son defensa en profundidad (la condición `professional_id = v_uid` que sigue ya las rechaza).
  Final: 104 muertos y 5 equivalentes en TypeScript, 24 y 2 en SQL, con la huella de los ficheros y de la función igual antes y después.
- **Migración 027 en staging**: aplicada a `staging-evocoach` con `supabase db push --remote=… --dry-run` y después `--yes` (solo esa migración, sin semilla); la función existe en `private` (DEFINER, `search_path` vacío) y en `public` (INVOKER), con EXECUTE solo para `authenticated`. La RPC no se ha llamado en staging.

## No verificado

- **Nada en un móvil**: ni la bandeja, el detalle y el formulario del comentario con TalkBack y fuente grande, ni el teclado del comentario, ni
  el historial del cliente tras recibir un comentario con la app abierta. Las pruebas montan las pantallas reales con repositorios simulados.
- **La app contra PostgREST**: se comprobaron las consultas y la RPC con el mismo formato que usa el repositorio, pero no se ha ejecutado la
  aplicación misma contra un Supabase local o alojado.
- **Rendimiento con 100 check-ins por revisar o 60 en el historial** (listas simples sin virtualizar): no medido.
