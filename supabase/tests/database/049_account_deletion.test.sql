-- Migración 037 (T9.4, ADR 0084): pedir el borrado de la cuenta, los 14 días en pausa, cancelarlo y borrarla de verdad.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo se deshace al final. El «ahora»
-- es el `now()` de la transacción; lo que depende del tiempo se prueba con el `p_now` de las funciones privadas.
begin;

\ir support/harness.psql

select plan(98);

select pg_temp.setup_actors();
select set_config('storage.allow_delete_query', 'true', true);

-- Datos: cli-a tiene de pro-a una dieta activa con un alimento propio de pro-a, una rutina archivada con un ejercicio suyo, un borrador, un
-- check-in respondido y otro por responder; pro-a tiene además dos plantillas (una archivada) y una invitación sin usar. pro-b ↔ cli-b son el control.
insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g)
values ('a1000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'Arroz de la casa', 130, 2.7, 28, 0.3);
insert into public.exercises (id, owner_id, name, muscle_group)
values ('a2000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'Sentadilla de la casa', 'Pierna');
insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values
  ('a3000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'diet', 'Dieta', 'active', now()),
  ('a3000000-0000-4000-8000-000000000002', pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'routine', 'Rutina', 'active', now()),
  ('a3000000-0000-4000-8000-000000000003', pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'diet', 'Borrador', 'draft', null),
  ('a3000000-0000-4000-8000-000000000004', pg_temp.actor('pro_a'), null, 'diet', 'Plantilla', 'draft', null),
  ('a3000000-0000-4000-8000-000000000006', pg_temp.actor('pro_a'), null, 'diet', 'Plantilla vieja', 'archived', null),
  ('a3000000-0000-4000-8000-000000000005', pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'diet', 'Dieta de cli-b', 'active', now());
insert into public.plan_days (id, plan_id, position)
values
  ('a4000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', 0),
  ('a4000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-000000000002', 0);
insert into public.diet_meals (id, plan_day_id, position, meal_type)
values ('a5000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 0, 'lunch');
insert into public.diet_meal_items (id, meal_id, position, food_id, quantity_g)
values ('a6000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 0, 'a1000000-0000-4000-8000-000000000001', 200);
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
values ('a7000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000002', 0, 'a2000000-0000-4000-8000-000000000001', 3, 8, 10);
update public.plans set status = 'archived' where id = 'a3000000-0000-4000-8000-000000000002';
insert into public.checkin_templates (id, professional_id, name)
values
  ('a8000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'Semanal'),
  ('a8000000-0000-4000-8000-000000000002', pg_temp.actor('pro_b'), 'Semanal');
insert into public.checkin_questions (id, template_id, position, type, label, required, config)
values ('a9000000-0000-4000-8000-000000000001', 'a8000000-0000-4000-8000-000000000001', 0, 'scale', '¿Cómo te sientes?', true, '{}');
update public.client_links set checkin_template_id = 'a8000000-0000-4000-8000-000000000001', checkin_weekday = 1 where client_id = pg_temp.actor('cli_a');
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
values
  ('aa000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'a8000000-0000-4000-8000-000000000001', current_date - 7),
  ('aa000000-0000-4000-8000-000000000002', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'a8000000-0000-4000-8000-000000000001', current_date),
  ('aa000000-0000-4000-8000-000000000003', pg_temp.actor('cli_b'), pg_temp.actor('pro_b'), 'a8000000-0000-4000-8000-000000000002', current_date);
insert into public.invitations (id, professional_id, code, status, expires_at)
values ('ab000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'DEET0001', 'pending', now() + interval '7 days');

-- Lo que ve quien pregunta de cli-a (con la RLS de su rol): perfil, planes, peso, check-ins y fotos.
create function pg_temp.seen_of_cli_a() returns text language sql stable as $f$
  select concat_ws(' ',
    (select count(*) from public.profiles where id = '44444444-4444-4444-8444-444444444444'),
    (select count(*) from public.client_profiles where user_id = '44444444-4444-4444-8444-444444444444'),
    (select count(*) from public.plans where client_id = '44444444-4444-4444-8444-444444444444'),
    (select count(*) from public.body_measurements where client_id = '44444444-4444-4444-8444-444444444444'),
    (select count(*) from public.checkins where client_id = '44444444-4444-4444-8444-444444444444'),
    (select count(*) from public.progress_photos where client_id = '44444444-4444-4444-8444-444444444444'))
$f$;
grant execute on function pg_temp.seen_of_cli_a() to public;
-- Cuántas filas de `public` (todas las tablas, por su columna de cuenta) quedan de alguien.
create function pg_temp.rows_of(p_user uuid) returns bigint language plpgsql as $f$
declare
  v_total bigint := 0;
  v_rows bigint;
  v_column record;
begin
  for v_column in
    select c.oid::regclass as tab, a.attname as col
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and (a.attname in ('user_id', 'client_id', 'professional_id', 'owner_id', 'subject_id', 'actor_id', 'redeemed_by', 'ended_by')
           or (c.relname = 'profiles' and a.attname = 'id'))
  loop
    execute format('select count(*) from %s where %I = $1', v_column.tab, v_column.col) into v_rows using p_user;
    v_total := v_total + v_rows;
  end loop;
  return v_total;
end
$f$;

select pg_temp.act_as('cli_a');
select public.submit_checkin('aa000000-0000-4000-8000-000000000001', '[{"question_id": "a9000000-0000-4000-8000-000000000001", "value": 7}]', now());
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
values ('ac000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), current_date, 'weight', 70, now());
select public.record_consent('progress_photos', true, '1.0');
insert into storage.objects (bucket_id, name) values ('progress-photos', '44444444-4444-4444-8444-444444444444/ad000000-0000-4000-8000-000000000001.jpg');
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
values ('ad000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), current_date, 'front', '44444444-4444-4444-8444-444444444444/ad000000-0000-4000-8000-000000000001.jpg', 1200, 1600, 1000);
select pg_temp.act_reset();
insert into storage.objects (bucket_id, name) values
  ('exports', '44444444-4444-4444-8444-444444444444/copia.zip'),
  ('progress-photos', '44444444-4444-4444-8444-444444444444-otra/ajena.jpg'),
  ('progress-photos', '55555555-5555-4555-8555-555555555555/ajena.jpg');

-- 1. Estructura y permisos ------------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and not p.prosecdef
     and p.proname in ('request_account_deletion', 'cancel_account_deletion', 'claim_due_deletions', 'account_storage_objects')),
  'account_storage_objects, cancel_account_deletion, claim_due_deletions, request_account_deletion',
  'las cuatro públicas son SECURITY INVOKER'
);
select is(
  (select coalesce(string_agg(r.rolname || ':' || p.pronamespace::regnamespace || '.' || p.proname, ', ' order by r.rolname, p.proname, p.pronamespace::regnamespace::text), '')
   from pg_proc p cross join (values ('anon'::name), ('authenticated'), ('service_role')) as r (rolname)
   where p.proname in ('request_account_deletion', 'cancel_account_deletion', 'claim_due_deletions', 'account_storage_objects',
                       'invoke_delete_account', 'run_delete_account_job', 'release_client_history')
     and has_function_privilege(r.rolname, p.oid, 'execute')),
  'authenticated:private.cancel_account_deletion, authenticated:public.cancel_account_deletion, '
  || 'authenticated:private.request_account_deletion, authenticated:public.request_account_deletion, '
  || 'service_role:private.account_storage_objects, service_role:public.account_storage_objects, '
  || 'service_role:private.claim_due_deletions, service_role:public.claim_due_deletions',
  'cada rol ejecuta solo lo suyo: la persona pide y cancela, la función del servidor reclama y lista'
);

-- 2. Pedirlo ----------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is(pg_temp.seen_of_cli_a(), '1 1 3 1 2 1', 'antes, pro-a ve todo lo de cli-a');
select is((select count(*) from public.get_dashboard()), 1::bigint, 'y sale en su panel');
select pg_temp.act_as('anon');
select throws_ok($$ select public.request_account_deletion() $$, '42501', 'permission denied for function request_account_deletion', 'sin sesión no se pide');
select throws_ok($$ select public.cancel_account_deletion() $$, '42501', 'permission denied for function cancel_account_deletion', 'ni se cancela');

select pg_temp.act_as('cli_a');
select is(public.request_account_deletion(), now() + interval '14 days', 'cli-a lo pide: se borrará en 14 días');
select results_eq(
  $$ select execute_after, cancelled_at is null, completed_at is null, started_at is null from public.deletion_requests $$,
  $$ values (now() + interval '14 days', true, true, true) $$, 'y lee su solicitud'
);
select is((select deleted_at from public.profiles where id = pg_temp.actor('cli_a')), now(), 'su cuenta queda marcada');
select is(pg_temp.seen_of_cli_a(), '1 1 2 1 2 1', 'él sigue viendo todo lo suyo (el borrador nunca lo vio)');
select is((select count(*) from public.client_links where status = 'active'), 1::bigint, 'y su vínculo no termina: puede arrepentirse');
select pg_temp.act_reset();
update public.deletion_requests set execute_after = now() + interval '3 days', requested_at = now() - interval '11 days' where user_id = pg_temp.actor('cli_a');
update public.profiles set deleted_at = now() - interval '11 days' where id = pg_temp.actor('cli_a');
select pg_temp.act_as('cli_a');
select is(public.request_account_deletion(), now() + interval '3 days', 'pedirlo otra vez no alarga el plazo');
select is((select deleted_at from public.profiles where id = pg_temp.actor('cli_a')), now() - interval '11 days', 'ni cambia desde cuándo está marcada');
select is((select count(*) from public.deletion_requests), 1::bigint, 'ni crea otra');

-- 3. En pausa, el profesional no ve al cliente ----------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is(pg_temp.seen_of_cli_a(), '0 0 0 0 0 0', 'pro-a deja de ver al instante todo lo de cli-a');
select is((select count(*) from public.get_dashboard()), 0::bigint, 'desaparece de su panel');
select is(private.is_pro_of(pg_temp.actor('cli_a')), false, 'y ninguna RPC de planes lo da por suyo');
select throws_ok($$ select public.request_photo_access('ad000000-0000-4000-8000-000000000001') $$, '42501', 'forbidden', 'no puede pedir sus fotos');
select throws_ok($$ select public.assign_template('a3000000-0000-4000-8000-000000000004', '44444444-4444-4444-8444-444444444444') $$, '42501', 'not_linked', 'ni asignarle una plantilla');
select throws_ok(
  $$ insert into public.plans (professional_id, client_id, kind, name) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Otra') $$,
  '42501', 'new row violates row-level security policy for table "plans"', 'ni crearle un plan'
);
select is((select count(*) from public.deletion_requests), 0::bigint, 'y no sabe que cli-a lo ha pedido');
select is((select count(*) from public.plans where client_id is null), 2::bigint, 'sus plantillas siguen ahí');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.profiles where id = pg_temp.actor('cli_b')), 1::bigint, 'pro-b sigue viendo a cli-b');

-- 4. Cancelarlo deja todo como estaba ---------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select lives_ok($$ select public.cancel_account_deletion() $$, 'cancelar sin haberlo pedido no es un error');
select pg_temp.act_reset();
select is((select count(*) from public.deletion_requests where cancelled_at is not null), 0::bigint, 'ni toca la solicitud de otro');
select isnt((select deleted_at from public.profiles where id = pg_temp.actor('cli_a')), null, 'ni su cuenta');
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.cancel_account_deletion() $$, 'cli-a lo cancela');
select is((select cancelled_at from public.deletion_requests), now(), 'queda anotado cuándo');
select is((select deleted_at from public.profiles where id = pg_temp.actor('cli_a')), null, 'su cuenta deja de estar marcada');
select lives_ok($$ select public.cancel_account_deletion() $$, 'cancelarlo dos veces (dos móviles) tampoco es un error');
select pg_temp.act_as('pro_a');
select is(pg_temp.seen_of_cli_a(), '1 1 3 1 2 1', 'pro-a vuelve a ver lo mismo que antes');
select is((select count(*) from public.get_dashboard()), 1::bigint, 'también en el panel');
select pg_temp.act_as('cli_a');
select is(public.request_account_deletion(), now() + interval '14 days', 'puede pedirlo otra vez, con sus 14 días enteros');
select is((select count(*) from public.deletion_requests), 2::bigint, 'es una solicitud nueva: la cancelada se conserva');
select public.cancel_account_deletion();

-- 5. Un profesional en pausa ------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_sin_rol');
select is(public.preview_invitation('DEET0001') ->> 'ok', 'true', 'antes, su invitación vale');
select pg_temp.act_as('pro_a');
select is(public.request_account_deletion(), now() + interval '14 days', 'pro-a lo pide');
select is(pg_temp.seen_of_cli_a(), '0 0 0 0 0 0', 'deja de ver los datos de salud de su cliente');
select is((select count(*) from public.get_dashboard()), 0::bigint, 'y su panel queda vacío');
select is(private.is_pro_of(pg_temp.actor('cli_a')), false, 'tampoco puede publicarle nada');
select is((select count(*) from private.my_photo_client_ids()), 0::bigint, 'ni ver sus fotos');
select pg_temp.act_as('cli_a');
select is(pg_temp.seen_of_cli_a(), '1 1 2 1 2 1', 'cli-a no nota nada: su plan sigue');
select is(public.my_professional() -> 'professional' ->> 'full_name', 'Pro A', 'y ve el nombre de su profesional');
select pg_temp.act_as('cli_sin_rol');
select is(public.preview_invitation('DEET0001') ->> 'error', 'invitation_invalid', 'su invitación deja de valer');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.cancel_account_deletion() $$, 'lo cancela');
select is(pg_temp.seen_of_cli_a(), '1 1 3 1 2 1', 'y lo recupera todo');
select pg_temp.act_as('cli_sin_rol');
select is(public.preview_invitation('DEET0001') ->> 'ok', 'true', 'también su invitación');

-- 6. Quien no ha completado el alta, y el límite de intentos -----------------------------------------------------------------------------------
select is(public.request_account_deletion(), now() + interval '14 days', 'sin rol también se puede pedir');
select throws_ok(
  $$ do $d$ begin for i in 1..10 loop perform public.request_account_deletion(); end loop; end $d$ $$,
  'P0001', 'rate_limited', 'el undécimo intento de la hora se rechaza'
);
select lives_ok(
  $$ do $d$ begin for i in 1..9 loop perform public.cancel_account_deletion(); end loop; end $d$ $$,
  'hasta diez, no; y cancelar cuenta en el mismo límite'
);
select throws_ok($$ select public.cancel_account_deletion() $$, 'P0001', 'rate_limited', 'el undécimo, tampoco cancelando');
select pg_temp.act_reset();
select throws_ok($$ select private.request_account_deletion() $$, '42501', 'forbidden', 'sin cuenta no hay nada que borrar');
select throws_ok($$ select private.cancel_account_deletion() $$, '42501', 'forbidden', 'ni que cancelar');

-- 7. Reclamar las que vencen ------------------------------------------------------------------------------------------------------------
delete from public.deletion_requests;
update public.profiles set deleted_at = null where deleted_at is not null;
insert into public.deletion_requests (user_id, requested_at, execute_after, cancelled_at, completed_at) values
  (pg_temp.actor('cli_a'), now() - interval '14 days', now(), null, null),
  (pg_temp.actor('cli_b'), now() - interval '16 days', now() - interval '2 days', null, null),
  (pg_temp.actor('pro_b'), now() - interval '13 days', now() + interval '1 second', null, null),
  (pg_temp.actor('cli_sin_rol'), now() - interval '22 days', now() - interval '8 days', now() - interval '9 days', null),
  (pg_temp.actor('pro_sin_vinculo'), now() - interval '22 days', now() - interval '8 days', null, now() - interval '7 days');
update public.profiles set deleted_at = now() where id in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'), pg_temp.actor('pro_b'));

select pg_temp.act_as('cli_a');
select throws_ok($$ select * from public.claim_due_deletions() $$, '42501', 'permission denied for function claim_due_deletions', 'una persona no las reclama');
select throws_ok($$ select * from public.account_storage_objects('44444444-4444-4444-8444-444444444444') $$, '42501', 'permission denied for function account_storage_objects', 'ni lista archivos');
select pg_temp.act_as('service_role');
select throws_ok($$ select * from public.account_storage_objects('44444444-4444-4444-8444-444444444444') $$, '42501', 'forbidden', 'de una cuenta que nadie ha reclamado no se listan archivos');
select results_eq($$ select user_id from public.claim_due_deletions(1) $$, $$ values ('55555555-5555-4555-8555-555555555555'::uuid) $$, 'primero la que más lleva vencida');
select results_eq($$ select user_id from public.claim_due_deletions() $$, $$ values ('44444444-4444-4444-8444-444444444444'::uuid) $$, 'luego la que vence ahora; no la que aún tiene plazo, la cancelada ni la terminada');
select is_empty($$ select user_id from public.claim_due_deletions() $$, 'reclamadas, no se dan dos veces');
select pg_temp.act_reset();
select is_empty($$ select user_id from private.claim_due_deletions(10, now() + interval '15 minutes' - interval '1 microsecond') where user_id <> pg_temp.actor('pro_b') $$, 'a los 15 minutos menos un instante, tampoco');
update public.deletion_requests set started_at = now() - interval '20 minutes' where user_id = pg_temp.actor('cli_a');
update public.deletion_requests set started_at = null where user_id = pg_temp.actor('pro_b');
select results_eq(
  $$ select user_id from private.claim_due_deletions(1, now() + interval '15 minutes') $$,
  $$ values ('22222222-2222-4222-8222-222222222222'::uuid) $$, 'las que fallaron van detrás de las nuevas'
);
select set_eq(
  $$ select user_id from private.claim_due_deletions(10, now() + interval '15 minutes') $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid), ('55555555-5555-4555-8555-555555555555') $$, 'y a los 15 minutos se pueden repetir'
);
select throws_ok($$ select * from private.claim_due_deletions(0) $$, '22023', 'validation', 'el tope va de 1');
select throws_ok($$ select * from private.claim_due_deletions(101) $$, '22023', 'validation', 'a 100');
select throws_ok($$ select * from private.claim_due_deletions(null) $$, '22023', 'validation', 'y es obligatorio');

select pg_temp.act_as('cli_a');
select throws_ok($$ select public.cancel_account_deletion() $$, 'P0001', 'deletion_started', 'empezado el borrado ya no se cancela');
select isnt((select deleted_at from public.profiles where id = pg_temp.actor('cli_a')), null, 'y la cuenta sigue marcada');
select pg_temp.act_reset();
select throws_ok(
  $$ update public.deletion_requests set cancelled_at = now() where user_id = pg_temp.actor('cli_a') $$,
  '23514', 'new row for relation "deletion_requests" violates check constraint "deletion_requests_started_not_cancelled"', 'ni a mano'
);

-- 8. Sus archivos -----------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('service_role');
select results_eq(
  $$ select bucket_id, name from public.account_storage_objects('44444444-4444-4444-8444-444444444444') $$,
  $$ values ('exports', '44444444-4444-4444-8444-444444444444/copia.zip'),
            ('progress-photos', '44444444-4444-4444-8444-444444444444/ad000000-0000-4000-8000-000000000001.jpg') $$,
  'los de su carpeta en todos los buckets, y ninguno de otra'
);
select is((select count(*) from public.account_storage_objects('44444444-4444-4444-8444-444444444444', 1)), 1::bigint, 'de tantos en tantos');
select throws_ok($$ select * from public.account_storage_objects('44444444-4444-4444-8444-444444444444', 0) $$, '22023', 'validation', 'el tope va de 1');
select throws_ok($$ select * from public.account_storage_objects('44444444-4444-4444-8444-444444444444', 1001) $$, '22023', 'validation', 'a 1000');
select throws_ok($$ select * from public.account_storage_objects(null) $$, '22023', 'validation', 'y la cuenta es obligatoria');
select throws_ok($$ select * from public.account_storage_objects('66666666-6666-4666-8666-666666666666') $$, '42501', 'forbidden', 'la de una solicitud cancelada, no');
select pg_temp.act_reset();

-- 9. El job --------------------------------------------------------------------------------------------------------------------------------------
delete from net.http_request_queue;
select is(private.invoke_delete_account(), false, 'sin los secretos de Vault no llama a nada');
select vault.create_secret('http://kong:8000', 'project_url');
select is(private.invoke_delete_account(), false, 'con solo uno tampoco');
select vault.create_secret('secreto-de-prueba', 'delete_account_secret');
select is(private.invoke_delete_account(now() - interval '7 days'), false, 'sin ninguna vencida no llama: no cuentan la cancelada ni la terminada');
select is((select count(*) from net.http_request_queue), 0::bigint, 'y no se ha encolado ninguna petición');
select lives_ok($$ select private.run_delete_account_job() $$, 'una pasada del job');
select results_eq(
  $$ select url, headers ->> 'x-delete-account-secret', headers ->> 'Content-Type', method::text from net.http_request_queue $$,
  $$ values ('http://kong:8000/functions/v1/delete-account', 'secreto-de-prueba', 'application/json', 'POST') $$,
  'con una vencida llama a la función, con el secreto en su cabecera'
);
select results_eq(
  $$ select last_run_at = now(), last_count, last_failed from private.job_runs where job = 'delete_account' $$,
  $$ values (true, 1, 1) $$, 'deja su latido, y cuenta la que lleva más de un día vencida'
);
create temp table runs_before as select runs from private.job_runs where job = 'delete_account';
select private.run_delete_account_job();
select is((select runs from private.job_runs where job = 'delete_account'), (select runs + 1 from runs_before), 'y lleva la cuenta de las pasadas');
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'delete-account' $$,
  $$ values ('17 * * * *', 'select private.run_delete_account_job()') $$, 'está programado cada hora'
);

-- 10. Los planes de un cliente sobreviven a su profesional ------------------------------------------------------------------------------------
select throws_ok($$ update public.plans set professional_id = pg_temp.actor('pro_b') where id = 'a3000000-0000-4000-8000-000000000001' $$, '42501', 'plan owner, client and kind are immutable', 'un plan no cambia de profesional');
select throws_ok(
  $$ update public.plans set professional_id = null where id = 'a3000000-0000-4000-8000-000000000001' $$,
  '23514', 'new row for relation "plans" violates check constraint "plans_ownerless_is_history"', 'ni se queda sin él estando activo'
);
create temp table item_before as select food_name, quantity_g, kcal, protein_g, carbs_g, fat_g from public.diet_meal_items where id = 'a6000000-0000-4000-8000-000000000001';
select lives_ok($$ delete from auth.users where id = '11111111-1111-4111-8111-111111111111' $$, 'se borra la cuenta de pro-a');
select is(pg_temp.rows_of(pg_temp.actor('pro_a')) - 2, 0::bigint, 'no queda ninguna fila suya, salvo su id (ya sin nadie detrás) en el check-in respondido y su respuesta');
select results_eq(
  $$ select id, status::text, professional_id is null from public.plans where client_id = pg_temp.actor('cli_a') order by id $$,
  $$ values ('a3000000-0000-4000-8000-000000000001'::uuid, 'archived', true), ('a3000000-0000-4000-8000-000000000002', 'archived', true) $$,
  'cli-a conserva los planes que recibió, archivados y sin profesional; el borrador y la plantilla se van'
);
select results_eq(
  $$ select food_name, quantity_g, kcal, protein_g, carbs_g, fat_g from public.diet_meal_items where id = 'a6000000-0000-4000-8000-000000000001' $$,
  $$ select * from item_before $$, 'con sus alimentos y macros, aunque el alimento fuera de pro-a'
);
select is((select exercise_name from public.routine_exercises where id = 'a7000000-0000-4000-8000-000000000001'), 'Sentadilla de la casa', 'y sus ejercicios');
select results_eq(
  $$ select id, status::text from public.checkins where client_id = pg_temp.actor('cli_a') $$,
  $$ values ('aa000000-0000-4000-8000-000000000001'::uuid, 'submitted') $$, 'el check-in que respondió se queda; el que estaba por responder, no'
);
select is((select status::text from public.checkins where client_id = pg_temp.actor('cli_b')), 'pending', 'el de otro profesional sigue esperando');
select pg_temp.act_as('cli_a');
select is(pg_temp.seen_of_cli_a(), '1 1 2 1 1 1', 'cli-a lo sigue leyendo');
select is(public.my_professional(), null, 'y ya no tiene profesional');
select pg_temp.act_reset();

-- 11. Borrar a un cliente no deja nada -----------------------------------------------------------------------------------------------------------
select cmp_ok(pg_temp.rows_of(pg_temp.actor('cli_a')), '>', 8::bigint, 'antes de borrarla, la cuenta de cli-a tiene filas en muchas tablas');
delete from storage.objects where name like '44444444-4444-4444-8444-444444444444/%';
select lives_ok($$ delete from auth.users where id = '44444444-4444-4444-8444-444444444444' $$, 'se borra');
select is(pg_temp.rows_of(pg_temp.actor('cli_a')), 0::bigint, 'y no queda ninguna fila suya en ninguna tabla');
select is(
  (select count(*) from public.plan_days where plan_id::text like 'a3000000%' and plan_id <> 'a3000000-0000-4000-8000-000000000005')
  + (select count(*) from public.checkin_answers), 0::bigint, 'ni de lo que colgaba de ellas'
);
select is((select count(*) from public.plans where client_id = pg_temp.actor('cli_b') and status = 'active'), 1::bigint, 'lo de cli-b sigue igual');

select * from finish();
rollback;
