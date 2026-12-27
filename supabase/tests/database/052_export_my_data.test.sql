-- Migración 040 (T9.6, ADR 0091): exportar los datos de la propia cuenta. Que salga todo lo de cada persona y nada de otra, el reparto de las fotos en
-- archivos y cuánto dura.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b (el control). Todo se deshace al final.
begin;

\ir support/harness.psql

select plan(74);

select pg_temp.setup_actors();
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects;

-- Datos: cada tabla tiene alguna fila de cli-a o de pro-a, y casi todas, otra de cli-b o de pro-b. `pg_temp.seed_pair` crea lo mismo para las dos parejas;
-- `p_n` distingue los ids (1 = pareja a, 2 = pareja b).
create function pg_temp.id(p_kind text, p_n integer) returns uuid language sql immutable as $f$
  select (p_kind || '000000-0000-4000-8000-00000000000' || p_n::text)::uuid
$f$;
grant execute on function pg_temp.id(text, integer) to public;
create function pg_temp.seed_pair(p_n integer, p_pro uuid, p_cli uuid) returns void language plpgsql as $f$
declare
  v_plan uuid;
  v_plan_n integer;
begin
  insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g) values (pg_temp.id('a1', p_n), p_pro, 'Alimento ' || p_n, 130, 2.7, 28, 0.3);
  insert into public.food_portions (id, food_id, label, grams) values (pg_temp.id('b1', p_n), pg_temp.id('a1', p_n), 'taza', 150);
  insert into public.exercises (id, owner_id, name, muscle_group) values (pg_temp.id('a2', p_n), p_pro, 'Ejercicio ' || p_n, 'Pierna');
  -- La dieta activa (31), la rutina activa (32), un borrador (33) y una plantilla (34).
  insert into public.plans (id, professional_id, client_id, kind, name, status, published_at) values
    (pg_temp.id('31', p_n), p_pro, p_cli, 'diet', 'Dieta ' || p_n, 'active', now()),
    (pg_temp.id('32', p_n), p_pro, p_cli, 'routine', 'Rutina ' || p_n, 'active', now()),
    (pg_temp.id('33', p_n), p_pro, p_cli, 'diet', 'Borrador secreto ' || p_n, 'draft', null),
    (pg_temp.id('34', p_n), p_pro, null, 'diet', 'Plantilla ' || p_n, 'draft', null);
  for v_plan_n in 31..34 loop
    v_plan := pg_temp.id(v_plan_n::text, p_n);
    insert into public.plan_days (id, plan_id, position) values (pg_temp.id('4' || right(v_plan_n::text, 1), p_n), v_plan, 0);
    if v_plan_n <> 32 then
      insert into public.diet_meals (id, plan_day_id, position, meal_type) values (pg_temp.id('5' || right(v_plan_n::text, 1), p_n), pg_temp.id('4' || right(v_plan_n::text, 1), p_n), 0, 'lunch');
      insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (pg_temp.id('5' || right(v_plan_n::text, 1), p_n), 0, pg_temp.id('a1', p_n), 200);
    end if;
  end loop;
  insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
  values (pg_temp.id('61', p_n), pg_temp.id('42', p_n), 0, pg_temp.id('a2', p_n), 3, 8, 10);
  insert into public.checkin_templates (id, professional_id, name) values (pg_temp.id('a8', p_n), p_pro, 'Cuestionario ' || p_n);
  insert into public.checkin_questions (id, template_id, position, type, label, required, config)
  values (pg_temp.id('a9', p_n), pg_temp.id('a8', p_n), 0, 'scale', '¿Cómo te sientes?', true, '{}');
  insert into public.checkins (id, client_id, professional_id, template_id, due_on) values (pg_temp.id('aa', p_n), p_cli, p_pro, pg_temp.id('a8', p_n), current_date);
  insert into public.access_logs (actor_id, subject_id, action, resource_type, via) values (p_pro, p_cli, 'view_photo', 'progress_photo', 'photo-access');
  insert into public.push_tokens (user_id, expo_token, platform) values
    (p_cli, 'ExponentPushToken[secreto-cli-' || p_n || ']', 'android'), (p_pro, 'ExponentPushToken[secreto-pro-' || p_n || ']', 'android');
  insert into public.notification_preferences (user_id, kind, enabled) values (p_cli, 'plan_published', false), (p_pro, 'client_inactive', false);
  insert into public.reminders (user_id, kind, local_time) values (p_cli, 'weight', '08:00'), (p_pro, 'weight', '08:00');
  insert into public.notifications (user_id, kind, payload, scheduled_for) values
    (p_cli, 'plan_published', jsonb_build_object('plan_id', pg_temp.id('31', p_n)), now()),
    (p_pro, 'client_inactive', jsonb_build_object('client_id', p_cli), now());
  insert into public.deletion_requests (user_id, cancelled_at) values (p_cli, now()), (p_pro, now());

  perform pg_temp.act_as(p_cli::text);
  insert into public.meal_completions (id, client_id, plan_id, meal_id, local_date, status, client_updated_at)
  values (pg_temp.id('b2', p_n), p_cli, pg_temp.id('31', p_n), pg_temp.id('51', p_n), current_date, 'done', now());
  insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, status, client_updated_at)
  values (pg_temp.id('b3', p_n), p_cli, pg_temp.id('32', p_n), pg_temp.id('42', p_n), current_date, now(), 'in_progress', now());
  insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, client_updated_at)
  values (pg_temp.id('b4', p_n), pg_temp.id('b3', p_n), p_cli, pg_temp.id('61', p_n), 1, 10, 60, now());
  insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
  values (pg_temp.id('b5', p_n), p_cli, current_date, 'weight', 70 + p_n, now());
  insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
  values (pg_temp.id('c0', p_n), p_cli, current_date, 'front', p_cli::text || '/' || pg_temp.id('c0', p_n) || '.jpg', 1200, 1600, 1000);
  perform public.submit_checkin(pg_temp.id('aa', p_n), jsonb_build_array(jsonb_build_object('question_id', pg_temp.id('a9', p_n), 'value', 7)), now());
  perform public.record_consent('health_data', true, '1.0');
  perform pg_temp.act_as(p_pro::text);
  perform public.record_consent('analytics', false, '1.0');
  perform pg_temp.act_reset();
end
$f$;
select pg_temp.seed_pair(1, pg_temp.actor('pro_a'), pg_temp.actor('cli_a'));
select pg_temp.seed_pair(2, pg_temp.actor('pro_b'), pg_temp.actor('cli_b'));

-- 1. Estructura y permisos --------------------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(r.rolname || ':' || p.pronamespace::regnamespace || '.' || p.proname, ', ' order by r.rolname, p.proname, p.pronamespace::regnamespace::text), '')
   from pg_proc p cross join (values ('anon'::name), ('authenticated'), ('service_role')) as r (rolname)
   where p.proname in ('request_data_export', 'export_my_data', 'data_export_photos', 'advance_data_export') and has_function_privilege(r.rolname, p.oid, 'execute')),
  'authenticated:private.data_export_photos, authenticated:public.data_export_photos, authenticated:private.export_my_data, authenticated:public.export_my_data, '
  || 'authenticated:private.request_data_export, authenticated:public.request_data_export, '
  || 'service_role:private.advance_data_export, service_role:public.advance_data_export',
  'cada rol ejecuta solo lo suyo: que un archivo existe solo lo dice la función del servidor'
);
select is(
  (select count(*) from pg_proc p where p.proname in ('request_data_export', 'export_my_data', 'data_export_photos', 'advance_data_export')
     and p.proconfig = array['search_path=""'] and p.prosecdef = (p.pronamespace = 'private'::regnamespace)), 8::bigint,
  'las privadas son DEFINER, las públicas INVOKER, y todas con search_path vacío'
);
select pg_temp.act_as('anon');
select throws_ok($$ select * from public.request_data_export() $$, '42501', 'permission denied for function request_data_export', 'sin sesión no se pide');
select throws_ok($$ select public.export_my_data() $$, '42501', 'permission denied for function export_my_data', 'ni se leen datos');
select throws_ok($$ select * from public.data_export_photos(gen_random_uuid()) $$, '42501', 'permission denied for function data_export_photos', 'ni fotos');
select pg_temp.act_reset();
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select * from public.request_data_export() $$, '42501', 'forbidden', 'una sesión sin persona no pide nada');
select throws_ok($$ select public.export_my_data() $$, '42501', 'forbidden', 'ni lee nada');
select pg_temp.act_as('99999999-9999-4999-8999-999999999999');
select throws_ok($$ select * from public.request_data_export() $$, '42501', 'forbidden', 'ni la de una cuenta que ya no existe');
select throws_ok($$ select public.export_my_data() $$, '42501', 'forbidden', 'que tampoco tiene datos');
select pg_temp.act_as('cli_a');
select throws_ok($$ select * from public.advance_data_export(gen_random_uuid(), 0::smallint, null, true) $$, '42501', 'permission denied for function advance_data_export', 'una persona no puede dar por lista su exportación');
select throws_ok($$ insert into public.data_exports (user_id) values ('44444444-4444-4444-8444-444444444444') $$, '42501', 'permission denied for table data_exports', 'ni crear la fila a mano');
select pg_temp.act_reset();

-- 2. Pedirla ------------------------------------------------------------------------------------------------------------------------------------
create temp table ids (who text primary key, id uuid);
grant all on ids to public;
select pg_temp.act_as('cli_a');
insert into ids select 'a', id from public.request_data_export();
select results_eq(
  $$ select user_id, files, expires_at, id = (select id from ids where who = 'a') from public.request_data_export() $$,
  $$ values (pg_temp.actor('cli_a'), 0::smallint, null::timestamptz, true) $$, 'cli-a la pide; pedirla otra vez da la misma, para seguir por donde iba'
);
select is((select count(*) from public.data_exports), 1::bigint, 'y solo hay una');
select pg_temp.act_as('cli_b');
insert into ids select 'b', id from public.request_data_export();
select isnt((select id from ids where who = 'b'), (select id from ids where who = 'a'), 'la de cli-b es otra');
select pg_temp.act_reset();
update public.data_exports set requested_at = now() - interval '24 hours' + interval '1 second' where id = (select id from ids where who = 'b');
select pg_temp.act_as('cli_b');
select is((select id from public.request_data_export()), (select id from ids where who = 'b'), 'a medias vale un día');
select pg_temp.act_reset();
update public.data_exports set requested_at = now() - interval '24 hours' where id = (select id from ids where who = 'b');
select pg_temp.act_as('cli_b');
select isnt((select id from public.request_data_export()), (select id from ids where who = 'b'), 'pasado ese día se empieza otra: aquellos datos ya son viejos');
select is((select count(*) from public.data_exports), 1::bigint, 'y la abandonada no se queda');
update ids set id = (select id from public.data_exports) where who = 'b';
select pg_temp.act_reset();

-- 3. Los datos: todo lo suyo, y nada más --------------------------------------------------------------------------------------------------------------
create temp table exported (who text primary key, data jsonb);
grant all on exported to public;
select pg_temp.act_as('cli_a');
insert into exported values ('cli_a', public.export_my_data());
select pg_temp.act_as('pro_a');
insert into exported values ('pro_a', public.export_my_data());
select pg_temp.act_as('cli_sin_rol');
insert into exported values ('cli_sin_rol', public.export_my_data());
select pg_temp.act_reset();
create function pg_temp.counts(p_who text) returns jsonb language sql as $f$
  select jsonb_object_agg(t.key, jsonb_array_length(t.value)) from exported e, jsonb_each(e.data -> 'tables') t where e.who = p_who
$f$;
select is(
  pg_temp.counts('cli_a'),
  '{"profiles": 1, "consents": 1, "access_logs": 1, "deletion_requests": 1, "data_exports": 1, "push_tokens": 1, "notification_preferences": 1, "reminders": 1,
    "notifications": 1, "client_profiles": 1, "client_links": 1, "client_activity": 1, "meal_completions": 1, "workout_logs": 1, "workout_set_logs": 1,
    "body_measurements": 1, "progress_photos": 1, "checkins": 1, "checkin_answers": 1, "plans": 2, "plan_days": 2, "diet_meals": 1, "diet_meal_items": 1,
    "routine_exercises": 1}'::jsonb,
  'el cliente: su cuenta, su registro, sus check-ins y los dos planes que ha visto (no el borrador)'
);
select is(
  pg_temp.counts('pro_a'),
  '{"profiles": 1, "consents": 1, "access_logs": 0, "deletion_requests": 1, "data_exports": 0, "push_tokens": 1, "notification_preferences": 1, "reminders": 1,
    "notifications": 1, "professional_profiles": 1, "invitations": 1, "client_links": 1, "foods": 1, "food_portions": 1, "exercises": 1, "checkin_templates": 1,
    "checkin_questions": 1, "plans": 1, "plan_days": 1, "diet_meals": 1, "diet_meal_items": 1, "routine_exercises": 0}'::jsonb,
  'el profesional: su cuenta, su biblioteca, su plantilla y su cuestionario'
);
select is(
  pg_temp.counts('cli_sin_rol'),
  '{"profiles": 1, "consents": 0, "access_logs": 0, "deletion_requests": 0, "data_exports": 0, "push_tokens": 0, "notification_preferences": 0, "reminders": 0, "notifications": 0}'::jsonb,
  'quien no ha acabado el alta, solo su cuenta; lo que no tiene sale vacío, no falta'
);
-- La aceptación de T9.6. Si falla: una tabla nueva no sale en ninguna exportación. Añádela a `private.export_my_data` o, si no es de nadie, a esta lista.
select is(
  (select string_agg(c.relname, ', ' order by c.relname) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from exported e where e.data -> 'tables' ? c.relname::text)),
  'app_config', 'todas las tablas de public salen en alguna exportación, menos la configuración'
);
-- Y dentro de cada una, todas las columnas.
create function pg_temp.missing_columns(p_who text) returns text language sql as $f$
  select string_agg(t.key || '.' || a.attname, ', ' order by t.key, a.attname)
  from exported e
  cross join lateral jsonb_each(e.data -> 'tables') t
  join pg_attribute a on a.attrelid = ('public.' || t.key)::regclass and a.attnum > 0 and not a.attisdropped
  where e.who = p_who and jsonb_array_length(t.value) > 0 and not (t.value -> 0 ? a.attname::text)
$f$;
select is(
  pg_temp.missing_columns('cli_a'),
  'notifications.attempts, notifications.claimed_at, notifications.dedupe_key, notifications.error, notifications.expo_ticket_id, notifications.payload, push_tokens.expo_token',
  'al cliente solo le faltan el código de su dispositivo y lo interno de los avisos'
);
select is(
  pg_temp.missing_columns('pro_a'),
  'client_links.checkin_template_id, client_links.checkin_weekday, client_links.client_id, client_links.client_role, client_links.created_at, client_links.ended_by, '
  || 'client_links.invitation_id, client_links.professional_id, invitations.redeemed_by, '
  || 'notifications.attempts, notifications.claimed_at, notifications.dedupe_key, notifications.error, notifications.expo_ticket_id, notifications.payload, push_tokens.expo_token',
  'al profesional, además, lo que diría quiénes son sus clientes'
);
select is(
  (select data #>> '{tables,client_links,0,professional_name}' from exported where who = 'cli_a'), 'Pro A', 'el cliente sabe con quién estuvo vinculado'
);
select is((select data #>> '{tables,access_logs,0,actor_name}' from exported where who = 'cli_a'), 'Pro A', 'y quién ha visto sus fotos');
select is((select data #>> '{tables,client_links,0,status}' from exported where who = 'pro_a'), 'active', 'el profesional, el estado de cada vínculo');
select is(
  (select data -> 'account' ->> 'email' from exported where who = 'cli_a'), (select email::text from auth.users where id = pg_temp.actor('cli_a')), 'sale su correo'
);
select results_eq(
  $$ select data ->> 'version', (data ->> 'generated_at')::timestamptz, data -> 'account' ? 'created_at', data -> 'account' ? 'last_sign_in_at' from exported where who = 'cli_a' $$,
  $$ values ('1', now(), true, true) $$, 'con la fecha en que se hizo'
);
select is(
  (select count(*) from exported e, (values ('ExponentPushToken'), ('Borrador secreto'), ('55555555-5555'), ('22222222-2222'), ('Cli B'), ('Pro B')) as s (secret)
   where e.data::text like '%' || s.secret || '%'), 0::bigint, 'ninguna lleva el código de un dispositivo, un borrador ni nada de la otra pareja'
);
select is(
  (select count(*) from exported e, (values ('44444444-4444'), ('Cli A'), ('Dieta 1'), ('Rutina 1')) as s (secret)
   where e.who = 'pro_a' and e.data::text like '%' || s.secret || '%'), 0::bigint, 'la del profesional no dice nada de su cliente ni de sus planes'
);
select is(
  (select string_agg(p ->> 'name', ', ' order by p ->> 'name') from exported e, jsonb_array_elements(e.data #> '{tables,plans}') p where e.who = 'cli_a'), 'Dieta 1, Rutina 1', 'los planes del cliente son esos dos'
);
update public.plans set status = 'archived' where id = pg_temp.id('32', 1);
select pg_temp.act_as('cli_a');
select is(
  (select string_agg(p ->> 'name', ', ' order by p ->> 'name') from jsonb_array_elements(public.export_my_data() #> '{tables,plans}') p), 'Dieta 1, Rutina 1', 'archivar un plan no lo quita'
);
select is(
  (select count(*) from public.plans), jsonb_array_length(public.export_my_data() #> '{tables,plans}')::bigint, 'son los mismos que ve en la app'
);
select is((select count(*) from generate_series(1, 7) where public.export_my_data() is not null), 7::bigint, 'diez veces por hora');
select throws_ok($$ select public.export_my_data() $$, 'P0001', 'rate_limited', 'y no más');
select pg_temp.act_reset();

-- 4. Archivo a archivo --------------------------------------------------------------------------------------------------------------------------------
create function pg_temp.next_photos(p_who text) returns text language sql as $f$
  select coalesce(string_agg(right(x.photo_id::text, 1), ' '), '-') from public.data_export_photos((select id from ids where who = p_who)) x
$f$;
create function pg_temp.advance(p_who text, p_files integer, p_photo uuid, p_uploaded boolean) returns text language plpgsql as $f$
declare
  v_reply text;
begin
  set local role service_role;
  select x.files || ' ' || (x.expires_at is not null) into v_reply from public.advance_data_export((select id from ids where who = p_who), p_files::smallint, p_photo, p_uploaded) x;
  reset role;
  return v_reply;
end
$f$;
create function pg_temp.photo_id(p_n integer) returns uuid language sql immutable as $f$ select ('d0000000-0000-4000-8000-00000000000' || p_n)::uuid $f$;
grant execute on function pg_temp.next_photos(text), pg_temp.photo_id(integer) to public;
-- Las fotos de cli-a, por el tamaño de su archivo: 10 MiB, 15 MiB (las dos llenan un archivo justo), 1 byte y otra que llega después de pedirla.
delete from public.progress_photos where client_id = pg_temp.actor('cli_a');
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes, created_at)
select pg_temp.photo_id(n), pg_temp.actor('cli_a'), current_date, 'side', pg_temp.actor('cli_a')::text || '/' || pg_temp.photo_id(n) || '.jpg', 1200, 1600, 1,
  now() + case when n = 4 then interval '1 second' else interval '0' end
from generate_series(1, 4) n;
insert into storage.objects (bucket_id, name, metadata)
select 'progress-photos', pg_temp.actor('cli_a')::text || '/' || pg_temp.photo_id(v.n) || '.jpg', jsonb_build_object('size', v.bytes)
from (values (1, 10485760), (2, 15728640), (3, 1), (4, 1)) as v (n, bytes);
-- Un archivo con ese mismo nombre en el otro bucket no cuenta.
insert into storage.objects (bucket_id, name, metadata) values ('exports', pg_temp.actor('cli_a')::text || '/' || pg_temp.photo_id(1) || '.jpg', '{"size": 99999999}');

select pg_temp.act_as('cli_a');
select is(pg_temp.next_photos('a'), '-', 'primero van los datos: todavía no tocan fotos');
select pg_temp.act_reset();
select is(pg_temp.advance('a', 0, null, true), '1 false', 'subidos los datos, no está lista: quedan fotos');
select pg_temp.act_as('cli_a');
select is(pg_temp.next_photos('a'), '1 2', 'las que caben en 25 MiB justos');
select results_eq(
  $$ select storage_path, local_date, pose::text, stored from public.data_export_photos((select id from ids where who = 'a')) limit 1 $$,
  $$ values (pg_temp.actor('cli_a')::text || '/' || pg_temp.photo_id(1) || '.jpg', current_date, 'side', true) $$, 'con dónde está cada una, su día y su pose'
);
select pg_temp.act_as('cli_b');
select is(pg_temp.next_photos('a'), '-', 'otra persona no las ve con el id de la exportación');
select pg_temp.act_as('pro_a');
select is(pg_temp.next_photos('a'), '-', 'ni su profesional');
select pg_temp.act_reset();
update storage.objects set metadata = '{"size": 15728641}' where bucket_id = 'progress-photos' and name like '%' || pg_temp.photo_id(2) || '.jpg';
select pg_temp.act_as('cli_a');
select is(pg_temp.next_photos('a'), '1', 'con un byte más, la segunda pasa al siguiente');
select pg_temp.act_reset();
update storage.objects set metadata = '{"size": 99999999}' where bucket_id = 'progress-photos' and name like '%' || pg_temp.photo_id(1) || '.jpg';
select pg_temp.act_as('cli_a');
select is(pg_temp.next_photos('a'), '1', 'una que no cabe en ninguno va sola: no se queda parada');
select pg_temp.act_reset();
select is(pg_temp.advance('a', 1, pg_temp.photo_id(1), true), '2 false', 'otro archivo');
select is(pg_temp.advance('a', 1, pg_temp.photo_id(3), true), '2 false', 'el mismo desde otro móvil no cuenta dos veces, ni se salta fotos');
select pg_temp.act_as('cli_a');
select is(pg_temp.next_photos('a'), '2 3', 'el siguiente sigue donde se quedó; la que llegó después de pedirla no entra');
select pg_temp.act_reset();
savepoint before_last;
delete from public.progress_photos where id in (pg_temp.photo_id(2), pg_temp.photo_id(3));
select is(pg_temp.advance('a', 2, null, false), '2 true', 'si borra las que quedaban, está lista: no vuelve a las primeras');
rollback to savepoint before_last;
delete from storage.objects where bucket_id = 'progress-photos' and name like '%' || pg_temp.photo_id(2) || '.jpg';
select pg_temp.act_as('cli_a');
select is(
  (select string_agg(right(photo_id::text, 1) || stored, ' ' order by photo_id) from public.data_export_photos((select id from ids where who = 'a'))), '2false 3true', 'dice a cuál ya no le queda archivo'
);
select pg_temp.act_reset();
select is(pg_temp.advance('a', 2, pg_temp.photo_id(2), false), '2 false', 'si a ninguna le quedaba archivo se pasa a las siguientes sin contar uno');
select is((select ready_at is null and storage_path is null and expires_at is null from public.data_exports where id = (select id from ids where who = 'a')), true, 'mientras tanto no se puede descargar');
select is(pg_temp.advance('a', 2, pg_temp.photo_id(3), true), '3 true', 'con la última, está lista');
select results_eq(
  $$ select ready_at, storage_path, expires_at, files from public.data_exports where id = (select id from ids where who = 'a') $$,
  $$ select now(), pg_temp.actor('cli_a')::text || '/' || id || '.zip', now() + interval '24 hours', 3::smallint from ids where who = 'a' $$, 'durante 24 horas'
);
select is(pg_temp.advance('a', 3, pg_temp.photo_id(4), true), '3 true', 'lista, ya no cambia');
select pg_temp.act_as('cli_a');
select is(pg_temp.next_photos('a'), '-', 'ni le quedan fotos');
select is((select count(*) from generate_series(1, 112) n where pg_temp.next_photos('a') || n is not null), 112::bigint, 'ciento veinte veces por hora');
select throws_ok($$ select * from public.data_export_photos(gen_random_uuid()) $$, 'P0001', 'rate_limited', 'y no más');
select results_eq(
  $$ select id = (select id from ids where who = 'a'), files, expires_at from public.request_data_export() $$, $$ values (true, 3::smallint, now() + interval '24 hours') $$, 'pedirla otra vez devuelve la que hay'
);
select pg_temp.act_reset();

-- Sin fotos basta un archivo; con muchas pequeñas, cien por archivo.
delete from public.progress_photos where client_id = pg_temp.actor('cli_b');
select is(pg_temp.advance('b', 0, null, false), '0 false', 'sin haber subido nada no se da por lista');
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
select id, pg_temp.actor('cli_b'), current_date, 'side', pg_temp.actor('cli_b')::text || '/' || id || '.jpg', 1, 1, 1 from (select gen_random_uuid() as id from generate_series(1, 101)) g;
select is(pg_temp.advance('b', 0, null, true), '1 false', 'cli-b tiene 101 fotos diminutas');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.data_export_photos((select id from ids where who = 'b'))), 100::bigint, 'van de cien en cien');
select is(
  (select max(photo_id::text) from public.data_export_photos((select id from ids where who = 'b'))) < (select max(id::text) from public.progress_photos), true, 'y la que falta es la última'
);
select pg_temp.act_reset();
delete from public.progress_photos where client_id = pg_temp.actor('cli_b');
select is(pg_temp.advance('b', 1, null, false), '1 true', 'si las borra mientras tanto, queda lista con sus datos');
select is(pg_temp.advance('a', 0, null, true) is not null and (select count(*) from public.advance_data_export(gen_random_uuid(), 0::smallint, null, true)) = 0, true, 'una exportación que no existe no da error ni crea nada');

-- 5. Caduca ----------------------------------------------------------------------------------------------------------------------------------------------
update public.data_exports set requested_at = now() - interval '2 days', ready_at = now() - interval '24 hours', expires_at = now() where id = (select id from ids where who = 'a');
select pg_temp.act_as('cli_a');
select isnt((select id from public.request_data_export()), (select id from ids where who = 'a'), 'caducada, se hace otra');
select is((select count(*) from public.data_exports), 2::bigint, 'y la vieja queda anotada');
select pg_temp.act_reset();
select throws_ok($$ update public.data_exports set files = -1 $$, '23514', null, 'no hay archivos negativos');

-- 6. Los archivos caducados los borra el barrido (038) ------------------------------------------------------------------------------------------------------
delete from storage.objects;
create temp table e as select id, user_id, user_id::text || '/' || id::text as base from public.data_exports where id in (select id from ids);
insert into storage.objects (bucket_id, name, created_at)
select 'exports', e.base || s.suffix, now() - interval '24 hours' from e, (values ('.zip'), ('-2.zip'), ('-12.zip')) as s (suffix);
select set_eq(
  $$ select name from private.orphan_storage_objects() $$,
  $$ select e.base || s.suffix from e, (values ('.zip'), ('-2.zip'), ('-12.zip')) as s (suffix) where e.user_id = pg_temp.actor('cli_a') $$,
  'todos los de una caducada, y ninguno de una que aún vale'
);
select is(
  (select count(*) from private.orphan_storage_objects(100, now() + interval '24 hours' - interval '1 second') where name like pg_temp.actor('cli_b')::text || '/%'), 0::bigint, 'hasta el último segundo'
);
select is(
  (select count(*) from private.orphan_storage_objects(100, now() + interval '24 hours') where name like pg_temp.actor('cli_b')::text || '/%'), 3::bigint, 'y ni uno más'
);
update storage.objects set name = pg_temp.actor('cli_b')::text || '/' || (select id from ids where who = 'b') || '-x.zip' where name like pg_temp.actor('cli_b')::text || '/%-2.zip';
select is((select count(*) from private.orphan_storage_objects() where name like '%-x.zip'), 1::bigint, 'un nombre que la función no pone sobra');
-- Un id que acaba en doce cifras no se confunde con un número de archivo.
insert into public.data_exports (id, user_id, files, ready_at, storage_path, expires_at)
values ('e0000000-0000-4000-8000-123456789012', pg_temp.actor('pro_a'), 1, now(), pg_temp.actor('pro_a')::text || '/e0000000-0000-4000-8000-123456789012.zip', now() + interval '1 day');
insert into storage.objects (bucket_id, name, created_at) values ('exports', pg_temp.actor('pro_a')::text || '/e0000000-0000-4000-8000-123456789012.zip', now() - interval '25 hours');
select is((select count(*) from private.orphan_storage_objects() where name like '%123456789012.zip'), 0::bigint, 'el suyo está a salvo');
update public.data_exports set ready_at = null, storage_path = null, expires_at = null, requested_at = now() - interval '25 hours' where id = 'e0000000-0000-4000-8000-123456789012';
select is((select count(*) from private.orphan_storage_objects() where name like '%123456789012.zip'), 1::bigint, 'el de una que se quedó a medias hace más de un día, no');

-- 7. Borrar la cuenta ------------------------------------------------------------------------------------------------------------------------------------------
update public.profiles set deleted_at = now() where id = pg_temp.actor('cli_b');
select pg_temp.act_as('cli_b');
select lives_ok($$ select public.export_my_data() $$, 'quien ha pedido borrar su cuenta aún puede llevarse sus datos');
select pg_temp.act_reset();
delete from auth.users where id = pg_temp.actor('cli_b');
select is((select count(*) from public.data_exports where user_id = pg_temp.actor('cli_b')), 0::bigint, 'y al borrarse se va su exportación');

select * from finish();
rollback;
