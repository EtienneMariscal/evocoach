-- T10.5: topes por cuenta (migración 047, ADR 0097). Un número normal de filas entra, el tope también, y una más da `limit_reached`, venga de
-- una en una o de golpe. Lo de otra cuenta no cuenta, y lo que ya hay se sigue pudiendo editar y borrar.
--
-- Actores y fixture común: support/harness.psql (T1.14). Todo se deshace al final de la transacción. Los topes grandes se rellenan de una sola orden.
begin;

\ir support/harness.psql

select plan(72);

select pg_temp.setup_actors();

create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
create function pg_temp.pid(p_kind text, p_n integer) returns uuid language sql immutable as $f$
  select (p_kind || '000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid
$f$;
-- «ok» o el código y el texto del error
create function pg_temp.answer(p_sql text) returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end
$f$;
grant execute on function pg_temp.today(), pg_temp.pid(text, integer), pg_temp.answer(text) to public;

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values
  (pg_temp.pid('a1', 1), pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'diet', 'Dieta', 'active', now()),
  (pg_temp.pid('a1', 2), pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'routine', 'Rutina', 'active', now()),
  (pg_temp.pid('a1', 3), pg_temp.actor('pro_a'), null, 'diet', 'Plantilla', 'draft', null);
insert into public.plan_days (id, plan_id, position)
values (pg_temp.pid('a2', 1), pg_temp.pid('a1', 1), 0), (pg_temp.pid('a2', 2), pg_temp.pid('a1', 2), 0), (pg_temp.pid('a2', 3), pg_temp.pid('a1', 1), 1);
insert into public.diet_meals (id, plan_day_id, position, meal_type) values (pg_temp.pid('a3', 1), pg_temp.pid('a2', 1), 0, 'lunch');
insert into public.checkin_templates (id, professional_id, name) values (pg_temp.pid('a4', 1), pg_temp.actor('pro_a'), 'Semanal');
insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g)
values (pg_temp.pid('a5', 1), pg_temp.actor('pro_a'), 'Arroz', 350, 7, 78, 1), (pg_temp.pid('a5', 2), pg_temp.actor('pro_b'), 'Avena', 370, 13, 60, 7);
insert into public.exercises (id, owner_id, name, muscle_group) select pg_temp.pid('a6', 1), pg_temp.actor('pro_a'), 'Sentadilla', e.muscle_group from public.exercises e limit 1;

-- 1. Lo que se añade a una misma cosa, por la API ----------------------------------------------------------------------------------------------
-- Con `add(n)` se escribe la orden que añade n filas de una vez, como un `insert` de PostgREST con una lista
create temp table caps (name text primary key, who text, cap integer, already integer, add_rows text);
grant select on caps to public;
insert into caps values
  ('foods', 'pro_a', 5000, 1, $$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) select (select auth.uid()), 'A' || g, 100, 1, 1, 1 from generate_series(1, %s) g $$),
  ('exercises', 'pro_a', 2000, 1, $$ insert into public.exercises (owner_id, name, muscle_group) select (select auth.uid()), 'E' || g, e.muscle_group from generate_series(1, %s) g, (select muscle_group from public.exercises limit 1) e $$),
  ('food_portions', 'pro_a', 50, 0, $$ insert into public.food_portions (food_id, label, grams) select pg_temp.pid('a5', 1), 'P' || gen_random_uuid(), 10 from generate_series(1, %s) g $$),
  ('plan_days', 'pro_a', 120, 0, $$ insert into public.plan_days (plan_id, position) select pg_temp.pid('a1', 3), (select count(*) from public.plan_days where plan_id = pg_temp.pid('a1', 3)) + g from generate_series(1, %s) g $$),
  ('diet_meals', 'pro_a', 20, 0, $$ insert into public.diet_meals (plan_day_id, position, meal_type) select pg_temp.pid('a2', 3), g, 'lunch' from generate_series(1, %s) g $$),
  ('diet_meal_items', 'pro_a', 60, 0, $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) select pg_temp.pid('a3', 1), g, pg_temp.pid('a5', 1), 10 from generate_series(1, %s) g $$),
  ('routine_exercises', 'pro_a', 60, 0, $$ insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max) select pg_temp.pid('a2', 2), g, pg_temp.pid('a6', 1), 3, 8, 10 from generate_series(1, %s) g $$),
  ('checkin_templates', 'pro_a', 200, 1, $$ insert into public.checkin_templates (professional_id, name) select (select auth.uid()), 'C' || g from generate_series(1, %s) g $$),
  ('checkin_questions', 'pro_a', 300, 0, $$ insert into public.checkin_questions (template_id, position, type, label, required, config) select pg_temp.pid('a4', 1), g, 'text', 'Q' || g, false, '{}' from generate_series(1, %s) g $$),
  ('reminders', 'cli_a', 20, 0, $$ insert into public.reminders (user_id, kind, local_time) select (select auth.uid()), 'weight', time '08:00' from generate_series(1, %s) g $$),
  ('workout_logs', 'cli_a', 20, 0, $$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) select gen_random_uuid(), (select auth.uid()), pg_temp.pid('a1', 2), pg_temp.pid('a2', 2), pg_temp.today(), now() from generate_series(1, %s) g $$),
  ('progress_photos', 'cli_a', 30, 0, $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes) select i.id, (select auth.uid()), pg_temp.today(), 'front', (select auth.uid()) || '/' || i.id || '.jpg', 1200, 1600, 1000 from (select gen_random_uuid() as id from generate_series(1, %s)) i $$);

create temp table tried (name text, step text, answer text);
grant all on tried to public;
create function pg_temp.try_all() returns void language plpgsql as $f$
declare c record;
begin
  for c in select * from caps loop
    perform pg_temp.act_as(c.who);
    insert into tried values (c.name, 'de golpe', pg_temp.answer(format(c.add_rows, c.cap - c.already + 1)));
    insert into tried values (c.name, 'hasta el tope', pg_temp.answer(format(c.add_rows, c.cap - c.already)));
    insert into tried values (c.name, 'una más', pg_temp.answer(format(c.add_rows, 1)));
  end loop;
  perform pg_temp.act_reset();
end;
$f$;
select pg_temp.try_all();

select is((select answer from tried where name = c.name and step = 'hasta el tope'), 'ok', c.name || ': entran las ' || c.cap || ' del tope') from caps c order by c.name;
select is((select answer from tried where name = c.name and step = 'una más'), 'P0001 limit_reached', c.name || ': y ni una más') from caps c order by c.name;
select is((select answer from tried where name = c.name and step = 'de golpe'), 'P0001 limit_reached', c.name || ': tampoco de golpe') from caps c order by c.name;

-- 2. Cada uno con lo suyo --------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select is(pg_temp.answer($$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values ((select auth.uid()), 'Otro', 100, 1, 1, 1) $$), 'ok', 'el tope de pro-a no es el de pro-b');
select pg_temp.act_as('pro_a');
select is(pg_temp.answer($$ update public.foods set name = 'Arroz largo' where id = pg_temp.pid('a5', 1) $$), 'ok', 'con el tope alcanzado se edita');
select is(pg_temp.answer($$ delete from public.checkin_questions where false $$), '42501 permission denied for table checkin_questions', 'y lo que no se podía borrar sigue sin poderse');
select is(pg_temp.answer($$ delete from public.diet_meals where plan_day_id = pg_temp.pid('a2', 3) and position = 1 $$), 'ok', 'se borra una comida');
select is(pg_temp.answer($$ insert into public.diet_meals (plan_day_id, position, meal_type) values (pg_temp.pid('a2', 3), 99, 'lunch') $$), 'ok', 'y deja sitio para otra');
select is(pg_temp.answer($$ insert into public.diet_meals (plan_day_id, position, meal_type) values (pg_temp.pid('a2', 1), 5, 'lunch') $$), 'ok', 'el otro día tiene su propio tope');
select pg_temp.act_as('cli_a');
select is(
  pg_temp.answer($$ select public.upsert_workout_log(p_id => gen_random_uuid(), p_plan_day_id => pg_temp.pid('a2', 2), p_local_date => pg_temp.today(), p_started_at => now(), p_finished_at => null, p_status => 'in_progress', p_notes => null, p_client_updated_at => now()) $$),
  'P0001 limit_reached', 'el entreno 21 de un día tampoco entra por la RPC de la app, y dice por qué'
);
select is(pg_temp.answer($$ insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at) values (gen_random_uuid(), (select auth.uid()), pg_temp.pid('a1', 2), pg_temp.pid('a2', 2), pg_temp.today() - 1, now()) $$), 'ok', 'el de otro día, sí');
-- Las fotos, además, tienen un tope en total: aquí, repartidas por días
select pg_temp.act_as('cli_b');
create function pg_temp.photos(p_n integer, p_from integer) returns text language sql as $f$
  select pg_temp.answer(format($q$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
    select i.id, (select auth.uid()), pg_temp.today() - (%s + i.n / 20), 'front', (select auth.uid()) || '/' || i.id || '.jpg', 1200, 1600, 1000
    from (select gen_random_uuid() as id, n from generate_series(1, %s) n) i $q$, p_from, p_n))
$f$;
select is(pg_temp.photos(3001, 1000), 'P0001 limit_reached', 'más de 3000 fotos de un cliente, no, aunque sean de días distintos');
select is(pg_temp.photos(3000, 1000), 'ok', '3000 justas, sí');
select is(pg_temp.photos(1, 5), 'P0001 limit_reached', 'y ni una más');
select pg_temp.act_reset();
select is(
  pg_temp.answer($$ insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref) select null, 'Catálogo ' || g, 100, 1, 1, 1, 'off', 'x' || g from generate_series(1, 5001) g $$),
  'ok', 'el catálogo, que no es de nadie, no tiene tope'
);

-- 3. Planes: en total y por hora ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.add_plans(p_n integer) returns text language sql as $f$
  select pg_temp.answer(format($q$ insert into public.plans (professional_id, kind, name) select (select auth.uid()), 'diet', 'P' || g from generate_series(1, %s) g $q$, p_n))
$f$;
grant execute on function pg_temp.add_plans(integer) to public;
select pg_temp.act_as('pro_a');
select is(pg_temp.add_plans(9998), 'P0001 limit_reached', 'más de 10 000 planes de un profesional, no');
select is(pg_temp.add_plans(9997), 'ok', '10 000 justos (con los tres que ya tenía), sí');
select is(pg_temp.answer($$ select public.save_as_template(pg_temp.pid('a1', 1), 'Una más') $$), 'P0001 limit_reached', 'y las copias también cuentan');
select pg_temp.act_as('pro_b');
select is((select count(*) from generate_series(1, 300) where pg_temp.add_plans(1) = 'ok'), 300::bigint, '300 planes en una hora, de uno en uno, entran');
select is(pg_temp.add_plans(1), 'P0001 rate_limited', 'el siguiente espera a la hora que viene');
select is(pg_temp.answer(format($$ select public.assign_template(%L, %L, null) $$, (select id from public.plans order by id limit 1), pg_temp.actor('cli_b'))), 'P0001 rate_limited', 'asignar una plantilla cuenta como los demás');
select pg_temp.act_reset();
select is(pg_temp.answer($$ insert into public.plans (professional_id, kind, name) values (pg_temp.actor('pro_b'), 'diet', 'Del servidor') $$), 'ok', 'sin sesión no se cuenta por hora');
select is((select window_start from private.rate_limits where user_id = pg_temp.actor('pro_b') and action = 'new_plan'), date_bin(interval '1 hour', now(), timestamptz '2000-01-01 00:00+00'), 'la cuenta es de esta hora');
update private.rate_limits set window_start = window_start - interval '1 hour' where user_id = pg_temp.actor('pro_b') and action = 'new_plan';
select pg_temp.act_as('pro_b');
select is(pg_temp.add_plans(1), 'ok', 'y a la hora siguiente se vuelve a poder');

-- 4. Los archivos de las fotos --------------------------------------------------------------------------------------------------------------------------
create function pg_temp.upload(p_n integer) returns text language sql as $f$
  select pg_temp.answer(format($q$ insert into storage.objects (bucket_id, name) values ('progress-photos', '%s/%s.jpg') $q$, (select auth.uid()), pg_temp.pid('b1', p_n)))
$f$;
grant execute on function pg_temp.upload(integer) to public;
select pg_temp.act_as('cli_a');
select is((select count(*) from generate_series(1, 60) g where pg_temp.upload(g) = 'ok'), 60::bigint, '60 archivos en un día entran');
select matches(pg_temp.upload(61), '^42501 .*row-level security', 'el 61, no');
select pg_temp.act_reset();
update storage.objects set created_at = now() - interval '25 hours' where bucket_id = 'progress-photos' and name = pg_temp.actor('cli_a') || '/' || pg_temp.pid('b1', 1) || '.jpg';
select pg_temp.act_as('cli_a');
select is(pg_temp.upload(61), 'ok', 'cuando pasa un día desde el primero, hay sitio');

select pg_temp.act_reset();
insert into storage.objects (bucket_id, name) select 'exports', pg_temp.actor('cli_b') || '/' || pg_temp.pid('b3', g) || '.zip' from generate_series(1, 60) g;
select pg_temp.act_as('cli_b');
select is(pg_temp.upload(1), 'ok', 'ni los de cli-a ni las copias de sus datos le quitan sitio a cli-b');
select pg_temp.act_reset();
insert into storage.objects (bucket_id, name, created_at)
select 'progress-photos', pg_temp.actor('cli_b') || '/' || pg_temp.pid('b2', g) || '.jpg', now() - interval '30 days' from generate_series(1, 3298) g;
select pg_temp.act_as('cli_b');
select is(pg_temp.upload(2), 'ok', 'el archivo 3300 entra');
select matches(pg_temp.upload(3), '^42501 .*row-level security', 'el 3301, no, aunque hoy solo lleve dos');
select pg_temp.act_reset();
update storage.objects set created_at = now() - interval '25 hours' where bucket_id = 'progress-photos' and name like pg_temp.actor('cli_a') || '/%';
select pg_temp.act_as('cli_a');
select is(pg_temp.upload(62), 'ok', 'ni los de cli-b a cli-a');
select pg_temp.act_as('cli_b');
select matches(pg_temp.answer(format($$ insert into storage.objects (bucket_id, name) values ('exports', '%s/x.zip') $$, pg_temp.actor('cli_b'))), '^42501 .*row-level security', 'el tope no abre la carpeta de las copias, que sigue cerrada');

-- 5. Los móviles de cada uno: se quedan los 10 más recientes -------------------------------------------------------------------------------------------
create function pg_temp.register(p_n integer) returns uuid language sql as $f$
  select public.register_push_token('ExponentPushToken[' || lpad(p_n::text, 22, 'x') || ']', 'android', 'Móvil ' || p_n)
$f$;
grant execute on function pg_temp.register(integer) to public;
select pg_temp.act_reset();
-- cli-b tiene 11: dos activos muy antiguos, uno revocado hace poco y ocho activos recientes
alter table public.push_tokens disable trigger push_tokens_keep_latest;
alter table public.push_tokens disable trigger push_tokens_protect;
insert into public.push_tokens (user_id, expo_token, platform, device_label, last_seen_at, revoked_at)
select pg_temp.actor('cli_b'), 'ExponentPushToken[' || lpad(g::text, 22, 'x') || ']', 'android', 'Móvil ' || g,
  case when g <= 2 then now() - interval '1 year' + g * interval '1 day' when g = 3 then now() else now() - interval '1 hour' * g end,
  case when g = 3 then now() end
from generate_series(1, 11) g;
alter table public.push_tokens enable trigger push_tokens_protect;
alter table public.push_tokens enable trigger push_tokens_keep_latest;
select pg_temp.act_as('pro_a');
select lives_ok($$ select pg_temp.register(100) $$, 'pro-a registra el suyo');
select pg_temp.act_reset();
select is((select count(*) from public.push_tokens where user_id = pg_temp.actor('cli_b')), 11::bigint, 'y no toca los de cli-b');
select pg_temp.act_as('cli_b');
select lives_ok($$ select pg_temp.register(12) $$, 'cli-b registra uno más: no falla');
select pg_temp.act_reset();
select is(
  (select string_agg(device_label, ', ' order by substring(device_label from '[0-9]+')::integer) from public.push_tokens where user_id = pg_temp.actor('cli_b')),
  'Móvil 2, Móvil 4, Móvil 5, Móvil 6, Móvil 7, Móvil 8, Móvil 9, Móvil 10, Móvil 11, Móvil 12',
  'se quedan los 10 que valen: se va antes el revocado, y después el activo más antiguo'
);

insert into public.push_tokens (user_id, expo_token, platform)
select u.id, 'ExponentPushToken[' || lpad(u.n || 'z' || g, 22, 'y') || ']', 'android'
from (values (1, pg_temp.actor('pro_b')), (2, pg_temp.actor('cli_a'))) u (n, id), generate_series(1, 6) g;
select is((select count(*) from public.push_tokens where user_id in (pg_temp.actor('pro_b'), pg_temp.actor('cli_a'))), 12::bigint, 'si una orden trae los de dos personas, cada una cuenta los suyos');

-- 6. Las funciones de apoyo -------------------------------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('enforce_row_limit', 'limit_new_plans', 'keep_latest_push_tokens', 'has_photo_storage_left')
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  'has_photo_storage_left', 'la API solo ejecuta la que necesita la política de Storage'
);
select is(
  (select count(*) from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('enforce_row_limit', 'limit_new_plans', 'keep_latest_push_tokens', 'has_photo_storage_left')
     and p.prosecdef and p.proconfig = array['search_path=""']),
  4::bigint, 'y las cuatro fijan su search_path'
);

select * from finish();
rollback;
