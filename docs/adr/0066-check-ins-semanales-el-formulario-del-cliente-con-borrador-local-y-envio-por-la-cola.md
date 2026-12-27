# 0066 · Check-ins semanales: el formulario del cliente, con borrador local y envío por la cola

- **Estado**: Aceptada
- **Fecha**: 2026-12-16
- **Tarea relacionada**: T7.9 (plan §13, M7: «Formulario de check-in (dinámico, Zod, borrador local, envío por outbox)»; aceptación: «Funciona
  sin conexión»). Sin migración (la RPC `submit_checkin` es de la 022), sin dependencias npm nuevas y sin módulos nativos (no hace falta otra
  build).

## Contexto

T7.8 (ADR 0065) hace que el servidor cree cada semana el check-in de cada cliente. Nada lo enseña todavía: la pestaña «Check-in» del cliente
era un marcador vacío. Esta tarea es la pantalla: el cliente ve su check-in pendiente, lo responde (también sin conexión) y el envío sale por
la cola de escrituras (ADR 0002) con la RPC `submit_checkin` que ya dejó T6.5. La bandeja y la revisión del profesional son T7.10; el aviso
push y su enlace, T8.7 y T8.11.

## Decisiones

1. **Dos pantallas.** La pestaña `/client/check-in` (`CheckinScreen`) dice si hay un check-in pendiente, de qué día es y cuántas preguntas
   tiene, y lleva al formulario `/client/checkin/[id]` (`CheckinFormScreen`, pantalla de pila con cabecera nativa, en el directorio del
   cliente). El `id` de la ruta se compara con el pendiente: si ya no es el pendiente (se envió desde otro dispositivo, o el profesional
   cambió algo) la pantalla lo dice y vuelve a la pestaña, sin enseñar un formulario que el servidor rechazaría. La pantalla se queda con el
   check-in con el que se abrió, así que no cambia a «ya no está pendiente» en el instante en que el envío vacía la caché y se vuelve atrás.
2. **Qué se lee: el pendiente MÁS RECIENTE del vínculo ACTIVO**, con las preguntas vigentes (`archived_at is null`) de su plantilla. Son tres
   lecturas pequeñas bajo RLS y en orden, cada una depende de la anterior: el vínculo activo (de él sale el profesional), el check-in
   (`status = 'pending'`, `due_on` descendente, uno) y sus preguntas. Hace falta pedir el profesional del vínculo porque la RLS del cliente
   también deja leer los check-ins de un vínculo terminado. Es la misma semántica que `get_client_snapshot().checkin`, que **siembra** esta
   caché (`prefetchSnapshot` → `seedPendingCheckin`, con la misma guarda que comidas y entrenos: no si hay escrituras sin enviar y no pisa una
   lectura posterior): sin red, la pestaña ya lo tiene. No hay RPC ni migración nuevas.
3. **El formulario es dinámico y valida como el servidor.** Cada tipo tiene su campo: escala 1–10 (diez botones en un grupo `radiogroup`), número
   (coma o punto, con su unidad y su rango), sí/no, opción única, opción múltiple y texto (con su tope). El dominio (`answers.ts`) repite lo
   que comprueban `prepare_checkin_answer` y las restricciones de `checkin_answers`: escala entera, número `numeric(12, 4)` (menos de
   10⁸, cuatro decimales, mínimo y máximo incluidos), opción dentro de las de la pregunta, múltiple sin repetidas y no vacía, texto de 1 al
   tope de caracteres (2000 si la pregunta no pone el suyo) y con algo visible (`isVisibleText`, el mismo criterio de caracteres invisibles
   que `private.is_visible_text`). Es una comprobación de comodidad, no de seguridad: la base de datos sigue siendo la que manda. Los
   errores son códigos (`required`, `scaleInvalid`, `numberInvalid`, `numberTooLow`, `numberTooHigh`, `choiceInvalid`, `textTooLong`) que la
   pantalla traduce con `checkins:client.form.errors.<código>`, con el rango o el tope de la pregunta interpolados.
4. **Zod + react-hook-form.** `checkinFormSchema(preguntas)` construye el esquema con las preguntas de CADA check-in; como Zod 4 rechaza las
   claves que faltan y un formulario puede abrirse con un borrador de otra versión de las preguntas, el campo `answers` pasa por
   `z.preprocess(fieldsFromDraft)`, que completa lo que falta y descarta lo que no es de ninguna pregunta. El resolver de react-hook-form
   (`checkin-resolver.ts`) se escribió a mano sobre ese esquema: `zodResolver` no tipa un esquema cuyas claves se conocen en tiempo de
   ejecución. Las respuestas que se envían (`toAnswers`) son solo las de las preguntas contestadas, en el orden de las preguntas, con el
   valor normalizado: número ya leído, texto sin espacios en los extremos, opción múltiple en el orden de las opciones (dos personas que
   eligen lo mismo mandan lo mismo). Una opcional sin responder no se envía; una obligatoria sin responder impide enviar y se dice cuál.
5. **Borrador local en la caché de consultas.** Lo que el cliente lleva respondido se guarda en `['checkins', <cuenta>, 'draft']` (una
   consulta SIN lectura: se escribe y se lee a mano), `{ checkinId, fields }`, en cada cambio. Esa caché ya se vuelca cifrada y por cuenta a
   disco (T6.7), así que el borrador sobrevive a cerrar la pantalla y a reiniciar la app, no necesita red y se va con la cuenta (cerrar
   sesión o cambiar de cuenta vacía la caché): no hay almacén nuevo. Es UN borrador por cuenta, el del check-in pendiente; al abrir el
   formulario solo se usa si es de ESE check-in y `fieldsFromDraft` se queda con lo que tiene la forma de cada pregunta (un borrador de
   antes de que el profesional cambiara el cuestionario no rompe nada). Se borra al GUARDAR el envío en la cola, no si el guardado falla.
   Su contenido nunca se registra (son respuestas de salud).
6. **El envío es una entidad más de la cola.** `{ entity: 'checkin', op: 'submit', payload }` con el contrato `submitCheckinSchema` de
   `shared/contracts/sync.ts` (`checkin_id`, `answers[]`, `submitted_at`) y clave de orden `checkin:<id>`. `submitted_at` es la hora del toque
   en «Enviar», no la de sincronizar; el servidor la acota. El emisor llama a `submit_checkin` (sin `p_submitted_at` si la fila no la
   lleva). `useSubmitCheckin` es `mutateAsync` con `networkMode: 'always'` (guardar en la cola es local): cancela una lectura en curso (traería el
   check-in como pendiente), guarda, pone el pendiente a `null` en la caché (solo si el de la caché es el que se envió: si el servidor creó
   otro más reciente mientras el formulario estaba abierto, ese sigue pendiente) y borra el borrador. **No se relee** al terminar:
   `usePendingCheckin` hace lo mismo que los entrenos (`readUnlessPending`): mientras la cola tenga algo sin enviar y la caché ya tenga el
   dato, manda lo local, y cuando la cola se vacía `SyncHost` relee todo. Si guardar falla (`local_storage`), el formulario y el borrador
   quedan como estaban y el aviso lleva «Reintentar». La pantalla de pendientes (T6.9) lo titula «Check-in enviado».
7. **Qué pasa en el servidor, ya resuelto por el motor.** `already_submitted` (otro dispositivo, o un envío cuya respuesta se perdió) se
   clasifica como duplicado = hecho y sale de la cola; un rechazo definitivo (`validation`: el profesional añadió una pregunta obligatoria
   después de que el cliente abriera el formulario; `not_linked`, `forbidden`) deja la fila en `failed`, a la vista en «Pendiente de
   sincronizar» con reintentar y descartar, sin frenar a las demás claves. El banco de caos de T6.11 conoce ya el envío (un check-in se
   entrega una sola vez; repetido, el servidor responde `already_submitted`) y la simulación lo incluye.
8. **La pestaña se relee al recuperar el foco** (`useRefreshPendingCheckinOnFocus`): las pestañas siguen montadas al cambiar de una a otra, y sin
   esto el cliente no vería el check-in que el job de las 08:00 acaba de crear hasta reiniciar la app (misma solución que «Hoy», T5.1).

## Límites conocidos (decididos)

- **Un check-in sin responder no caduca** (desde T9.9, a los 28 días: ADR 0093). El job crea uno por semana y no existe el estado `expired`: al responder el más reciente aparece el
  anterior pendiente, y así hasta vaciarlos. Es lo que hay hasta decidir qué hacer con los antiguos (caducarlos por tiempo en el job o al
  retener datos, T9.9); lo que enseña la pestaña es siempre el más reciente.
- **Tras un rechazo definitivo no se puede reenviar el mismo check-in** hasta descartar la fila fallida (la clave `checkin:<id>` la bloquea), y
  las respuestas ya no están en el formulario (el borrador se borró al guardar). Es el compromiso de tratar la cola como el registro de lo que
  la persona hizo; el caso real es una pregunta obligatoria añadida a mitad de semana. El aviso lo dice la pantalla de pendientes.
- **No hay aún** historial de check-ins del cliente ni el feedback del profesional (T7.10), ni el aviso push ni su enlace a esta pantalla
  (llegaron con T8.7 y T8.11, ADR 0076 y 0080), ni un recordatorio en «Hoy».

## Seguridad

Sin tablas, RPC, políticas ni permisos nuevos: lee y escribe lo que ya permitían la RLS y `submit_checkin`. Las respuestas de salud no salen
del dispositivo salvo por la cola cifrada y la RPC: no se registran (`logger` solo recibe el código de un fallo de siembra), no entran en el
borrador de ningún otro almacén ni en mensajes de error (los textos de error son los de un código), y el caché en disco las cifra por cuenta
como el resto.

## Verificado

- `npm run check` en verde: 274 suites y 5630 pruebas, `i18n:check` con 1101 claves definidas y 929 usadas (sin faltantes ni huérfanas), capas sin violaciones (568 módulos).
- **Pruebas nuevas** (232 más que en T7.8: 5398 → 5630): el dominio de las respuestas (`answers.test.ts`, `text.test.ts`: cada tipo, cada borde de rango, el borrador con
  formas de otra versión, los invisibles de la base), el resolver, las filas y el repositorio (los filtros exactos de las tres lecturas y la
  forma de lo que se encola), el borrador, `usePendingCheckin` (la regla de `readUnlessPending`, la siembra y el foco), `useSubmitCheckin`,
  y las pantallas reales (`client-checkin.test.tsx`, 25 pruebas: pestaña, cada tipo de campo, validación, envío con las respuestas
  normalizadas, fallo con «Reintentar», sin red, check-in que ya no es el pendiente, borrador al reabrir y al enviar). En el núcleo: la
  entidad `checkin` en `sync-writes` (clave, ida y vuelta, validación), en el emisor (`submit_checkin` con y sin `p_submitted_at`, sin
  filtrar respuestas en el error), en la pantalla de pendientes y en el prefetch (siembra, `null`, no pisa, no siembra con escrituras
  pendientes, check-in roto).
- **Caos** (T6.11): el banco conoce el envío de un check-in y la simulación de 24 semillas lo incluye; cuatro escenarios propios: respuestas
  perdidas (el servidor lo recibe varias veces y queda UN check-in), `already_submitted` (sale de la cola sin quedarse como error), cierre
  de la app a mitad del envío y un rechazo definitivo que no frena a las demás claves.
- **Mutación** (guion aparte, un cambio cada vez, solo las pruebas de su zona): 103 mutantes sobre `answers.ts` (rangos y comparaciones, decimales,
  topes, obligatoriedad, opciones, formas del borrador, el esquema), `text.ts`, `sync-writes.ts`, `rpc-sender.ts`, `queue-entry.ts`,
  `prefetch-snapshot.ts`, los tres hooks, el repositorio y las filas. A la primera 90 muertos; los diez que sobrevivieron se miraron: cinco
  eran carencias de las pruebas (una forma que no es la del tipo cuenta como sin responder; el foco no reinicia una lectura en curso con
  datos en pantalla ni lee sin sesión; la guarda de la siembra con la misma hora; borrar el borrador es exacto) y se añadieron; los otros cinco son
  **equivalentes** y se dejan: aceptar o no `null` como forma de la escala, del sí/no y de la opción única (su campo vacío ya es `null`) y
  los rangos U+00A0 y U+2028 de los invisibles (`\s` ya los cubre; se mantienen por fidelidad a la lista de la base). Después, al corregir en la autorrevisión que un envío no
  borre de la caché un pendiente más reciente que el suyo, se añadieron tres mutantes más (todos muertos). Final: 98 muertos y 5
  equivalentes, con la huella de los ficheros igual antes y después.

## No verificado

- **Nada en un móvil**: ni el formulario con TalkBack y fuente grande, ni el teclado numérico con coma, ni el borrador tras matar la app, ni el
  envío sin red real. Las pruebas montan las pantallas reales con repositorios simulados.
- **Contra PostgREST y la RPC reales** solo se ha ejecutado lo que cubren las pruebas de la 022 (pgTAP) y el contrato Zod; no se ha enviado un
  check-in desde la app a un Supabase local o alojado.
- **El tiempo hasta que el job (T7.8) crea el check-in** y su aparición en la pestaña de un dispositivo real.
