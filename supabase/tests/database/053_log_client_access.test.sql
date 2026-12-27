-- Migración 041 (T9.7, ADR 0092): anotar que el profesional abre los datos de un cliente, y que el cliente lo lea.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b (el control). Todo se deshace al final.
begin;

\ir support/harness.psql

select plan(39);

select pg_temp.setup_actors();
-- Un check-in de cada pareja, y otro de cli-a con un profesional anterior.
insert into public.checkin_templates (id, professional_id, name) values
  ('a8000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'Semanal'),
  ('a8000000-0000-4000-8000-000000000002', pg_temp.actor('pro_b'), 'Semanal');
insert into public.checkins (id, client_id, professional_id, template_id, due_on) values
  ('aa000000-0000-4000-8000-000000000001', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'a8000000-0000-4000-8000-000000000001', current_date),
  ('aa000000-0000-4000-8000-000000000002', pg_temp.actor('cli_b'), pg_temp.actor('pro_b'), 'a8000000-0000-4000-8000-000000000002', current_date),
  ('aa000000-0000-4000-8000-000000000003', pg_temp.actor('cli_a'), pg_temp.actor('pro_a'), 'a8000000-0000-4000-8000-000000000001', current_date - 7);
-- El del profesional anterior se creó con aquel vínculo activo: hoy el trigger no lo dejaría.
alter table public.checkins disable trigger user;
insert into public.checkins (id, client_id, professional_id, template_id, due_on) values
  ('aa000000-0000-4000-8000-000000000004', pg_temp.actor('cli_a'), pg_temp.actor('pro_b'), 'a8000000-0000-4000-8000-000000000002', current_date - 90);
alter table public.checkins enable trigger user;

-- Otro cliente de pro-a.
select pg_temp.new_user('e1000000-0000-4000-8000-000000000001');
update public.profiles set role = 'client', full_name = 'Cli A2' where id = 'e1000000-0000-4000-8000-000000000001';
insert into public.client_profiles (user_id) values ('e1000000-0000-4000-8000-000000000001');
select pg_temp.give_health_consent('e1000000-0000-4000-8000-000000000001');
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('e2000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'ACCE2345', 'redeemed', 'e1000000-0000-4000-8000-000000000001', now());
insert into public.client_links (professional_id, client_id, status, invitation_id, started_at)
values (pg_temp.actor('pro_a'), 'e1000000-0000-4000-8000-000000000001', 'active', 'e2000000-0000-4000-8000-000000000001', now());

-- Lo anotado de alguien, en el orden en que se anotó.
create function pg_temp.logged(p_subject text) returns text language sql as $f$
  select coalesce(string_agg(concat_ws(':', l.action, l.resource_type, right(l.resource_id::text, 1)), ' ' order by l.id), '-')
  from public.access_logs l where l.subject_id = pg_temp.actor(p_subject)
$f$;
create function pg_temp.open(p_client text, p_action text, p_checkin integer default null) returns text language sql as $f$
  select format('select public.log_client_access(%L, %L%s)', pg_temp.actor(p_client), p_action,
    case when p_checkin is null then '' else format(', %L', 'aa000000-0000-4000-8000-00000000000' || p_checkin) end)
$f$;
grant execute on function pg_temp.open(text, text, integer) to public;

-- 1. Permisos ----------------------------------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(r.rolname || ':' || p.pronamespace::regnamespace || '.' || p.proname, ', ' order by r.rolname, p.proname, p.pronamespace::regnamespace::text)
   from pg_proc p cross join (values ('anon'::name), ('authenticated'), ('service_role')) as r (rolname)
   where p.proname in ('log_client_access', 'my_access_logs') and has_function_privilege(r.rolname, p.oid, 'execute')),
  'authenticated:private.log_client_access, authenticated:public.log_client_access, authenticated:private.my_access_logs, authenticated:public.my_access_logs',
  'solo quien tiene sesión'
);
select is(
  (select count(*) from pg_proc p where p.proname in ('log_client_access', 'my_access_logs')
     and p.proconfig = array['search_path=""'] and p.prosecdef = (p.pronamespace = 'private'::regnamespace)), 4::bigint,
  'las privadas son DEFINER, las públicas INVOKER, y todas con search_path vacío'
);
select pg_temp.act_as('anon');
select throws_ok(pg_temp.open('cli_a', 'view_client'), '42501', 'permission denied for function log_client_access', 'sin sesión no se anota');
select throws_ok($$ select * from public.my_access_logs() $$, '42501', 'permission denied for function my_access_logs', 'ni se lee');

-- 2. Qué se anota --------------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(pg_temp.open('cli_a', 'view_client'), 'pro-a abre la ficha de cli-a');
select lives_ok(pg_temp.open('cli_a', 'view_measurements'), 'su seguimiento');
select lives_ok(pg_temp.open('cli_a', 'view_checkin', 1), 'y un check-in');
select pg_temp.act_reset();
select is(pg_temp.logged('cli_a'), 'view_client view_measurements view_checkin:checkin:1', 'las tres cosas quedan anotadas, el check-in con cuál es');
select results_eq(
  $$ select distinct actor_id, at, via from public.access_logs $$, $$ values (pg_temp.actor('pro_a'), now(), 'app') $$, 'a su nombre, con la hora y por la app'
);

-- 3. Una vez por hora ------------------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(pg_temp.open('cli_a', 'view_client'), 'volver a abrirla no es un error');
select lives_ok(pg_temp.open('cli_a', 'view_checkin', 1), 'ni el mismo check-in');
select lives_ok(pg_temp.open('cli_a', 'view_checkin', 3), 'otro check-in');
select pg_temp.act_reset();
select is(pg_temp.logged('cli_a'), 'view_client view_measurements view_checkin:checkin:1 view_checkin:checkin:3', 'solo se añade lo que no se había abierto en la última hora');
select pg_temp.act_as('pro_a');
select public.log_client_access('e1000000-0000-4000-8000-000000000001', 'view_client');
select pg_temp.act_reset();
select is(
  (select count(*) from public.access_logs where subject_id = 'e1000000-0000-4000-8000-000000000001'), 1::bigint, 'y abrir la de otro cliente suyo se anota aparte'
);
-- Lo de otra hora se pone a mano (una fila anotada no se edita).
delete from public.access_logs;
insert into public.access_logs (actor_id, subject_id, action, at) values
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'view_client', now() - interval '1 hour'),
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'view_measurements', now() - interval '1 hour' + interval '1 second'),
  (pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'view_client', now());
select pg_temp.act_as('pro_a');
select public.log_client_access(pg_temp.actor('cli_a'), 'view_client');
select public.log_client_access(pg_temp.actor('cli_a'), 'view_measurements');
select pg_temp.act_reset();
select is(pg_temp.logged('cli_a'), 'view_client view_measurements view_client', 'pasada la hora se vuelve a anotar; un segundo antes, no');
delete from public.access_logs where subject_id = pg_temp.actor('cli_a');
insert into public.access_logs (actor_id, subject_id, action) values (pg_temp.actor('pro_b'), pg_temp.actor('cli_a'), 'view_client');
select pg_temp.act_as('pro_a');
select public.log_client_access(pg_temp.actor('cli_a'), 'view_client');
select pg_temp.act_reset();
select is(pg_temp.logged('cli_a'), 'view_client view_client', 'lo que abrió otro profesional no cuenta como suyo');

-- 4. Qué no se anota -------------------------------------------------------------------------------------------------------------------------------
delete from public.access_logs;
select pg_temp.act_as('pro_a');
select throws_ok(pg_temp.open('cli_b', 'view_client'), '42501', 'forbidden', 'un cliente de otro profesional');
select throws_ok(pg_temp.open('cli_sin_rol', 'view_client'), '42501', 'forbidden', 'alguien que no es cliente de nadie');
select throws_ok($$ select public.log_client_access(null, 'view_client') $$, '42501', 'forbidden', 'nadie');
select throws_ok(pg_temp.open('cli_a', 'view_checkin', 2), '42501', 'forbidden', 'un check-in de otro cliente');
select throws_ok(
  $$ select public.log_client_access('e1000000-0000-4000-8000-000000000001', 'view_checkin', 'aa000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'uno suyo, pero de otro de sus clientes'
);
select throws_ok(pg_temp.open('cli_a', 'view_checkin', 4), '42501', 'forbidden', 'uno de su cliente con otro profesional: no lo puede leer');
select throws_ok(pg_temp.open('cli_a', 'view_checkin'), '42501', 'forbidden', 'un check-in sin decir cuál');
select throws_ok(pg_temp.open('cli_a', 'view_client', 1), '22023', 'validation', 'la ficha no lleva otra cosa');
select throws_ok(pg_temp.open('cli_a', 'view_photo'), '22023', 'validation', 'las fotos solo las anota photo-access');
select throws_ok(pg_temp.open('cli_a', 'export_data'), '22023', 'validation', 'ni una exportación');
select throws_ok($$ select public.log_client_access(pg_temp.actor('cli_a'), null) $$, '22023', 'validation', 'ni nada sin decir qué');
select pg_temp.act_as('cli_a');
select throws_ok(pg_temp.open('cli_a', 'view_client'), '42501', 'forbidden', 'el cliente no anota lo suyo');
select pg_temp.act_reset();
savepoint paused;
update public.profiles set deleted_at = now() where id = pg_temp.actor('cli_a');
select pg_temp.act_as('pro_a');
select throws_ok(pg_temp.open('cli_a', 'view_client'), '42501', 'forbidden', 'con la cuenta del cliente en pausa ya no la puede abrir');
select pg_temp.act_reset();
rollback to savepoint paused;
select is((select count(*) from public.access_logs), 0::bigint, 'nada de eso deja rastro');

-- 5. El cliente lo lee -----------------------------------------------------------------------------------------------------------------------------
insert into public.access_logs (actor_id, subject_id, action, at) values
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'view_photo', now() - interval '2 days'),
  (pg_temp.actor('pro_sin_vinculo'), pg_temp.actor('cli_a'), 'view_client', now() - interval '40 days'),
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'view_client', now() - interval '1 day'),
  (pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'view_measurements', now() - interval '1 day'),
  (pg_temp.actor('pro_b'), pg_temp.actor('cli_b'), 'view_client', now());
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select action::text, actor_name, at from public.my_access_logs() $$,
  $$ values
    ('view_measurements', 'Pro A', now() - interval '1 day'),
    ('view_client', 'Pro A', now() - interval '1 day'),
    ('view_photo', 'Pro A', now() - interval '2 days'),
    ('view_client', 'Pro sin vínculo', now() - interval '40 days') $$,
  'cli-a ve quién, qué y cuándo, lo último primero, también de un profesional que ya no tiene; nada de cli-b'
);
select is((select count(distinct id) from public.my_access_logs()), 4::bigint, 'cada uno con su id');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.my_access_logs()), 0::bigint, 'pro-a no ve lo que ha dejado');
select pg_temp.act_reset();
delete from auth.users where id = pg_temp.actor('pro_sin_vinculo');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.my_access_logs() where actor_name is null), 1::bigint, 'si su cuenta se borra, el acceso sigue, sin nombre');
select pg_temp.act_reset();
insert into public.access_logs (actor_id, subject_id, action, at)
select pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'view_photo', now() - n * interval '1 minute' from generate_series(1, 100) n;
select pg_temp.act_as('cli_a');
select is((select count(*) from public.my_access_logs()), 100::bigint, 'como mucho cien');
select is((select min(at) from public.my_access_logs()), now() - interval '100 minutes', 'los más recientes');
select pg_temp.act_reset();

-- 6. De punta a punta: al terminar el vínculo, deja de poder abrir y de anotar ---------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1');
select pg_temp.act_as('pro_a');
select throws_ok(pg_temp.open('cli_a', 'view_client'), '42501', 'forbidden', 'terminado el vínculo, pro-a no puede abrir la ficha');
select throws_ok(pg_temp.open('cli_a', 'view_checkin', 1), '42501', 'forbidden', 'ni los check-ins de entonces');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.my_access_logs()), 100::bigint, 'y cli-a sigue viendo lo que se abrió');

select * from finish();
rollback;
