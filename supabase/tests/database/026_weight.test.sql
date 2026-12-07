-- T5.6: registrar el peso del cliente, con las MISMAS consultas que hace la app (`bodyMeasurementsRepository`).
--
-- La 008 y la matriz de RLS (081) comprueban cada política y cada trigger de `body_measurements` por separado. Esta prueba comprueba
-- el uso que hace «Progreso» del cliente (ADR 0050): `weightHistory` es un `select` ordenado por día, `saveWeight` busca la fila de ese
-- día y hace un upsert POR ID (`on conflict (id) do update set` con TODAS las columnas, que es lo que genera PostgREST con
-- `onConflict: 'id'`). Y los rechazos que la pantalla traduce: otro dispositivo con otro id para el mismo día (clave natural, 23505 →
-- `conflict`), un peso fuera de 20–500 kg o un día imposible (23514 → `validation`) y quién ve o escribe los pesos de quién.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo lo demás lo crea la
-- prueba y se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(29);

select pg_temp.setup_actors();

-- El día UTC de hoy (la base rechaza un `local_date` más de un día por delante del día UTC) movido `p_offset` días.
create function pg_temp.day(p_offset int) returns date language sql stable as $f$ select (now() at time zone 'utc')::date + p_offset $f$;
grant execute on function pg_temp.day(int) to public;

-- Lo que hace `saveWeight` (segundo paso): un upsert por id con las seis columnas, igual que PostgREST. Corre con los permisos de
-- quien llama, así que se aplican la RLS y los triggers de verdad.
create function pg_temp.save(p_id uuid, p_client uuid, p_date date, p_value numeric)
returns void
language sql
as $f$
  insert into public.body_measurements as bm (id, client_id, local_date, type, value, client_updated_at)
  values (p_id, p_client, p_date, 'weight', p_value, now())
  on conflict (id) do update set
    id = excluded.id,
    client_id = excluded.client_id,
    local_date = excluded.local_date,
    type = excluded.type,
    value = excluded.value,
    client_updated_at = excluded.client_updated_at
$f$;
grant execute on function pg_temp.save(uuid, uuid, date, numeric) to public;

-- Lo que hace `saveWeight` (primer paso): la fila de ESE cliente, tipo y día.
create function pg_temp.lookup(p_client uuid, p_date date) returns text
language sql
stable
as $f$
  select id::text from public.body_measurements where client_id = p_client and type = 'weight' and local_date = p_date
$f$;
grant execute on function pg_temp.lookup(uuid, date) to public;

-- 1. Guardar el primer peso de un día ------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(
  pg_temp.lookup('44444444-4444-4444-8444-444444444444', pg_temp.day(0)),
  null,
  'cli-a no tiene peso hoy: la búsqueda no encuentra fila'
);
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000001', '44444444-4444-4444-8444-444444444444', pg_temp.day(0), 72.5) $$,
  'cli-a guarda su peso de hoy (upsert por id, fila nueva)'
);
select results_eq(
  $$ select id::text, value from public.body_measurements where type = 'weight' and local_date = pg_temp.day(0) $$,
  $$ values ('0193c3a4-0000-7000-8000-000000000001'::text, 72.50::numeric) $$,
  'queda UNA fila con el id que generó el dispositivo y el valor con dos decimales'
);
select is(
  pg_temp.lookup('44444444-4444-4444-8444-444444444444', pg_temp.day(0)),
  '0193c3a4-0000-7000-8000-000000000001',
  'ahora la búsqueda encuentra esa fila: es el id que se reutiliza para corregir'
);

-- 2. Corregir el peso de un día y reintentar ----------------------------------------------------------------------------------
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000001', '44444444-4444-4444-8444-444444444444', pg_temp.day(0), 72.0) $$,
  'corregir el peso de hoy con el id de su fila actualiza la fila'
);
select results_eq(
  $$ select count(*)::int, max(value) from public.body_measurements where type = 'weight' and local_date = pg_temp.day(0) $$,
  $$ values (1, 72.00::numeric) $$,
  'sigue habiendo UN peso por día y vale el corregido'
);
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000001', '44444444-4444-4444-8444-444444444444', pg_temp.day(0), 72.0) $$,
  'repetir la misma escritura (un reintento tras perder la respuesta) no falla'
);
select results_eq(
  $$ select count(*)::int from public.body_measurements where type = 'weight' and local_date = pg_temp.day(0) $$,
  $$ values (1) $$,
  'y no duplica el peso'
);

-- 3. Por qué se busca antes y se escribe por id ------------------------------------------------------------------------------
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-0000000000ff', '44444444-4444-4444-8444-444444444444', pg_temp.day(0), 71) $$,
  '23505',
  null,
  'otro id para el mismo día (otro dispositivo que no encontró la fila) choca con la clave natural (la app lo traduce a «conflict»)'
);
select throws_ok(
  $$ insert into public.body_measurements as bm (id, client_id, local_date, type, value, client_updated_at)
     values ('0193c3a4-0000-7000-8000-0000000000fe', '44444444-4444-4444-8444-444444444444', pg_temp.day(0), 'weight', 71, now())
     on conflict (client_id, local_date, type) do update set
       id = excluded.id, client_id = excluded.client_id, local_date = excluded.local_date, type = excluded.type,
       value = excluded.value, client_updated_at = excluded.client_updated_at $$,
  '42501',
  'measurement key is immutable',
  'un upsert por la clave natural intentaría cambiar el id de la fila y el trigger lo rechaza: por eso la app escribe por id'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000001', '44444444-4444-4444-8444-444444444444', pg_temp.day(-1), 72.0) $$,
  '42501',
  'measurement key is immutable',
  'ni se puede mover una fila a otro día con su id: el día es parte de la clave'
);
select results_eq(
  $$ select id::text, value from public.body_measurements where type = 'weight' and local_date = pg_temp.day(0) $$,
  $$ values ('0193c3a4-0000-7000-8000-000000000001'::text, 72.00::numeric) $$,
  'y la fila original sigue intacta tras los rechazos'
);

-- 4. Los límites que la pantalla ya valida (la base manda) ---------------------------------------------------------------------
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000002', '44444444-4444-4444-8444-444444444444', pg_temp.day(-2), 20) $$,
  '20 kg se admite (extremo inferior)'
);
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000003', '44444444-4444-4444-8444-444444444444', pg_temp.day(-3), 500) $$,
  '500 kg se admite (extremo superior)'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000004', '44444444-4444-4444-8444-444444444444', pg_temp.day(-4), 19.99) $$,
  '23514',
  null,
  '19,99 kg se rechaza (la app lo traduce a «validation»)'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000005', '44444444-4444-4444-8444-444444444444', pg_temp.day(-4), 500.01) $$,
  '23514',
  null,
  '500,01 kg se rechaza'
);
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000006', '44444444-4444-4444-8444-444444444444', pg_temp.day(1), 71) $$,
  'mañana en UTC se admite (alguien en una zona por delante de UTC ya está en ese día)'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000007', '44444444-4444-4444-8444-444444444444', pg_temp.day(2), 71) $$,
  '23514',
  'log date is in the future',
  'pasado mañana se rechaza'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000008', '44444444-4444-4444-8444-444444444444', date '1999-12-31', 71) $$,
  '23514',
  null,
  'antes del 1-1-2000 se rechaza'
);

-- 5. El historial como lo pide la app --------------------------------------------------------------------------------------------
select results_eq(
  $$ select id::text, local_date, value
     from public.body_measurements
     where client_id = '44444444-4444-4444-8444-444444444444' and type = 'weight'
     order by local_date desc limit 400 $$,
  $$ values
    ('0193c3a4-0000-7000-8000-000000000006'::text, pg_temp.day(1), 71.00::numeric),
    ('0193c3a4-0000-7000-8000-000000000001'::text, pg_temp.day(0), 72.00::numeric),
    ('0193c3a4-0000-7000-8000-000000000002'::text, pg_temp.day(-2), 20.00::numeric),
    ('0193c3a4-0000-7000-8000-000000000003'::text, pg_temp.day(-3), 500.00::numeric) $$,
  'el historial sale del día más reciente al más antiguo, solo los pesos de cli-a'
);

-- 6. Quién ve y quién escribe los pesos ----------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select results_eq(
  $$ select count(*)::int from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (0) $$,
  'cli-b no ve los pesos de cli-a'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000020', '44444444-4444-4444-8444-444444444444', pg_temp.day(-10), 70) $$,
  '42501',
  'new row violates row-level security policy for table "body_measurements"',
  'cli-b no escribe un peso a nombre de cli-a'
);

select pg_temp.act_as('pro_a');
select results_eq(
  $$ select count(*)::int from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' and type = 'weight' $$,
  $$ values (4) $$,
  'pro-a (vínculo activo) ve los pesos de cli-a'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000021', '44444444-4444-4444-8444-444444444444', pg_temp.day(-10), 70) $$,
  '42501',
  'new row violates row-level security policy for table "body_measurements"',
  'pero pro-a no escribe pesos de su cliente'
);
select results_eq(
  $$ select last_weight_on from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (pg_temp.day(1)) $$,
  'el peso anota en client_activity el día del último peso (lo lee el profesional)'
);

select pg_temp.act_as('pro_b');
select results_eq(
  $$ select count(*)::int from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (0) $$,
  'pro-b (sin vínculo con cli-a) no ve sus pesos'
);

-- 7. Con el vínculo terminado el profesional deja de ver los pesos ------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$,
  'cli-a termina su vínculo con pro-a'
);
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select count(*)::int from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (0) $$,
  'pro-a ya no ve los pesos de cli-a'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select count(*)::int from public.body_measurements where type = 'weight' $$,
  $$ values (4) $$,
  'y cli-a conserva los suyos'
);

select * from finish();
rollback;
