# 0064 · Cuestionarios de check-in II: asignar un cuestionario y un día a cada cliente, y soltarlo al archivarlo

- **Estado**: Aceptada
- **Fecha**: 2026-12-16
- **Tarea relacionada**: T7.7 (plan §13, M7: «Asignar cuestionario + día de check-in por cliente»; aceptación: «Persistido en el
  vínculo»). Con migración 025 (dos RPC y un _trigger_), sin dependencias nuevas y sin módulos nativos (no hace falta otra build).

## Contexto

El cuestionario (ADR 0063) existe, pero ningún cliente lo tiene. La migración 009 dejó dos columnas en el vínculo,
`client_links.checkin_template_id` y `client_links.checkin_weekday` (1 = lunes … 7 = domingo), con una clave foránea compuesta
`(checkin_template_id, professional_id) → checkin_templates(id, professional_id)` que impide asignar la plantilla de otro profesional y
`on delete set null (checkin_template_id)`. Esta tarea es la primera que las escribe. El job que crea cada semana el check-in (T7.8) las
leerá, el formulario del cliente es T7.9 y la revisión, T7.10.

## Decisiones

1. **La asignación vive en el vínculo**, no en una tabla nueva: es una propiedad de la relación entre un profesional y ESE cliente (el
   mismo cuestionario puede ir a muchos clientes, y un cliente tiene un solo profesional). Cuestionario y día **van siempre juntos**
   (los dos con valor o los dos nulos): uno sin el otro no se puede usar, y T7.8 no tiene que decidir qué hacer con medio dato.
2. **Escribir es una RPC, no un `update`.** `client_links` solo tiene `grant select` para la API (el vínculo se altera por RPC, como
   `assign_template` en la 006): `assign_checkin_template(cliente, plantilla, día)` y `clear_checkin_assignment(cliente)`. Errores
   estables, que ya están en el catálogo de la app (no hace falta código nuevo): `forbidden` (no es profesional, o la plantilla no
   existe o no es suya: no se distinguen), `not_linked` (el cliente no tiene un vínculo ACTIVO con quien llama), `conflict` (la plantilla
   está archivada) y `validation` (algún argumento nulo o el día fuera de 1–7). Quitar una asignación que no existe no falla.
3. **Orden de bloqueos fijo: plantilla y después vínculo.** Asignar bloquea la plantilla `for share` y el vínculo `for update`;
   archivar una plantilla la bloquea con su `update` y su _trigger_ toca los vínculos. Con el mismo orden en las dos direcciones no hay
   interbloqueo, y `for share` impide que la plantilla se archive entre la comprobación y la escritura.
4. **Archivar un cuestionario suelta sus asignaciones, en la misma transacción.** La API archiva con un `update` simple y no puede
   tocar `client_links`, así que lo hace un _trigger_ `AFTER UPDATE OF archived_at` (`SECURITY DEFINER`, solo cuando `archived_at` pasa de
   nulo a un valor) que pone las dos columnas a nulo en todos los vínculos con esa plantilla. Sin él, un cliente se quedaría con un
   cuestionario que su profesional ya no ve ni puede editar y T7.8 seguiría creándole check-ins. **Restaurar** la plantilla (la 009 lo
   permite) NO la vuelve a asignar, y **renombrarla** no suelta nada: asignar es una decisión del profesional por cada cliente. El
   texto de la confirmación de archivar (ADR 0063) lo dice ahora: «los clientes que lo tengan asignado dejarán de recibir su check-in».
5. **Terminar el vínculo (`end_link`, 007) no borra la asignación**, y una prueba lo fija: el vínculo terminado ya no lo lee nadie con
   efecto (el cliente deja de leer la plantilla, el profesional no puede asignar ni quitar: `not_linked`), y T7.8 solo mira vínculos activos.
6. **El repositorio lee la asignación de un golpe** (`checkinAssignmentRepository.read(clienteId)`): el vínculo ACTIVO del cliente
   con la plantilla embebida por su clave foránea (`checkin_templates!client_links_checkin_template_fkey(name)`), `maybeSingle`.
   Devuelve `null` si no hay vínculo, no hay asignación o el dato está a medias (plantilla sin día, día fuera de 1–7, plantilla que ya
   no se ve): una asignación incompleta no se enseña como si fuera una. Una respuesta de otra forma es `unknown` (Zod en el borde).
7. **El dominio decide qué se puede guardar** (`checkAssignment`): `incomplete` (falta cuestionario o día, o el elegido ya no está entre los
   vigentes que se ofrecen), `unchanged` (lo elegido es lo que ya hay) o `ready` con lo que se envía. Que un cuestionario elegido y
   archivado desde otro dispositivo cuente como NO elegido evita mandar algo que el servidor rechazaría: tras un `conflict` la lista se vuelve
   a leer, la opción desaparece y el botón se desactiva con el aviso «Elige un cuestionario y un día de la semana», conservando el día.
8. **Las pantallas.** La pestaña «Check-ins» de la ficha del cliente (T4.6) lleva ahora `CheckinAssignmentCard`: el cuestionario y
   «Cada lunes» (o «aún no tiene…»), con «Asignar un cuestionario» / «Cambiar» y «Quitar» (con `Alert`, texto por cliente). «Cambiar»
   abre `professional/client/[id]/checkin` (`AssignCheckinScreen`, con el id de la CUENTA del cliente): dos grupos de `RadioOption`
   (cuestionarios vigentes por nombre, ordenados con `sortTemplates`, y los siete días), «Guardar» desactivado con su motivo, y al
   guardar vuelve a la ficha. Sin cuestionarios que ofrecer lo dice y lleva a crear uno. Abre con lo que ya tiene asignado marcado (el
   estado inicial se calcula al llegar los datos, en un componente hijo, no en un efecto). Mientras se guarda o se quita, el resto de
   botones se bloquean y la escritura no termina hasta releer (ADR 0041). El resto de la pestaña conserva el aviso de que los check-ins
   recibidos llegan con T7.10. `clients` importa `checkins` por su índice; `checkins` no importa de `clients`, `plans` ni `library`.
9. **Claves.** La asignación es `['checkins', cuenta, 'assignment', clienteId]`, dentro de la familia que invalida toda escritura de
   cuestionarios: archivar o renombrar uno relee también lo asignado. `useTemplateMutation` (ADR 0063) se exporta para reutilizarla.

## Seguridad de la migración 025

Autorrevisión (no se ha pedido el agente `security-auditor`; el CI repite las guardas estructurales):

- Mismo patrón que las 017, 018 y 024: `public.*` es `SECURITY INVOKER` de una sola sentencia con `revoke all … from public, anon` y
  `grant execute … to authenticated`; la lógica es `private.*` `SECURITY DEFINER` con `search_path = ''` y nombres siempre calificados.
- **Quién llama se comprueba dentro** (la función salta la RLS): sesión, rol `professional`, plantilla suya y vínculo activo con ESE
  cliente. Una plantilla ajena y una inexistente dan el mismo `forbidden`; un cliente ajeno, uno sin vínculo y uno ya desvinculado, el
  mismo `not_linked`. Nada se deduce de un parámetro que el cliente pueda falsear: se escribe el vínculo que la función misma ha
  encontrado y bloqueado.
- La función del _trigger_ (`private.release_archived_checkin_template`) tiene `revoke all … from public, anon, authenticated`: nadie la
  invoca, solo dispara el _trigger_. Solo escribe `NULL` (nunca un valor que venga de fuera) y solo en los vínculos con la plantilla que
  se acaba de archivar.
- **Una asignación no abre lectura**: la política de la 009 ya deja leer al cliente la plantilla asignada de su vínculo ACTIVO; una prueba
  fija que la lee asignada y deja de leerla al soltarla o al terminar el vínculo, y que otro profesional no ve nada.
- La API sigue sin poder escribir `client_links` (una prueba lo fija: `permission denied for table client_links`).
- **pgTAP** (`033_checkin_assignment.test.sql`, 61 pruebas): existencia y _trigger_, matriz de `EXECUTE` (anon, cliente, sin rol y
  otro profesional), `SECURITY DEFINER` con `search_path` vacío, cada error (`validation` con día 0, 8 y nulo, y con plantilla o cliente nulos;
  `forbidden` con la plantilla de otro y con una inexistente; `conflict` con una archivada; `not_linked` con el cliente de otro profesional,
  uno desconocido y uno sin rol), asignar y reasignar, que un intento fallido no cambia nada y que el vínculo de otro cliente no se toca,
  quitar (idempotente), el _trigger_ (archivar suelta; renombrar y archivar otra no; restaurar no reasigna; otro profesional intacto) y el
  vínculo terminado.

## Verificado

- `npm run check` en verde: 265 suites y 5398 pruebas, `i18n:check` con 1066 claves definidas y 901 usadas (sin faltantes ni huérfanas), capas sin violaciones (556 módulos).
- `npx supabase db reset` aplica la migración 025 y `npx supabase test db`: 37 ficheros y 3455 pruebas, todas en verde (incluye
  las nuevas y las guardas estructurales). Se ha tocado una prueba anterior: `009_checkins.test.sql` lista los _triggers_ de los
  check-ins como lista CERRADA y el nuevo se añade a ella, a propósito.
- **Dominio** (24 pruebas): los siete días y solo ellos, `initialChoice`, y `checkAssignment` en cada rama (falta uno de los dos, el elegido
  ya no está, igual que lo asignado, cambia solo el día, cambia solo el cuestionario) con lo que se envía.
- **Repositorio** (17 pruebas): la consulta con sus filtros y columnas (vínculo activo, cliente), el mapeo, cada caso que da `null`
  (sin vínculo, sin asignación, a medias, día inválido, plantilla sin resolver), la respuesta de otra forma (`unknown`), el cuerpo de las dos RPC
  y que un fallo sale como su código y nunca con el mensaje del servidor.
- **Hooks** (12 pruebas): la clave, que la lectura es de ESE cliente y sin sesión no lee, que cada escritura llama con lo que toca, invalida
  también si falla y sin sesión falla con `auth` sin escribir, y que la escritura sigue «en curso» hasta releer.
- **Pantallas** (36 pruebas, con los repositorios sustituidos): la tarjeta (sin cuestionario, con cuestionario y cada día, carga, fallo con
  «Reintentar», aviso si la relectura falla, abrir la pantalla, quitar con confirmación, ocupado, fallo con «Reintentar» sin volver a preguntar y
  `not_linked`) y la pantalla de elegir (orden, recuento de preguntas, los siete días, qué hay marcado al abrir, guardar solo con las dos
  cosas y algo que cambie, el envío exacto, vacío con camino a crear uno, bloqueo mientras guarda, fallo y reintento, `conflict` con la opción
  que desaparece y `not_linked`, carga y fallo de cada lectura).
- **PostgREST local** (un guion de usar y tirar, con el cliente `supabase-js` real y las MISMAS cadenas de consulta que el repositorio; un
  profesional de la semilla, su cliente por invitación y otro profesional): 24 comprobaciones en verde. Cubre `read` sin asignación y con ella
  (el embebido por la clave foránea compuesta devuelve el nombre), cambiar, cada error (`validation`, `forbidden`, `not_linked` por un cliente ajeno
  y `forbidden` por ser cliente), que lo fallido no toca nada, que el otro profesional no ve el vínculo, que el cliente lee la plantilla
  asignada, que la API no escribe `client_links`, que archivar la plantilla suelta la asignación, `conflict` al asignar una archivada, quitar (y
  otra vez) y el vínculo terminado.
- **Migración 025 en staging**: aplicada con `npx supabase db push --remote=vtbipsfdjitjyzszxhyx` (simulacro antes: solo la 025; nunca con la semilla). `list_migrations` la muestra (`20261216110626_checkin_assignment`), `get_advisors` de seguridad no añade nada nuevo (solo lo que ya había: `rls_auto_enable`, `private.rate_limits` y la protección de contraseñas filtradas) y se comprobó en el catálogo: las dos RPC de `private` y las dos de `public` solo las ejecuta `authenticated`, la función del _trigger_ no la ejecuta nadie, todas con `search_path` vacío, y el _trigger_ `checkin_templates_release_assignments` está activo. No se probó con sesiones reales en staging.
- **Mutación**: 91 mutantes (dominio, repositorio, hooks, texto de los días, tarjeta, pantalla y ficha): 89 muertos, 1 equivalente y 1 retirado. El equivalente quita `templateId === null` de `checkAssignment`: con una lista de cadenas `includes(null)` ya es falso, así que solo cambia el estrechamiento del tipo. Cuatro mutantes sobrevivieron a la primera pasada y enseñaron dos huecos y una redundancia: faltaba probar el aviso al fallar la relectura de la asignación y el de los cuestionarios (tras guardar la pantalla vuelve atrás y no se ve: se fuerza desde el `QueryClient` con el formulario a la vista; ahora ambos mueren), y `accessibilityRole="header"` sobraba (`Text` con la variante `heading` ya es un encabezado), así que se quitó del código y su mutante se retiró; las pruebas comprueban el rol.

## No verificado

- **Nada en un móvil.** Las pantallas se han probado con el repositorio sustituido (RNTL); el repositorio, con `supabase-js` sustituido, y la
  base, con SQL en pgTAP. Lo que une las tres cosas se probó contra el Supabase LOCAL (ver «Verificado»), no en un móvil ni contra el
  staging con la app.
- **Accesibilidad en móvil** (TalkBack, fuente grande): los nombres, roles y estados están en las pruebas; falta pasarlo por el lector real.
- **Lo que NO hace esta tarea**: crear los check-ins de cada semana (T7.8, que leerá estas dos columnas solo de vínculos activos), el
  formulario del cliente (T7.9) ni la revisión (T7.10). Hasta T7.8 asignar un cuestionario no le llega nada al cliente.
- **Una nota menor que se deja**: cambiar la asignación de un cliente mientras T7.8 ya creó el check-in de la semana no cambia ese
  check-in (la plantilla de un check-in es la de su creación); vale desde el siguiente.
