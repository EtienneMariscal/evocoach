# 0069 · Adherencia en SQL y recálculo de `client_activity` con un job de pg_cron

- **Estado**: Aceptada. La definición de adherencia sigue siendo PROVISIONAL [S] (ADR 0051 y 0056): esta decisión la copia a SQL, no la cambia.
- **Fecha**: 2026-12-17
- **Tarea relacionada**: T8.1 (plan §13, M8: «SQL de adherencia + triggers de `client_activity` + cron de recálculo»; aceptación: «Coincide con el
  dominio en datos de prueba»). Migración 028. Sin dependencias npm nuevas, sin módulos nativos y sin pantalla (la lee T8.2 y la enseña T8.3).

## Contexto

El panel del profesional (T8.2 `get_dashboard`, T8.3 pantalla) enseña la adherencia de cada cliente, ordenada por riesgo y filtrable. Calcularla
al leer significaría, por cada petición, recorrer los planes vigentes y los registros de siete días de todos sus clientes: no cabe en «p95 < 300 ms
con 200 clientes» (T8.2). El plan ya reservó dónde guardarla: `client_activity.adherence_7d` y `adherence_computed_at` (migración 008), que nadie
escribía. Esa misma fila tenía otro hueco anotado por la 008: sus tres campos de «última vez» solo CRECÍAN (`greatest` en los triggers), así que
borrar el último registro no los bajaba y una alerta de inactividad (T8.8) podía creer que un cliente había estado activo cuando lo que había
hecho era borrar.

La cuenta de la adherencia ya existe en TypeScript (`computeAdherence`, T5.11, y la cuota semanal de la ADR 0056) y es lo que ve el cliente en su
vista semanal. Si el SQL la define a su manera, el profesional verá un 60 % donde el cliente ve un 80 %: la ADR 0051 lo dejó dicho y pidió que las
pruebas del dominio fueran el contrato del SQL.

## Decisiones

1. **Un contrato ejecutable, no una frase.** Los casos de prueba viven en UN fichero, `supabase/tests/database/support/adherence_cases.psql` (JSON
   dentro de una función de `pg_temp`: planes, registros y lo que debe salir), y los leen dos pruebas: `__tests__/adherence-sql-parity.test.ts` lo
   comprueba contra `computeAdherence` y `038_adherence_sql.test.sql` monta cada caso en la base y lo comprueba contra el SQL. Si alguien cambia una
   de las dos cuentas sin la otra, una de las pruebas falla; si cambia los casos, fallan las dos hasta que ambas den lo que dicen. Son 25 casos, que
   cubren: sin planes, rotación (con vuelta, con `starts_on` antes y después de publicar), días de la semana (domingo = 7, un día sin días fijados
   nunca toca, dos días que coinciden → el primero), `skipped` y `in_progress` que no suman, un registro de una comida que ese día no tocaba, la
   cuota semanal (prorrateo, redondeo, tope), el medio punto hacia arriba (62,5 → 63, 12,5 → 13), el periodo del revés, de un día y de más de 366
   días.
2. **Tres funciones de cálculo en `private`, SECURITY INVOKER y sin permisos de la API.** `plan_schedule` (qué día del plan toca en cada fecha del
   periodo: el `scheduledDayOn` y el `isActiveOn` del dominio), `adherence_counts` (comidas y entrenos planificados y hechos: el `computeAdherence`)
   y `adherence_percent` (el `percent` entero, con aritmética de enteros: `floor((200·hechos + planificados) / (2·planificados))`, que es el medio
   punto hacia arriba sin depender de cómo redondee un `numeric`). Dos cuidados de SQL que el dominio no tiene: el día de la publicación es el día
   LOCAL del cliente (`published_at at time zone profiles.timezone`) y un periodo con una fecha infinita está vacío (no se queda generando días).
3. **`adherence_7d` es el porcentaje entero del dominio**, no los dos decimales que cabrían en `numeric(5, 2)`: así la cifra del profesional y la del
   cliente son LA MISMA y no hay un doble redondeo (con 200 o más planificadas, `x,495` → `x,50` → `x+1`). El periodo son los siete días COMPLETOS que
   acaban ayer en la zona del cliente: el mismo que enseña su vista semanal (T5.9) y el que no castiga lo que aún no ha llegado a su hora. `null` es
   «sin nada planificado», no 0 %.
4. **`refresh_client_activity(cliente, ahora)` reescribe la fila ENTERA desde las tablas de origen**: `last_activity_at` es el mayor
   `client_updated_at` de comidas, entrenos, series y medidas, el `created_at` de las fotos y el `client_updated_at` de los check-ins enviados o
   revisados (las mismas fuentes que los triggers de las migraciones 008 y 009); `last_weight_on`, el último día con un peso; `last_checkin_at`, el
   último `submitted_at`. Por eso BAJAN al borrar. Crea la fila si no existe y un cliente que no existe no deja nada.
5. **Las escrituras del cliente dejan la fila «pendiente».** `touch_client_activity` (la llaman los triggers de cada escritura) deja
   `adherence_computed_at` en nulo, y eso es lo que el job entiende por «hay cambios sin recalcular». Así un registro que llega tarde (un cliente que
   sincroniza el lunes lo que hizo el sábado sin cobertura) se refleja en minutos y no al día siguiente. Es la única función existente que cambia, con
   una línea más; todo lo demás de la 008 y la 009 queda como estaba.
   **Y, desde la migración 039, también los cambios del plan** (prueba en el móvil del 2026-12-25: el Panel decía 19 % y el cliente veía 14 %): publicar,
   publicar los cambios, archivar o mover la fecha de inicio cambia lo planificado de esos siete días, así que un trigger de `plans`
   (`private.mark_adherence_stale`) deja la fila igual de pendiente. No recalcula en el momento, para que un fallo de la cuenta no impida publicar, y no
   toca `last_activity_at`: publicar no es actividad del cliente. Editar los días o las comidas de un plan activo sin publicar los cambios no marca nada.
6. **El job `refresh-client-activity` corre cada 15 minutos** (minutos 7, 22, 37 y 52, para no coincidir con el de check-ins) y recalcula, por
   `private.refresh_stale_client_activity`, a los clientes con vínculo ACTIVO y cuenta no borrada cuya fila falta, está pendiente o se calculó un día
   local anterior al de ahora (cada cliente cambia de día en SU zona: Auckland no espera a Madrid). Los pendientes primero, luego los más antiguos, hasta
   500 por pasada. Cada cliente va en su propio bloque con `exception`: uno roto se cuenta (`last_failed`), solo deja su SQLSTATE en el aviso y no
   impide recalcular a los demás. Deja su latido en `private.job_runs` (la tabla de la ADR 0065) con el nombre `refresh_client_activity`.
7. **No hay RPC pública.** T8.2 lee la tabla (`client_activity` ya tiene su RLS: el profesional la lee de sus clientes activos y el cliente no la ve).
   Ninguna función nueva la ejecuta un rol de la API: las ejecuta `postgres`, dueño y quien programa el job.

## Límites conocidos (decididos)

- **Un borrado no deja la fila pendiente.** No hay trigger de borrado, a propósito: el borrado en cascada de una cuenta (T9.4) lo dispararía por cada
  fila. La adherencia y los campos que bajan se corrigen en el siguiente cálculo diario (y antes, si el cliente escribe algo).
- **Una escritura que coincide con el recálculo** puede dejar `last_activity_at` unos segundos por debajo y pisar la marca de «pendiente» que dejó esa
  escritura, hasta la siguiente escritura o el cálculo del día siguiente. Cerrarlo del todo exigiría bloquear la fila de cada cliente en cada escritura (como hace `sync_actor` solo en las RPC, no en los
  upserts directos); no compensa para un dato que alimenta una alerta de «días sin actividad».
- **Una pasada del job es UNA transacción.** La fila de cada cliente que recalcula queda bloqueada hasta que la pasada acaba, así que una escritura
  suya (la sincronización de la cola) espera lo que dure; con el tamaño de la beta son milisegundos por cliente y la pasada tarda menos de un segundo.
  Si creciera, se baja el tope por pasada o se pasa el job a un procedimiento que confirme por cliente (no cabe hoy: un `COMMIT` no puede ir en un bloque
  con `exception`, que es lo que aísla a un cliente roto de los demás).
- **Si el cliente cambia de zona horaria**, el día local de una publicación se reinterpreta con la nueva (puede moverse un día).
- **La cifra del cliente y la del profesional pueden diferir un rato**: la del cliente se calcula en el móvil con lo que tiene en la caché, la del
  profesional en el servidor con lo último sincronizado y hasta 15 minutos después de la última escritura.
- **Con más de 500 clientes pendientes a la vez** (todos los de Madrid a medianoche), el reparto toma varias pasadas de 15 minutos. Con la base actual
  (beta) no pasa; subir el tope o repartir por zona sería un cambio de una línea.
- **El rendimiento no está medido**: cada recálculo lee los planes vigentes y siete días de registros de UN cliente (índices por cliente y día), pero
  no se ha cronometrado con 200 clientes. Lo mide T8.2 con su prueba de carga.
- **La definición sigue siendo una suposición** [S] (ADR 0051): el «un entreno por día», la cuota semanal y que `skipped` cuente en contra son
  decisiones a validar con profesionales reales. Cambiarlas es tocar `computeAdherence`, el SQL y los casos compartidos, y las pruebas lo exigen.

## Seguridad

- Sin tabla nueva ni política nueva: `client_activity` conserva su RLS y sus permisos (la API solo lee). Las funciones nuevas están en `private`,
  con `revoke all … from public, anon, authenticated, service_role` (comprobado por pgTAP para las seis y por las guardas estructurales de `099`).
- Las que escriben (`refresh_client_activity`, `refresh_stale_client_activity`, `run_client_activity_job`) son SECURITY DEFINER con `search_path`
  vacío; las de cálculo, SECURITY INVOKER: bajo un rol de la API no verían ninguna fila.
- Ningún dato de salud sale de la base: el aviso de una fila rota lleva solo el SQLSTATE y el latido solo cuentas.

## Verificado

- `038_adherence_sql.test.sql`: 91 pruebas (estructura y permisos, los 25 casos compartidos, qué plan es el vigente, la zona de la publicación, el
  aislamiento entre clientes, el recálculo —también lo que baja al borrar una comida, un peso, un check-in, una serie, un entreno o una foto—, la
  marca de pendiente, el job por zona horaria, el límite, un vínculo terminado, una cuenta borrada, una fila rota y el latido).
- `__tests__/adherence-sql-parity.test.ts`: 28 pruebas, los mismos 25 casos contra `computeAdherence`.
- Suite pgTAP completa tras `npx supabase db reset`: 42 ficheros, 3 752 pruebas (antes, 41 y 3 661).
- Mutación del SQL de la migración (83 mutantes, uno por cambio, sustituyendo la función en la base local y ejecutando `038`): 79 murieron de entrada y
  los 4 que sobrevivieron (un plan sin días que no daba «ningún día», la zona horaria de la publicación de una rutina, y la cuenta y la hora del
  latido al actualizarlo) tienen ahora su prueba y mueren; la huella de las siete funciones es la misma antes y después.

## No verificado

- La migración todavía no se ha aplicado a staging ni se ha visto correr el job en él (la primera pasada tras desplegar la crea las filas que faltan).
- Nada se ha probado en un móvil: es solo servidor.
- El tiempo con 200 clientes (lo mide T8.2).
