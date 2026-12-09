-- T6.5 · Migración 022: RPC de sincronización (lo que llama la outbox del cliente, ADR 0002).
--
-- La app escribe sus registros (comidas, entrenos, series, medidas y el envío de un check-in) a través de una cola local que
-- reintenta y reenvía: lo mismo puede llegar dos veces, tarde y desordenado respecto de otro dispositivo del mismo cliente. Estas
-- RPC son el lado del servidor de ese contrato. Cada una es el estado COMPLETO de la fila (no un parche) y cumple tres cosas:
--   * Idempotente: repetir la misma llamada deja el mismo estado.
--   * Último escritor gana (LWW) por `client_updated_at`: una escritura solo cambia una fila que ya existe si su hora es MÁS
--     NUEVA (`excluded.client_updated_at > actual`); con la misma hora o una anterior no hace nada y la RPC devuelve la fila que
--     ganó. La hora la acotan los triggers de la 008 a [2000-01-01, now()]: un reloj adelantado no gana siempre.
--   * Por CLAVE NATURAL: dos dispositivos que crean la misma marca (comida y día, tipo y día, serie) con ids distintos terminan en
--     UNA fila, que conserva el id que llegó primero. El upsert directo de PostgREST por `id` fallaba aquí con «key is immutable»
--     (pendiente de la 008). El id que manda el cliente solo es la clave de idempotencia de su cola.
--
-- Patrón (ADR 0012): las RPC que solo escriben lo que ya permiten la RLS y los GRANT de la 008 son `public.<nombre>` SECURITY
-- INVOKER (la RLS y los triggers de siempre siguen mandando) y no llevan nada en `private` salvo los ayudantes. `submit_checkin`
-- escribe donde la API no escribe (`checkins` y `checkin_answers`): `public.submit_checkin` (INVOKER, una sentencia) llama a la
-- lógica SECURITY DEFINER de `private.submit_checkin`. `get_client_snapshot` solo lee, bajo la RLS del cliente.
--
-- Errores estables (el mensaje ES el código; el cliente los traduce con `mapSupabaseError`, ADR 0018), todos del catálogo:
--   `forbidden`         (42501) quien llama no es un cliente, o la comida, el día, el entreno, el ejercicio o el check-in no
--                       existen o no son suyos (no se distingue);
--   `not_linked`        (42501) `submit_checkin`: el cliente ya no tiene vínculo activo con el profesional del check-in;
--   `plan_archived`     (P0001) el plan al que pertenece lo que se escribe ya no está activo (el profesional publicó otro, o lo
--                       archivó): es PERMANENTE, repetirlo no sirve;
--   `validation`        (P0001) un dato no vale (fuera de rango, mal formado, fecha futura, falta una respuesta obligatoria…);
--   `conflict`          (P0001) el id ya es de otra fila o el estado ya no admite la escritura;
--   `already_submitted` (P0001) `submit_checkin` sobre un check-in ya enviado: el cliente lo trata como ÉXITO (el reintento tras
--                       perder la respuesta), el estado no cambia.
--
-- Qué errores se dejan salir (pendiente de la 008): lo que salta DENTRO de una RPC (un CHECK, un trigger, una clave duplicada)
-- puede llevar en el DETAIL la fila entera con sus notas, y eso acaba en la respuesta y en el registro del servidor (datos de salud,
-- RGPD art. 9). Con la RLS activada Postgres ya omite la fila para quien no se la salta (las RPC INVOKER, que corren como
-- `authenticated`), pero `private.submit_checkin` corre como el DUEÑO de las tablas y sí la lleva (comprobado en 030). Por eso cada
-- RPC captura el error y lo relanza con solo el código estable y SIN DETAIL (`private.rethrow_sync_error`): 42501 → `forbidden`,
-- 23505 y 55000 → `conflict`, el resto de las clases 22 y 23 → `validation`. Lo demás (un `40P01`, un fallo interno) sale como
-- llegó: no lleva datos de la fila, y el cliente lo clasifica por su clase (40 y XX son `server`, reintentable).
--
-- Interbloqueos (pendiente de la 008: cada escritura de un cliente toca su fila de `client_activity`): dos llamadas del MISMO
-- cliente (dos dispositivos, o un reintento que se cruza con el original) podían pedir las mismas filas en orden contrario. Cada
-- RPC pide primero un bloqueo de transacción POR CLIENTE (`pg_advisory_xact_lock`, en `private.sync_actor`), así que las del mismo
-- cliente van una detrás de otra y las de clientes distintos no se esperan. Un lote de series además se ordena por su clave. Lo que
-- no cubre es un cruce con una escritura directa de la API (las pantallas de T5.x, hasta que T6.6 las cambie a la cola): ese
-- `40P01` sigue siendo posible, es de clase 40 (`server`, reintentable) y la outbox lo repite con espera creciente (T6.3).
--
-- Lo que NO hay: borrado con lápida. Quitar una marca (`delete_meal_completion`, `delete_set_log`) también es LWW pero sin
-- tombstone: borra solo si la fila que hay NO es más nueva que la hora del borrado. Una marca que otro dispositivo escribió con
-- una hora ANTERIOR al borrado y sincroniza DESPUÉS reaparece (se vuelve a crear): fallo aceptado de diseño (plan §3.5, dos
-- dispositivos del mismo cliente escribiendo a la vez la misma comida). Descartar un entreno en curso es un DELETE por id (el
-- entreno no tiene clave natural), sin RPC. Las fotos no pasan por la cola.
--
-- Y lo que se acepta: (a) un `delete_*` con la MISMA hora que la fila gana al upsert (borra con `<=`, escribe con `>`); (b) el
-- upsert de INICIO de un entreno que llega tarde, después de que el dispositivo lo descartara con un DELETE por id, lo vuelve a
-- crear como `in_progress` (sin lápida no hay con qué saber que se descartó; T6.6 mete el descarte en la cola, en orden por clave,
-- y solo se cruza una petición que expiró a los 30 s y llegó después); (c) `submit_checkin` bloquea (`for share`) el vínculo que
-- comprueba, así que un `end_link` que se cruza espera a que acabe o hace fallar el envío con `not_linked`, nunca deja un
-- check-in enviado sobre un vínculo ya terminado.
--
-- Límites conocidos (hasta T10.5): ni los lotes ni las respuestas pasan de 256 KB, pero no hay cuota de llamadas por cliente: una
-- cuenta de cliente que lance muchas llamadas a la vez las serializa por su propio bloqueo y cada una espera con una conexión de la
-- API ocupada, hasta que el `statement_timeout` del rol `authenticated` (8 s) la corta. No bloquea a otros clientes (la clave del
-- bloqueo es del propio cliente) pero gasta pool: la defensa es de la pasarela (límite de peticiones por usuario) y de T10.5. Tampoco
-- hay tope de entrenos por cliente y día (cada `id` nuevo es un entreno).
--
-- Fuera de esta migración, a propósito: el cliente que las llama (adaptadores `send` por `entity`/`op`, T6.6), la caché de lectura
-- (T6.7), el prefetch que consume `get_client_snapshot` (T6.8), cancelar los check-ins pendientes al desvincular (`end_link`,
-- T9.4) y `review_checkin` (T7.10). Pruebas: 030_sync_rpcs.test.sql.

-- 1. Ayudantes ------------------------------------------------------------------------------------------------------
-- Quién llama: un CLIENTE con sesión (devuelve su id; un profesional, un usuario sin rol o `anon` dan `forbidden`). INVOKER: no
-- necesita más permisos que el rol que llama; `private.my_role()` ya lee el rol sin depender de la RLS de `profiles`.
create function private.client_actor() returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or private.my_role() is distinct from 'client' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;
revoke all on function private.client_actor() from public, anon;
grant execute on function private.client_actor() to authenticated;

-- Quién ESCRIBE: lo mismo y, además, pide el bloqueo de transacción de ese cliente (ver la cabecera). Las lecturas no lo piden.
create function private.sync_actor() returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := private.client_actor();
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('evocoach.sync:' || v_uid::text, 0));
  return v_uid;
end;
$$;
revoke all on function private.sync_actor() from public, anon;
grant execute on function private.sync_actor() to authenticated;

-- Traduce un error que salta dentro de una RPC de sincronización a su código estable SIN DETAIL (ver la cabecera). Se llama desde el
-- bloque EXCEPTION de cada RPC con `sqlstate` y `sqlerrm`; si el error ya es uno de los nuestros o no hay traducción, vuelve sin
-- hacer nada y quien llama lo relanza tal cual (`raise;`).
create function private.rethrow_sync_error(p_state text, p_message text) returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_message in ('forbidden', 'not_linked', 'plan_archived', 'validation', 'conflict', 'not_found', 'already_submitted') then
    return;
  end if;
  if p_state = '42501' then
    raise exception 'forbidden' using errcode = '42501';
  elsif p_state in ('23505', '55000') then
    raise exception 'conflict' using errcode = 'P0001';
  elsif p_state like '22%' or p_state like '23%' then
    raise exception 'validation' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.rethrow_sync_error(text, text) from public, anon;
grant execute on function private.rethrow_sync_error(text, text) to authenticated;

-- Las series de un lote, ya leídas y sin repetidas: dos con la misma clave natural (entreno, ejercicio y número de serie) se quedan
-- en la de hora más nueva (con la misma hora, la de id mayor), porque un `insert … on conflict` no puede tocar dos veces la misma
-- fila. Sale ordenado por la clave: el mismo orden de bloqueo en todas las llamadas. Un JSON mal formado da 22xxx.
create function private.set_batch(p_sets jsonb)
returns table (
  id uuid,
  workout_log_id uuid,
  routine_exercise_id uuid,
  set_index integer,
  reps integer,
  weight_kg numeric,
  rpe numeric,
  client_updated_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select distinct on (r.workout_log_id, r.routine_exercise_id, r.set_index)
    r.id, r.workout_log_id, r.routine_exercise_id, r.set_index, r.reps, r.weight_kg, r.rpe, r.client_updated_at
  from pg_catalog.jsonb_to_recordset(p_sets) as r(
    id uuid,
    workout_log_id uuid,
    routine_exercise_id uuid,
    set_index integer,
    reps integer,
    weight_kg numeric,
    rpe numeric,
    client_updated_at timestamptz
  )
  order by r.workout_log_id, r.routine_exercise_id, r.set_index, r.client_updated_at desc, r.id desc;
$$;
revoke all on function private.set_batch(jsonb) from public, anon;
grant execute on function private.set_batch(jsonb) to authenticated;

-- 2. Comidas -------------------------------------------------------------------------------------------------------
-- Marca una comida de la dieta ACTIVA del cliente en un día. La clave natural es `(client_id, meal_id, local_date)`. El plan sale de
-- la comida: no se manda.
create function public.upsert_meal_completion(
  p_id uuid,
  p_meal_id uuid,
  p_local_date date,
  p_status public.completion_status,
  p_client_updated_at timestamptz
) returns public.meal_completions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid;
  v_plan uuid;
  v_plan_status public.plan_status;
  v_row public.meal_completions;
begin
  v_uid := private.sync_actor();
  -- La comida y su plan, como los ve este cliente (la RLS esconde los borradores y lo ajeno): quien no los ve, no los tiene.
  select p.id, p.status into v_plan, v_plan_status
  from public.diet_meals m
  join public.plans p on p.id = m.plan_id
  where m.id = p_meal_id and p.client_id = v_uid;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_plan_status <> 'active' then
    raise exception 'plan_archived' using errcode = 'P0001';
  end if;

  insert into public.meal_completions as t (id, client_id, plan_id, meal_id, local_date, status, client_updated_at)
  values (p_id, v_uid, v_plan, p_meal_id, p_local_date, p_status, p_client_updated_at)
  on conflict (client_id, meal_id, local_date) do update
  set status = excluded.status, client_updated_at = excluded.client_updated_at
  where excluded.client_updated_at > t.client_updated_at;

  select c.* into v_row
  from public.meal_completions c
  where c.client_id = v_uid and c.meal_id = p_meal_id and c.local_date = p_local_date;
  return v_row;
exception
  when others then
    perform private.rethrow_sync_error(sqlstate, sqlerrm);
    raise;
end;
$$;
revoke all on function public.upsert_meal_completion(uuid, uuid, date, public.completion_status, timestamptz) from public, anon;
grant execute on function public.upsert_meal_completion(uuid, uuid, date, public.completion_status, timestamptz) to authenticated;
comment on function public.upsert_meal_completion(uuid, uuid, date, public.completion_status, timestamptz) is
  'Marca una comida de la dieta activa del cliente en un día (último escritor gana, por clave natural). Devuelve la fila que quedó. Errores: forbidden, plan_archived, validation, conflict.';

-- Quita la marca de una comida y día (desmarcar). Idempotente (sin marca, no hace nada) y LWW: no borra una marca más nueva que
-- `p_client_updated_at` (otro dispositivo la volvió a poner después). No depende del plan: el borrado nunca ha dependido de él.
create function public.delete_meal_completion(p_meal_id uuid, p_local_date date, p_client_updated_at timestamptz) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.sync_actor();
  if p_meal_id is null or p_local_date is null or p_client_updated_at is null then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  delete from public.meal_completions c
  where c.client_id = v_uid and c.meal_id = p_meal_id and c.local_date = p_local_date
    and c.client_updated_at <= least(greatest(p_client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
exception
  when others then
    perform private.rethrow_sync_error(sqlstate, sqlerrm);
    raise;
end;
$$;
revoke all on function public.delete_meal_completion(uuid, date, timestamptz) from public, anon;
grant execute on function public.delete_meal_completion(uuid, date, timestamptz) to authenticated;
comment on function public.delete_meal_completion(uuid, date, timestamptz) is
  'Quita la marca de una comida y día, salvo que la que hay sea más nueva que la hora dada. Idempotente. Errores: forbidden, validation.';

-- 3. Entrenos -----------------------------------------------------------------------------------------------------
-- Crea o actualiza un entreno del cliente (empezarlo, terminarlo u omitirlo) con el estado completo. La clave es el `id` (un día
-- puede tener varios entrenos). El día del plan y el día del calendario no cambian: mandar otros para un id que ya existe es un
-- `conflict`. El plan sale del día del plan: no se manda.
create function public.upsert_workout_log(
  p_id uuid,
  p_plan_day_id uuid,
  p_local_date date,
  p_status public.workout_status,
  p_started_at timestamptz,
  p_finished_at timestamptz,
  p_client_updated_at timestamptz,
  p_notes text default null
) returns public.workout_logs
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid;
  v_plan uuid;
  v_plan_status public.plan_status;
  v_row public.workout_logs;
begin
  v_uid := private.sync_actor();
  -- El día es de una RUTINA del cliente (una dieta o lo ajeno da el mismo error).
  select p.id, p.status into v_plan, v_plan_status
  from public.plan_days d
  join public.plans p on p.id = d.plan_id
  where d.id = p_plan_day_id and p.client_id = v_uid and p.kind = 'routine';
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_plan_status <> 'active' then
    raise exception 'plan_archived' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.workout_logs w
    where w.id = p_id and (w.plan_day_id <> p_plan_day_id or w.local_date is distinct from p_local_date)
  ) then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  insert into public.workout_logs as t (
    id, client_id, plan_id, plan_day_id, local_date, status, started_at, finished_at, notes, client_updated_at
  )
  values (p_id, v_uid, v_plan, p_plan_day_id, p_local_date, p_status, p_started_at, p_finished_at, p_notes, p_client_updated_at)
  on conflict (id) do update
  set status = excluded.status,
      started_at = excluded.started_at,
      finished_at = excluded.finished_at,
      notes = excluded.notes,
      client_updated_at = excluded.client_updated_at
  where excluded.client_updated_at > t.client_updated_at;

  select w.* into v_row from public.workout_logs w where w.id = p_id and w.client_id = v_uid;
  return v_row;
exception
  when others then
    perform private.rethrow_sync_error(sqlstate, sqlerrm);
    raise;
end;
$$;
revoke all on function public.upsert_workout_log(uuid, uuid, date, public.workout_status, timestamptz, timestamptz, timestamptz, text)
  from public, anon;
grant execute on function public.upsert_workout_log(uuid, uuid, date, public.workout_status, timestamptz, timestamptz, timestamptz, text)
  to authenticated;
comment on function public.upsert_workout_log(uuid, uuid, date, public.workout_status, timestamptz, timestamptz, timestamptz, text) is
  'Crea o actualiza un entreno del cliente con su estado completo (último escritor gana, por id). Devuelve la fila que quedó. Errores: forbidden, plan_archived, validation, conflict.';

-- 4. Series -------------------------------------------------------------------------------------------------------
-- Guarda un lote (1 a 200) de series de entrenos del cliente: `[{id, workout_log_id, routine_exercise_id, set_index, reps,
-- weight_kg, rpe, client_updated_at}]`. La clave natural es `(workout_log_id, routine_exercise_id, set_index)`. Todo o nada: una
-- serie mala deshace el lote. El plan y el nombre del ejercicio los copia el trigger de la 008. Devuelve las filas que quedaron.
create function public.upsert_set_logs(p_sets jsonb) returns setof public.workout_set_logs
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.sync_actor();
  if p_sets is null or pg_catalog.jsonb_typeof(p_sets) <> 'array' or pg_catalog.jsonb_array_length(p_sets) not between 1 and 200
    or pg_catalog.pg_column_size(p_sets) > 262144 then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  -- Todos los entrenos del lote son de este cliente y de un plan activo (sin entreno, o ajeno, o de otro cliente: el mismo error).
  if exists (
    select 1 from private.set_batch(p_sets) b
    where not exists (select 1 from public.workout_logs w where w.id = b.workout_log_id and w.client_id = v_uid)
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (
    select 1
    from private.set_batch(p_sets) b
    join public.workout_logs w on w.id = b.workout_log_id and w.client_id = v_uid
    left join public.plans p on p.id = w.plan_id and p.client_id = v_uid
    where p.status is distinct from 'active'
  ) then
    raise exception 'plan_archived' using errcode = 'P0001';
  end if;

  insert into public.workout_set_logs as t (
    id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, rpe, client_updated_at
  )
  select b.id, b.workout_log_id, v_uid, b.routine_exercise_id, b.set_index, b.reps, b.weight_kg, b.rpe, b.client_updated_at
  from private.set_batch(p_sets) b
  order by b.workout_log_id, b.routine_exercise_id, b.set_index
  on conflict (workout_log_id, routine_exercise_id, set_index) do update
  set reps = excluded.reps,
      weight_kg = excluded.weight_kg,
      rpe = excluded.rpe,
      client_updated_at = excluded.client_updated_at
  where excluded.client_updated_at > t.client_updated_at;

  return query
  select s.*
  from public.workout_set_logs s
  join private.set_batch(p_sets) b
    on s.workout_log_id = b.workout_log_id and s.routine_exercise_id = b.routine_exercise_id and s.set_index = b.set_index
  where s.client_id = v_uid
  order by s.workout_log_id, s.routine_exercise_id, s.set_index;
exception
  when others then
    perform private.rethrow_sync_error(sqlstate, sqlerrm);
    raise;
end;
$$;
revoke all on function public.upsert_set_logs(jsonb) from public, anon;
grant execute on function public.upsert_set_logs(jsonb) to authenticated;
comment on function public.upsert_set_logs(jsonb) is
  'Guarda un lote de 1 a 200 series (último escritor gana, por entreno, ejercicio y número de serie). Todo o nada. Devuelve las filas que quedaron. Errores: forbidden, plan_archived, validation, conflict.';

-- Quita una serie por su clave natural. Idempotente y LWW, como `delete_meal_completion`.
create function public.delete_set_log(
  p_workout_log_id uuid,
  p_routine_exercise_id uuid,
  p_set_index integer,
  p_client_updated_at timestamptz
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.sync_actor();
  if p_workout_log_id is null or p_routine_exercise_id is null or p_set_index is null or p_client_updated_at is null then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  delete from public.workout_set_logs s
  where s.client_id = v_uid and s.workout_log_id = p_workout_log_id and s.routine_exercise_id = p_routine_exercise_id
    and s.set_index = p_set_index
    and s.client_updated_at <= least(greatest(p_client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
exception
  when others then
    perform private.rethrow_sync_error(sqlstate, sqlerrm);
    raise;
end;
$$;
revoke all on function public.delete_set_log(uuid, uuid, integer, timestamptz) from public, anon;
grant execute on function public.delete_set_log(uuid, uuid, integer, timestamptz) to authenticated;
comment on function public.delete_set_log(uuid, uuid, integer, timestamptz) is
  'Quita una serie por su clave natural, salvo que la que hay sea más nueva que la hora dada. Idempotente. Errores: forbidden, validation.';

-- 5. Peso y medidas ------------------------------------------------------------------------------------------------
-- Guarda el valor de UN tipo en un día (el peso es el tipo `weight`). La clave natural es `(client_id, local_date, type)`. No
-- depende de ningún plan.
create function public.upsert_measurement(
  p_id uuid,
  p_type public.measure_type,
  p_local_date date,
  p_value numeric,
  p_client_updated_at timestamptz,
  p_note text default null
) returns public.body_measurements
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid;
  v_row public.body_measurements;
begin
  v_uid := private.sync_actor();
  insert into public.body_measurements as t (id, client_id, local_date, type, value, note, client_updated_at)
  values (p_id, v_uid, p_local_date, p_type, p_value, p_note, p_client_updated_at)
  on conflict (client_id, local_date, type) do update
  set value = excluded.value, note = excluded.note, client_updated_at = excluded.client_updated_at
  where excluded.client_updated_at > t.client_updated_at;

  select m.* into v_row
  from public.body_measurements m
  where m.client_id = v_uid and m.local_date = p_local_date and m.type = p_type;
  return v_row;
exception
  when others then
    perform private.rethrow_sync_error(sqlstate, sqlerrm);
    raise;
end;
$$;
revoke all on function public.upsert_measurement(uuid, public.measure_type, date, numeric, timestamptz, text) from public, anon;
grant execute on function public.upsert_measurement(uuid, public.measure_type, date, numeric, timestamptz, text) to authenticated;
comment on function public.upsert_measurement(uuid, public.measure_type, date, numeric, timestamptz, text) is
  'Guarda el valor de un tipo de medida en un día (último escritor gana, por clave natural). Devuelve la fila que quedó. Errores: forbidden, validation, conflict.';

-- 6. Enviar un check-in -------------------------------------------------------------------------------------------
-- Responde y envía el check-in PENDIENTE del cliente, en una transacción: guarda las respuestas (`[{question_id, value}]`, `value` es
-- un número para escala y número, un booleano para sí/no, un texto para opción única y texto, y una lista de textos para opción
-- múltiple; una pregunta sin responder simplemente no va) y lo pasa a `submitted`. Exige un vínculo activo con el profesional del
-- check-in (pendiente de la 009: tras `end_link` el cliente ya no responde). `p_submitted_at` es cuándo lo envió el cliente (sin
-- conexión puede ser mucho antes de sincronizar; se acota a [2000-01-01, ahora]); sin él, ahora. Si ya no está pendiente da
-- `already_submitted` y no toca nada. Una respuesta mala (una pregunta de otra plantilla, repetida, de otro tipo, fuera de la
-- configuración) o la falta de una obligatoria deshace todo: el check-in sigue pendiente.
create function private.submit_checkin(p_checkin_id uuid, p_answers jsonb, p_submitted_at timestamptz) returns public.checkins
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_checkin public.checkins;
  v_at timestamptz;
begin
  v_uid := private.sync_actor();
  if p_answers is null or pg_catalog.jsonb_typeof(p_answers) <> 'array' or pg_catalog.jsonb_array_length(p_answers) > 100
    or pg_catalog.pg_column_size(p_answers) > 262144 then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  -- Se bloquea la fila: dos envíos a la vez van uno detrás de otro y el segundo ve el estado del primero.
  select c.* into v_checkin from public.checkins c where c.id = p_checkin_id and c.client_id = v_uid for update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_checkin.status <> 'pending' then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.client_links l
    where l.client_id = v_uid and l.professional_id = v_checkin.professional_id and l.status = 'active'
    for share
  ) then
    raise exception 'not_linked' using errcode = '42501';
  end if;

  -- Cada respuesta es de una pregunta de la plantilla del check-in, una sola vez, y su valor es del tipo que pide la pregunta.
  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_answers) as a(question_id uuid, value jsonb)
    left join public.checkin_questions q on q.id = a.question_id and q.template_id = v_checkin.template_id
    where q.id is null
      or pg_catalog.jsonb_typeof(a.value) is distinct from (
        case q.type
          when 'scale' then 'number'
          when 'number' then 'number'
          when 'yes_no' then 'boolean'
          when 'single_choice' then 'string'
          when 'text' then 'string'
          when 'multi_choice' then 'array'
        end
      )
  ) or exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_answers) as a(question_id uuid, value jsonb)
    group by a.question_id
    having pg_catalog.count(*) > 1
  ) then
    raise exception 'validation' using errcode = 'P0001';
  end if;

  insert into public.checkin_answers (
    checkin_id, client_id, professional_id, question_id, question_label, question_type, value_number, value_text, value_json
  )
  select
    v_checkin.id, v_uid, v_checkin.professional_id, q.id, q.label, q.type,
    case when q.type in ('scale', 'number') then (a.value #>> '{}')::numeric end,
    case when q.type in ('single_choice', 'text') then a.value #>> '{}' end,
    case when q.type in ('yes_no', 'multi_choice') then a.value end
  from pg_catalog.jsonb_to_recordset(p_answers) as a(question_id uuid, value jsonb)
  join public.checkin_questions q on q.id = a.question_id and q.template_id = v_checkin.template_id;

  v_at := least(greatest(coalesce(p_submitted_at, now()), timestamptz '2000-01-01 00:00+00'), now());
  update public.checkins c
  set status = 'submitted', submitted_at = v_at, client_updated_at = v_at
  where c.id = v_checkin.id
  returning c.* into v_checkin;
  return v_checkin;
exception
  when others then
    perform private.rethrow_sync_error(sqlstate, sqlerrm);
    raise;
end;
$$;
revoke all on function private.submit_checkin(uuid, jsonb, timestamptz) from public, anon;
grant execute on function private.submit_checkin(uuid, jsonb, timestamptz) to authenticated;

create function public.submit_checkin(p_checkin_id uuid, p_answers jsonb, p_submitted_at timestamptz default null)
returns public.checkins
language sql
security invoker
set search_path = ''
as $$
  select * from private.submit_checkin(p_checkin_id, p_answers, p_submitted_at);
$$;
revoke all on function public.submit_checkin(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.submit_checkin(uuid, jsonb, timestamptz) to authenticated;
comment on function public.submit_checkin(uuid, jsonb, timestamptz) is
  'Responde y envía el check-in pendiente del cliente (respuestas [{question_id, value}]). Todo o nada. Errores: forbidden, not_linked, already_submitted, validation, conflict.';

-- 7. Instantánea para trabajar sin conexión -------------------------------------------------------------------------
-- Todo lo que la pantalla «Hoy» y el seguimiento del cliente necesitan en UNA llamada (plan §6.1): lo lee bajo la RLS del cliente (no
-- puede leer nada que no pueda leer ya) y no escribe. `p_from` y `p_to` son la ventana de días del dispositivo (como mucho 63 días,
-- los dos incluidos); la app pide los de hoy ± 7. Forma del resultado (JSON, claves fijas, listas vacías en vez de nulas):
--   generated_at, from, to
--   plans              la dieta y la rutina ACTIVAS (0 a 2), cada una con `version` (invalida la caché al publicar), sus objetivos y
--                      `days` → `meals` → `items` (dieta) o `days` → `exercises` (rutina): lo mismo que el plan, con las copias de
--                      nombre y macros; sin `food_id` ni `exercise_id` (el cliente no lee el catálogo);
--   meal_completions   las marcas de comidas con `local_date` en la ventana;
--   workouts           los entrenos con `local_date` en la ventana MÁS los últimos 5 entrenos terminados de cada día de la rutina
--                      activa (la «última vez» de cada ejercicio), cada uno con sus `sets`;
--   measurements       peso y medidas de los 30 días hasta `p_to` (incluido);
--   checkin            el check-in pendiente más reciente con las preguntas vigentes de su plantilla, o null.
create function public.get_client_snapshot(p_from date, p_to date) returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.client_actor();
  if p_from is null or p_to is null or not pg_catalog.isfinite(p_from) or not pg_catalog.isfinite(p_to)
    or p_from > p_to or p_to - p_from > 62 then
    raise exception 'validation' using errcode = 'P0001';
  end if;

  return pg_catalog.jsonb_build_object(
    'generated_at', now(),
    'from', p_from,
    'to', p_to,
    'plans', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', p.id,
          'kind', p.kind,
          'name', p.name,
          'description', p.description,
          'status', p.status,
          'starts_on', p.starts_on,
          'ends_on', p.ends_on,
          'version', p.version,
          'published_at', p.published_at,
          'kcal_target', p.kcal_target,
          'protein_target_g', p.protein_target_g,
          'carbs_target_g', p.carbs_target_g,
          'fat_target_g', p.fat_target_g,
          'days', coalesce((
            select pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', d.id,
                'position', d.position,
                'name', d.name,
                'weekdays', d.weekdays,
                'meals', coalesce((
                  select pg_catalog.jsonb_agg(
                    pg_catalog.jsonb_build_object(
                      'id', m.id,
                      'position', m.position,
                      'meal_type', m.meal_type,
                      'label', m.label,
                      'time_hint', m.time_hint,
                      'notes', m.notes,
                      'items', coalesce((
                        select pg_catalog.jsonb_agg(
                          pg_catalog.jsonb_build_object(
                            'id', i.id,
                            'position', i.position,
                            'food_name', i.food_name,
                            'quantity_g', i.quantity_g,
                            'kcal', i.kcal,
                            'protein_g', i.protein_g,
                            'carbs_g', i.carbs_g,
                            'fat_g', i.fat_g,
                            'fiber_g', i.fiber_g,
                            'notes', i.notes
                          )
                          order by i.position, i.id
                        )
                        from public.diet_meal_items i
                        where i.meal_id = m.id
                      ), '[]'::jsonb)
                    )
                    order by m.position, m.id
                  )
                  from public.diet_meals m
                  where m.plan_day_id = d.id
                ), '[]'::jsonb),
                'exercises', coalesce((
                  select pg_catalog.jsonb_agg(
                    pg_catalog.jsonb_build_object(
                      'id', e.id,
                      'position', e.position,
                      'exercise_name', e.exercise_name,
                      'sets', e.sets,
                      'reps_min', e.reps_min,
                      'reps_max', e.reps_max,
                      'rest_seconds', e.rest_seconds,
                      'target_rpe', e.target_rpe,
                      'notes', e.notes
                    )
                    order by e.position, e.id
                  )
                  from public.routine_exercises e
                  where e.plan_day_id = d.id
                ), '[]'::jsonb)
              )
              order by d.position, d.id
            )
            from public.plan_days d
            where d.plan_id = p.id
          ), '[]'::jsonb)
        )
        order by p.kind
      )
      from public.plans p
      where p.client_id = v_uid and p.status = 'active'
    ), '[]'::jsonb),
    'meal_completions', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', c.id,
          'plan_id', c.plan_id,
          'meal_id', c.meal_id,
          'local_date', c.local_date,
          'status', c.status,
          'client_updated_at', c.client_updated_at
        )
        order by c.local_date, c.id
      )
      from public.meal_completions c
      where c.client_id = v_uid and c.local_date between p_from and p_to
    ), '[]'::jsonb),
    'workouts', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', w.id,
          'plan_id', w.plan_id,
          'plan_day_id', w.plan_day_id,
          'local_date', w.local_date,
          'status', w.status,
          'started_at', w.started_at,
          'finished_at', w.finished_at,
          'notes', w.notes,
          'client_updated_at', w.client_updated_at,
          'sets', coalesce((
            select pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', s.id,
                'routine_exercise_id', s.routine_exercise_id,
                'exercise_name', s.exercise_name,
                'set_index', s.set_index,
                'reps', s.reps,
                'weight_kg', s.weight_kg,
                'rpe', s.rpe,
                'client_updated_at', s.client_updated_at
              )
              order by s.routine_exercise_id, s.set_index
            )
            from public.workout_set_logs s
            where s.workout_log_id = w.id and s.client_id = v_uid
          ), '[]'::jsonb)
        )
        order by w.local_date, w.id
      )
      from public.workout_logs w
      where w.client_id = v_uid
        and (
          w.local_date between p_from and p_to
          or w.id in (
            select r.id
            from public.plans rp
            join public.plan_days rd on rd.plan_id = rp.id
            cross join lateral (
              select wl.id
              from public.workout_logs wl
              where wl.client_id = v_uid and wl.plan_day_id = rd.id and wl.status = 'completed'
              order by wl.local_date desc, wl.finished_at desc, wl.id desc
              limit 5
            ) r
            where rp.client_id = v_uid and rp.kind = 'routine' and rp.status = 'active'
          )
        )
    ), '[]'::jsonb),
    'measurements', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', b.id,
          'type', b.type,
          'local_date', b.local_date,
          'value', b.value,
          'note', b.note,
          'client_updated_at', b.client_updated_at
        )
        order by b.local_date, b.type, b.id
      )
      from public.body_measurements b
      where b.client_id = v_uid and b.local_date between p_to - 30 and p_to
    ), '[]'::jsonb),
    'checkin', (
      select pg_catalog.jsonb_build_object(
        'id', k.id,
        'due_on', k.due_on,
        'status', k.status,
        'template_id', k.template_id,
        'questions', coalesce((
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id', q.id,
              'position', q.position,
              'type', q.type,
              'label', q.label,
              'help', q.help,
              'required', q.required,
              'config', q.config
            )
            order by q.position, q.id
          )
          from public.checkin_questions q
          where q.template_id = k.template_id and q.archived_at is null
        ), '[]'::jsonb)
      )
      from public.checkins k
      where k.client_id = v_uid and k.status = 'pending'
        and exists (
          select 1 from public.client_links l
          where l.client_id = v_uid and l.professional_id = k.professional_id and l.status = 'active'
        )
      order by k.due_on desc
      limit 1
    )
  );
end;
$$;
revoke all on function public.get_client_snapshot(date, date) from public, anon;
grant execute on function public.get_client_snapshot(date, date) to authenticated;
comment on function public.get_client_snapshot(date, date) is
  'Instantánea del cliente para trabajar sin conexión: planes activos, marcas y entrenos de la ventana, medidas de 30 días y check-in pendiente (JSON). Errores: forbidden, validation.';
