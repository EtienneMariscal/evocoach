-- T5.7: registrar las medidas del cliente, con las MISMAS consultas que hace la app (`bodyMeasurementsRepository`).
--
-- La 026 comprueba el peso; esta, las medidas (`waist`, `hip`, `chest`, `arm`, `thigh`, `body_fat_pct`) de la misma tabla
-- `body_measurements` (ADR 0053). `measurementHistory` es un `select` de UN tipo ordenado por día; `saveMeasurement` busca la fila de
-- ese tipo y día y hace un upsert POR ID (`on conflict (id) do update set` con TODAS las columnas, que es lo que genera PostgREST
-- con `onConflict: 'id'`). Lo que añade esta prueba a la 026: que un día admite UNA medida por TIPO (los tipos conviven), que el
-- RANGO es el de cada tipo (`body_measurements_value_range`: los dos extremos valen y un paso por fuera no, de los seis), que el
-- tipo de una fila no se puede cambiar, que una medida que no es el peso no mueve `last_weight_on` y quién ve y quién escribe.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo lo demás lo crea la
-- prueba y se deshace al final de la transacción.
begin;

\ir support/harness.psql

select plan(58);

select pg_temp.setup_actors();

-- El día UTC de hoy (la base rechaza un `local_date` más de un día por delante del día UTC) movido `p_offset` días.
create function pg_temp.day(p_offset int) returns date language sql stable as $f$ select (now() at time zone 'utc')::date + p_offset $f$;
grant execute on function pg_temp.day(int) to public;

-- Lo que hace `saveMeasurement` (segundo paso): un upsert por id con las seis columnas, igual que PostgREST. Corre con los permisos
-- de quien llama, así que se aplican la RLS y los triggers de verdad.
create function pg_temp.save(p_id uuid, p_client uuid, p_type public.measure_type, p_date date, p_value numeric)
returns void
language sql
as $f$
  insert into public.body_measurements as bm (id, client_id, local_date, type, value, client_updated_at)
  values (p_id, p_client, p_date, p_type, p_value, now())
  on conflict (id) do update set
    id = excluded.id,
    client_id = excluded.client_id,
    local_date = excluded.local_date,
    type = excluded.type,
    value = excluded.value,
    client_updated_at = excluded.client_updated_at
$f$;
grant execute on function pg_temp.save(uuid, uuid, public.measure_type, date, numeric) to public;

-- Lo que hace `saveMeasurement` (primer paso): la fila de ESE cliente, tipo y día.
create function pg_temp.lookup(p_client uuid, p_type public.measure_type, p_date date) returns text
language sql
stable
as $f$
  select id::text from public.body_measurements where client_id = p_client and type = p_type and local_date = p_date
$f$;
grant execute on function pg_temp.lookup(uuid, public.measure_type, date) to public;

-- 1. Cada tipo guarda su primera medida del día, y conviven ------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(
  pg_temp.lookup('44444444-4444-4444-8444-444444444444', 'waist', pg_temp.day(0)),
  null,
  'cli-a no tiene cintura hoy: la búsqueda no encuentra fila'
);
select lives_ok(
  format($q$ select pg_temp.save(%L, '44444444-4444-4444-8444-444444444444', %L, pg_temp.day(0), %s) $q$, v.id, v.type, v.value),
  format('cli-a guarda su %s de hoy (upsert por id, fila nueva)', v.type)
)
from (values
  ('0193c3a4-0000-7000-8000-000000000101', 'waist', 81.5),
  ('0193c3a4-0000-7000-8000-000000000102', 'hip', 95),
  ('0193c3a4-0000-7000-8000-000000000103', 'chest', 100.25),
  ('0193c3a4-0000-7000-8000-000000000104', 'arm', 32),
  ('0193c3a4-0000-7000-8000-000000000105', 'thigh', 55.5),
  ('0193c3a4-0000-7000-8000-000000000106', 'body_fat_pct', 18.5)
) as v(id, type, value);
select results_eq(
  $$ select bm.type::text, bm.value from public.body_measurements bm where bm.local_date = pg_temp.day(0) order by bm.type $$,
  $$ values
    ('waist'::text, 81.50::numeric),
    ('hip'::text, 95.00::numeric),
    ('chest'::text, 100.25::numeric),
    ('arm'::text, 32.00::numeric),
    ('thigh'::text, 55.50::numeric),
    ('body_fat_pct'::text, 18.50::numeric) $$,
  'hoy hay UNA fila por tipo, cada una con su valor a dos decimales'
);
select is(
  pg_temp.lookup('44444444-4444-4444-8444-444444444444', 'waist', pg_temp.day(0)),
  '0193c3a4-0000-7000-8000-000000000101',
  'ahora la búsqueda encuentra la cintura de hoy: es el id que se reutiliza para corregir'
);

-- 2. Un valor por TIPO y día: corregir y reintentar ----------------------------------------------------------------------------
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000101', '44444444-4444-4444-8444-444444444444', 'waist', pg_temp.day(0), 81.0) $$,
  'corregir la cintura de hoy con el id de su fila actualiza la fila'
);
select results_eq(
  $$ select count(*)::int, max(value) from public.body_measurements where type = 'waist' and local_date = pg_temp.day(0) $$,
  $$ values (1, 81.00::numeric) $$,
  'sigue habiendo UNA cintura por día y vale la corregida'
);
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000101', '44444444-4444-4444-8444-444444444444', 'waist', pg_temp.day(0), 81.0) $$,
  'repetir la misma escritura (un reintento tras perder la respuesta) no falla'
);
select results_eq(
  $$ select count(*)::int from public.body_measurements where type = 'waist' and local_date = pg_temp.day(0) $$,
  $$ values (1) $$,
  'y no duplica la medida'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-0000000000ff', '44444444-4444-4444-8444-444444444444', 'waist', pg_temp.day(0), 80) $$,
  '23505',
  null,
  'otro id para la misma cintura del mismo día (otro dispositivo que no encontró la fila) choca con la clave natural (la app lo traduce a «conflict»)'
);

-- 3. Por qué se busca antes, se escribe por id y el tipo no se cambia ----------------------------------------------------------
select throws_ok(
  $$ insert into public.body_measurements as bm (id, client_id, local_date, type, value, client_updated_at)
     values ('0193c3a4-0000-7000-8000-0000000000fe', '44444444-4444-4444-8444-444444444444', pg_temp.day(0), 'waist', 80, now())
     on conflict (client_id, local_date, type) do update set
       id = excluded.id, client_id = excluded.client_id, local_date = excluded.local_date, type = excluded.type,
       value = excluded.value, client_updated_at = excluded.client_updated_at $$,
  '42501',
  'measurement key is immutable',
  'un upsert por la clave natural intentaría cambiar el id de la fila y el trigger lo rechaza: por eso la app escribe por id'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000101', '44444444-4444-4444-8444-444444444444', 'hip', pg_temp.day(0), 81) $$,
  '42501',
  'measurement key is immutable',
  'ni se puede cambiar el TIPO de una fila con su id (la cintura no pasa a cadera): el tipo es parte de la clave'
);
select results_eq(
  $$ select id::text, type::text, value from public.body_measurements where id = '0193c3a4-0000-7000-8000-000000000101' $$,
  $$ values ('0193c3a4-0000-7000-8000-000000000101'::text, 'waist'::text, 81.00::numeric) $$,
  'y la fila original sigue intacta tras los rechazos'
);

-- 4. El rango de CADA tipo (la base manda) ---------------------------------------------------------------------------------------
select lives_ok(
  format($q$ select pg_temp.save(gen_random_uuid(), '44444444-4444-4444-8444-444444444444', %L, pg_temp.day(-5), %s) $q$, v.type, v.min),
  format('%s: el extremo inferior (%s) se admite', v.type, v.min)
)
from (values ('waist', 20), ('hip', 20), ('chest', 20), ('arm', 5), ('thigh', 10), ('body_fat_pct', 1)) as v(type, min);
select lives_ok(
  format($q$ select pg_temp.save(gen_random_uuid(), '44444444-4444-4444-8444-444444444444', %L, pg_temp.day(-6), %s) $q$, v.type, v.max),
  format('%s: el extremo superior (%s) se admite', v.type, v.max)
)
from (values ('waist', 300), ('hip', 300), ('chest', 300), ('arm', 100), ('thigh', 150), ('body_fat_pct', 75)) as v(type, max);
select throws_ok(
  format($q$ select pg_temp.save(gen_random_uuid(), '44444444-4444-4444-8444-444444444444', %L, pg_temp.day(-7), %s) $q$, v.type, v.below),
  '23514',
  null,
  format('%s: %s se rechaza, un paso por debajo (la app lo traduce a «validation»)', v.type, v.below)
)
from (values ('waist', 19.99), ('hip', 19.99), ('chest', 19.99), ('arm', 4.99), ('thigh', 9.99), ('body_fat_pct', 0.99)) as v(type, below);
select throws_ok(
  format($q$ select pg_temp.save(gen_random_uuid(), '44444444-4444-4444-8444-444444444444', %L, pg_temp.day(-8), %s) $q$, v.type, v.above),
  '23514',
  null,
  format('%s: %s se rechaza, un paso por encima', v.type, v.above)
)
from (values ('waist', 300.01), ('hip', 300.01), ('chest', 300.01), ('arm', 100.01), ('thigh', 150.01), ('body_fat_pct', 75.01)) as v(type, above);
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000201', '44444444-4444-4444-8444-444444444444', 'arm', pg_temp.day(-9), 4.995) $$,
  'el rango se mira con el valor ya redondeado a centésimas: 4,995 de brazo se guarda como 5,00'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000202', '44444444-4444-4444-8444-444444444444', 'arm', pg_temp.day(-10), 4.994) $$,
  '23514',
  null,
  'y 4,994 se redondea a 4,99 y se rechaza'
);

-- 5. El día (como en el peso) --------------------------------------------------------------------------------------------------
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000301', '44444444-4444-4444-8444-444444444444', 'waist', pg_temp.day(1), 80) $$,
  'mañana en UTC se admite (alguien en una zona por delante de UTC ya está en ese día)'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000302', '44444444-4444-4444-8444-444444444444', 'waist', pg_temp.day(2), 80) $$,
  '23514',
  'log date is in the future',
  'pasado mañana se rechaza'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000303', '44444444-4444-4444-8444-444444444444', 'waist', date '1999-12-31', 80) $$,
  '23514',
  null,
  'antes del 1-1-2000 se rechaza'
);

-- 6. El peso y las medidas son de la misma tabla pero cada uno va por su lado --------------------------------------------------
select lives_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000401', '44444444-4444-4444-8444-444444444444', 'weight', pg_temp.day(0), 72.5) $$,
  'el peso del mismo día que la cintura convive con ella (otro tipo)'
);

-- 7. El historial de UN tipo como lo pide la app ----------------------------------------------------------------------------------
select results_eq(
  $$ select local_date, value
     from public.body_measurements
     where client_id = '44444444-4444-4444-8444-444444444444' and type = 'waist'
     order by local_date desc limit 400 $$,
  $$ values
    (pg_temp.day(1), 80.00::numeric),
    (pg_temp.day(0), 81.00::numeric),
    (pg_temp.day(-5), 20.00::numeric),
    (pg_temp.day(-6), 300.00::numeric) $$,
  'la cintura sale del día más reciente al más antiguo, sin el peso ni los otros tipos'
);
select results_eq(
  $$ select local_date, value
     from public.body_measurements
     where client_id = '44444444-4444-4444-8444-444444444444' and type = 'body_fat_pct'
     order by local_date desc limit 400 $$,
  $$ values
    (pg_temp.day(0), 18.50::numeric),
    (pg_temp.day(-5), 1.00::numeric),
    (pg_temp.day(-6), 75.00::numeric) $$,
  'el historial de la grasa solo trae la grasa'
);

-- 8. Quién ve y quién escribe las medidas ----------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select results_eq(
  $$ select count(*)::int from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (0) $$,
  'cli-b no ve las medidas de cli-a'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000501', '44444444-4444-4444-8444-444444444444', 'hip', pg_temp.day(-20), 95) $$,
  '42501',
  'new row violates row-level security policy for table "body_measurements"',
  'cli-b no escribe una medida a nombre de cli-a'
);

select pg_temp.act_as('pro_a');
select results_eq(
  $$ select count(*)::int from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' and type <> 'weight' $$,
  $$ values (20) $$,
  'pro-a (vínculo activo) ve las medidas de cli-a'
);
select throws_ok(
  $$ select pg_temp.save('0193c3a4-0000-7000-8000-000000000502', '44444444-4444-4444-8444-444444444444', 'hip', pg_temp.day(-20), 95) $$,
  '42501',
  'new row violates row-level security policy for table "body_measurements"',
  'pero pro-a no escribe medidas de su cliente'
);
select results_eq(
  $$ select last_weight_on, last_activity_at is not null from public.client_activity where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (pg_temp.day(0), true) $$,
  'el peso anota el día del último peso en client_activity; las medidas, solo la actividad (la cintura de mañana no mueve last_weight_on)'
);

select pg_temp.act_as('pro_b');
select results_eq(
  $$ select count(*)::int from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (0) $$,
  'pro-b (sin vínculo con cli-a) no ve sus medidas'
);

-- 9. Con el vínculo terminado el profesional deja de ver las medidas ------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$,
  'cli-a termina su vínculo con pro-a'
);
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select count(*)::int from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444' $$,
  $$ values (0) $$,
  'pro-a ya no ve las medidas de cli-a'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select count(*)::int from public.body_measurements where type <> 'weight' $$,
  $$ values (20) $$,
  'y cli-a conserva las suyas'
);

select * from finish();
rollback;
