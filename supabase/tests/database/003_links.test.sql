-- Migración 003 (T1.4): invitaciones y vínculo profesional-cliente (1:1), con RLS.
-- Incluye las políticas que la migración 002 dejó fuera: el profesional ve el perfil de sus clientes vinculados y
-- el cliente ve el perfil profesional de su profesional.
--
-- Usuarios semilla (supabase/seed.sql): pro-a 1111…, pro-b 2222…, pro-sin-vinculo 3333…, cli-a 4444…, cli-b 5555…,
-- cli-sin-rol 6666…. Los roles, perfiles y vínculos se montan dentro de la transacción (se deshace al final).
--   vínculos activos: pro-a ↔ cli-a y pro-b ↔ cli-b; pro-sin-vinculo y cli-sin-rol no tienen ninguno.
begin;

select plan(129);

select is(
  (select count(*) from auth.users where id in (
    '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333',
    '44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555', '66666666-6666-4666-8666-666666666666'
  )),
  6::bigint,
  'existen los 6 usuarios semilla (se cargan con `supabase db reset`)'
);

-- Montaje (como postgres) -------------------------------------------------------------------------------------
update public.profiles set role = 'professional', full_name = 'Pro A' where id = '11111111-1111-4111-8111-111111111111';
update public.profiles set role = 'professional', full_name = 'Pro B' where id = '22222222-2222-4222-8222-222222222222';
update public.profiles set role = 'professional', full_name = 'Pro sin vínculo' where id = '33333333-3333-4333-8333-333333333333';
update public.profiles set role = 'client', full_name = 'Cli A' where id = '44444444-4444-4444-8444-444444444444';
update public.profiles set role = 'client', full_name = 'Cli B' where id = '55555555-5555-4555-8555-555555555555';

insert into public.professional_profiles (user_id, specialties, business_name)
values
  ('11111111-1111-4111-8111-111111111111', array['nutrition']::public.specialty[], 'Consulta A'),
  ('22222222-2222-4222-8222-222222222222', array['training']::public.specialty[], 'Consulta B'),
  ('33333333-3333-4333-8333-333333333333', array['nutrition']::public.specialty[], 'Consulta sin vínculo');

insert into public.client_profiles (user_id, birth_date, sex, height_cm, goal_text)
values
  ('44444444-4444-4444-8444-444444444444', date '1990-05-01', 'female', 165.5, 'Objetivo A'),
  ('55555555-5555-4555-8555-555555555555', date '1985-03-12', 'male', 180, 'Objetivo B');

-- Un usuario nuevo con rol de cliente y sin perfil de cliente (7777…), para los vínculos pendientes
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
values (
  '00000000-0000-0000-0000-000000000000', '77777777-7777-4777-8777-777777777777', 'authenticated', 'authenticated',
  'nuevo@evocoach.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
);
update public.profiles set role = 'client', full_name = 'Cli nuevo' where id = '77777777-7777-4777-8777-777777777777';

insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'ABCD2345', 'redeemed', '44444444-4444-4444-8444-444444444444', now()),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '11111111-1111-4111-8111-111111111111', 'PEND0001', 'pending', null, null),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', '22222222-2222-4222-8222-222222222222', 'WXYZ6789', 'redeemed', '55555555-5555-4555-8555-555555555555', now());

insert into public.client_links (id, professional_id, client_id, status, invitation_id, started_at)
values
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'active', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', now()),
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'active', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', now());

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_table('public', 'invitations', 'existe invitations');
select has_table('public', 'client_links', 'existe client_links');

select ok((select relrowsecurity from pg_class where oid = 'public.invitations'::regclass), 'RLS activado en invitations');
select ok((select relrowsecurity from pg_class where oid = 'public.client_links'::regclass), 'RLS activado en client_links');

select table_privs_are('public', 'invitations', 'anon', array[]::text[], 'anon no tiene permisos en invitations');
select table_privs_are('public', 'client_links', 'anon', array[]::text[], 'anon no tiene permisos en client_links');
select table_privs_are('public', 'invitations', 'authenticated', array['SELECT'], 'invitations: authenticated solo lee (las altas y bajas son por RPC)');
select table_privs_are('public', 'client_links', 'authenticated', array['SELECT'], 'client_links: authenticated solo lee (las altas y bajas son por RPC)');
select table_privs_are('public', 'invitations', 'service_role', array[]::text[], 'service_role no tiene permisos en invitations');
select table_privs_are('public', 'client_links', 'service_role', array[]::text[], 'service_role no tiene permisos en client_links');

select results_eq(
  $$
    select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in ('is_pro_of', 'my_client_ids', 'my_professional_ids', 'protect_client_link')
    order by 1
  $$,
  $$
    values
      ('is_pro_of', false, true, false),
      ('my_client_ids', false, true, false),
      ('my_professional_ids', false, true, false),
      ('protect_client_link', false, false, false)
  $$,
  'EXECUTE de las funciones de private: las auxiliares solo para authenticated; el trigger, para nadie'
);

-- Lista cerrada de permisos por columna: authenticated solo lee; nadie más tiene permisos.
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default",
           column_name::text collate "default", privilege_type::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public' and table_name in ('invitations', 'client_links')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3, 4
  $$,
  $$
    select 'authenticated'::text, c.table_name::text collate "default", c.column_name::text collate "default", 'SELECT'::text
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name in ('invitations', 'client_links')
    order by 1, 2, 3, 4
  $$,
  'permisos por columna de invitations y client_links: authenticated solo lee'
);

-- Conjunto cerrado de políticas: una política permisiva de más se detecta aquí
select policies_are('public', 'invitations', array['invitations_select_own'], 'políticas de invitations');
select policies_are('public', 'client_links', array['client_links_select_own'], 'políticas de client_links');
select policies_are('public', 'profiles', array['profiles_select_own', 'profiles_update_own', 'profiles_select_linked_client'], 'políticas de profiles');
select policies_are('public', 'client_profiles', array['client_profiles_select_own', 'client_profiles_insert_own', 'client_profiles_update_own', 'client_profiles_select_linked'], 'políticas de client_profiles');
select policies_are('public', 'professional_profiles', array['professional_profiles_select_own', 'professional_profiles_update_own', 'professional_profiles_select_linked'], 'políticas de professional_profiles');

-- Invitaciones: restricciones (como postgres) -----------------------------------------------------------------
select throws_ok(
  $$ insert into public.invitations (professional_id, code) values ('11111111-1111-4111-8111-111111111111', 'abcd2345') $$,
  '23514', 'new row for relation "invitations" violates check constraint "invitations_code_format"', 'el código va en mayúsculas'
);
select throws_ok(
  $$ insert into public.invitations (professional_id, code) values ('11111111-1111-4111-8111-111111111111', 'ABCD234') $$,
  '23514', 'new row for relation "invitations" violates check constraint "invitations_code_format"', 'el código tiene 8 caracteres'
);
select throws_ok(
  $$ insert into public.invitations (professional_id, code) values ('11111111-1111-4111-8111-111111111111', 'ABCDO234') $$,
  '23514', 'new row for relation "invitations" violates check constraint "invitations_code_format"', 'el código no admite la O, que se confunde con el 0'
);
select throws_ok(
  $$ insert into public.invitations (professional_id, code) values ('22222222-2222-4222-8222-222222222222', 'ABCD2345') $$,
  '23505', 'duplicate key value violates unique constraint "invitations_code_key"', 'el código es único'
);
select throws_ok(
  $$ insert into public.invitations (professional_id, code) values ('44444444-4444-4444-8444-444444444444', 'ZZZZ2345') $$,
  '23503', null, 'solo un profesional crea invitaciones'
);
select throws_ok(
  $$ insert into public.invitations (professional_id, code, status) values ('11111111-1111-4111-8111-111111111111', 'ZZZZ2345', 'redeemed') $$,
  '23514', 'new row for relation "invitations" violates check constraint "invitations_redeemed_consistent"', 'una invitación canjeada tiene fecha de canje'
);
select throws_ok(
  $$ insert into public.invitations (professional_id, code, redeemed_by) values ('11111111-1111-4111-8111-111111111111', 'ZZZZ2345', '44444444-4444-4444-8444-444444444444') $$,
  '23514', 'new row for relation "invitations" violates check constraint "invitations_redeemed_consistent"', 'solo una invitación canjeada tiene canjeador'
);
select is(
  (select expires_at - created_at from public.invitations where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'),
  interval '7 days',
  'una invitación caduca a los 7 días por defecto'
);
select throws_ok(
  $$ insert into public.invitations (professional_id, code, expires_at) values ('11111111-1111-4111-8111-111111111111', 'ZZZZ2345', now() - interval '1 day') $$,
  '23514', 'new row for relation "invitations" violates check constraint "invitations_expires_after_creation"', 'una invitación no puede nacer caducada'
);
select throws_ok(
  $$ insert into public.invitations (professional_id, code, status, redeemed_by, redeemed_at) values ('11111111-1111-4111-8111-111111111111', 'ZZZZ2345', 'redeemed', '11111111-1111-4111-8111-111111111111', now()) $$,
  '23514', 'new row for relation "invitations" violates check constraint "invitations_not_self_redeemed"', 'un profesional no canjea su propia invitación'
);

-- Vínculos: restricciones (como postgres) ---------------------------------------------------------------------
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', now()) $$,
  '23505', 'duplicate key value violates unique constraint "client_links_one_open_per_client"',
  'un cliente no puede tener dos vínculos activos'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'pending') $$,
  '23505', 'duplicate key value violates unique constraint "client_links_one_open_per_client"',
  'ni un vínculo pendiente si ya tiene uno activo'
);
select lives_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at, ended_at) values ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555', 'ended', now() - interval '10 days', now() - interval '5 days') $$,
  'un cliente puede tener varios vínculos terminados'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at) values ('11111111-1111-4111-8111-111111111111', '11111111-1111-4111-8111-111111111111', 'active', now()) $$,
  '23503', null, 'el cliente de un vínculo tiene que ser un cliente'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at) values ('11111111-1111-4111-8111-111111111111', '66666666-6666-4666-8666-666666666666', 'active', now()) $$,
  '23503', null, 'un usuario sin rol no puede ser cliente de un vínculo'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at) values ('44444444-4444-4444-8444-444444444444', '77777777-7777-4777-8777-777777777777', 'active', now()) $$,
  '23503', null, 'el profesional de un vínculo tiene que ser un profesional'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at) values ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'active', null) $$,
  '23514', 'new row for relation "client_links" violates check constraint "client_links_status_dates"', 'un vínculo activo tiene fecha de inicio'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at) values ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'pending', now()) $$,
  '23514', 'new row for relation "client_links" violates check constraint "client_links_status_dates"', 'un vínculo pendiente aún no ha empezado'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at) values ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'ended', now()) $$,
  '23514', 'new row for relation "client_links" violates check constraint "client_links_status_dates"', 'un vínculo terminado tiene fecha de fin'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at, ended_at, ended_by) values ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'ended', now(), now(), '22222222-2222-4222-8222-222222222222') $$,
  '23514', 'new row for relation "client_links" violates check constraint "client_links_ended_by_party"', 'solo una de las dos partes termina el vínculo'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at, ended_at) values ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'ended', now(), now() - interval '30 days') $$,
  '23514', 'new row for relation "client_links" violates check constraint "client_links_status_dates"', 'un vínculo no termina antes de empezar'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, invitation_id, started_at) values ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'active', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', now()) $$,
  '23505', 'duplicate key value violates unique constraint "client_links_invitation_id_key"', 'una invitación da lugar a un solo vínculo'
);
-- La invitación de un vínculo es de ese profesional y la canjeó ese cliente
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', '11111111-1111-4111-8111-111111111111', 'TAKE0001', 'redeemed', '77777777-7777-4777-8777-777777777777', now());
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, invitation_id, started_at) values ('22222222-2222-4222-8222-222222222222', '77777777-7777-4777-8777-777777777777', 'active', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', now()) $$,
  '23503', null, 'un vínculo no usa la invitación de otro profesional'
);
select throws_ok(
  $$ insert into public.client_links (professional_id, client_id, status, invitation_id, started_at) values ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'active', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', now()) $$,
  '23503', null, 'un vínculo no usa una invitación sin canjear'
);

-- anon no ve nada ---------------------------------------------------------------------------------------------
set local role anon;
select throws_ok($$ select 1 from public.invitations $$, '42501', 'permission denied for table invitations', 'anon no puede leer invitations');
select throws_ok($$ select 1 from public.client_links $$, '42501', 'permission denied for table client_links', 'anon no puede leer client_links');
reset role;

-- Una sesión sin `sub` en el JWT no ve filas ------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.invitations), 0::bigint, 'sin sub: no se ve ninguna invitación');
select is((select count(*) from public.client_links), 0::bigint, 'sin sub: no se ve ningún vínculo');
reset role;

-- pro-a ---------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
set local role authenticated;

select is((select count(*) from public.client_links where professional_id = '11111111-1111-4111-8111-111111111111'), 2::bigint, 'pro-a ve sus dos vínculos (el activo y el terminado)');
select is((select count(*) from public.client_links), 2::bigint, 'pro-a no ve ningún vínculo ajeno');
select is((select count(*) from public.invitations), 3::bigint, 'pro-a ve sus tres invitaciones');
select is_empty($$ select 1 from public.invitations where professional_id = '22222222-2222-4222-8222-222222222222' $$, 'pro-a no ve las invitaciones de pro-b');

select is((select count(*) from public.profiles where id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'pro-a ve el perfil de su cliente vinculado (cli-a)');
select is((select count(*) from public.profiles where id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'pro-a no ve el perfil de un cliente cuyo vínculo con él terminó (cli-b)');
select is((select count(*) from public.profiles), 2::bigint, 'pro-a ve su perfil y el de su cliente, nada más');
select is((select count(*) from public.client_profiles where user_id = '44444444-4444-4444-8444-444444444444'), 1::bigint, 'pro-a ve el perfil de cliente de cli-a');
select is((select count(*) from public.client_profiles), 1::bigint, 'pro-a no ve otros perfiles de cliente');
select is((select count(*) from public.professional_profiles), 1::bigint, 'pro-a solo ve su perfil profesional');

select throws_ok($$ insert into public.client_links (professional_id, client_id, status, started_at) values ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'active', now()) $$, '42501', 'permission denied for table client_links', 'pro-a no crea vínculos desde la API');
select throws_ok($$ update public.client_links set status = 'ended', ended_at = now() where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '42501', 'permission denied for table client_links', 'pro-a no termina vínculos desde la API');
select throws_ok($$ delete from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '42501', 'permission denied for table client_links', 'pro-a no borra vínculos');
select throws_ok($$ insert into public.invitations (professional_id, code) values ('11111111-1111-4111-8111-111111111111', 'ZZZZ2345') $$, '42501', 'permission denied for table invitations', 'pro-a no crea invitaciones desde la API (lo hace la RPC)');
select throws_ok($$ update public.invitations set status = 'revoked' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2' $$, '42501', 'permission denied for table invitations', 'pro-a no revoca invitaciones desde la API');
select throws_ok($$ delete from public.invitations where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2' $$, '42501', 'permission denied for table invitations', 'pro-a no borra invitaciones');

-- Con el vínculo activo, pro-a lee a cli-a pero no la escribe
select lives_ok($$ update public.profiles set full_name = 'Hackeado por pro-a' where id = '44444444-4444-4444-8444-444444444444' $$, 'pro-a intenta editar el perfil de cli-a: RLS filtra la fila sin error');
select lives_ok($$ update public.client_profiles set goal_text = 'Hackeado por pro-a' where user_id = '44444444-4444-4444-8444-444444444444' $$, 'pro-a intenta editar el perfil de cliente de cli-a: RLS filtra la fila sin error');
select throws_ok($$ delete from public.profiles where id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table profiles', 'pro-a no borra el perfil de cli-a');
select throws_ok($$ delete from public.client_profiles where user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'permission denied for table client_profiles', 'pro-a no borra el perfil de cliente de cli-a');
select throws_ok(
  $$ insert into public.client_profiles (user_id, goal_text) values ('44444444-4444-4444-8444-444444444444', 'x') on conflict (user_id) do update set goal_text = excluded.goal_text $$,
  '42501', 'new row violates row-level security policy for table "client_profiles"', 'pro-a no reescribe el perfil de cliente de cli-a con un upsert'
);

-- Funciones auxiliares llamadas con ids arbitrarios: solo dicen la verdad sobre los vínculos del propio usuario
select is((select private.is_pro_of('44444444-4444-4444-8444-444444444444')), true, 'is_pro_of: cli-a es cliente de pro-a');
select is((select private.is_pro_of('55555555-5555-4555-8555-555555555555')), false, 'is_pro_of: cli-b no es cliente de pro-a');
select is((select private.is_pro_of('11111111-1111-4111-8111-111111111111')), false, 'is_pro_of: pro-a no es cliente de sí misma');
select is((select private.is_pro_of(null)), false, 'is_pro_of(null) es falso');
select results_eq($$ select private.my_client_ids() $$, $$ values ('44444444-4444-4444-8444-444444444444'::uuid) $$, 'my_client_ids: solo cli-a');
select is_empty($$ select private.my_professional_ids() $$, 'my_professional_ids: pro-a no es cliente de nadie');
reset role;

select is((select full_name from public.profiles where id = '44444444-4444-4444-8444-444444444444'), 'Cli A', 'el perfil de cli-a no cambió');
select is((select goal_text from public.client_profiles where user_id = '44444444-4444-4444-8444-444444444444'), 'Objetivo A', 'el perfil de cliente de cli-a no cambió');

-- pro-b: el espejo de pro-a --------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.client_links), 1::bigint, 'pro-b solo ve su vínculo');
select is((select count(*) from public.invitations), 1::bigint, 'pro-b solo ve su invitación');
select is((select count(*) from public.profiles), 2::bigint, 'pro-b ve su perfil y el de cli-b');
select is((select count(*) from public.client_profiles), 1::bigint, 'pro-b ve el perfil de cliente de cli-b');
select is((select count(*) from public.client_profiles where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'pro-b no ve el perfil de cliente de cli-a');
reset role;

-- pro-sin-vinculo: no ve a nadie -----------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.client_links), 0::bigint, 'pro-sin-vinculo no ve vínculos');
select is((select count(*) from public.invitations), 0::bigint, 'pro-sin-vinculo no ve invitaciones');
select is((select count(*) from public.profiles), 1::bigint, 'pro-sin-vinculo solo ve su perfil');
select is((select count(*) from public.client_profiles), 0::bigint, 'pro-sin-vinculo no ve perfiles de cliente');
reset role;

-- cli-a ---------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
set local role authenticated;

select is((select count(*) from public.client_links), 1::bigint, 'cli-a ve su vínculo y ninguno más');
select is((select professional_id from public.client_links), '11111111-1111-4111-8111-111111111111'::uuid, 'el vínculo de cli-a es con pro-a');
select is((select count(*) from public.invitations), 0::bigint, 'cli-a no ve invitaciones, ni la que canjeó');
select is((select count(*) from public.professional_profiles), 1::bigint, 'cli-a ve el perfil profesional de su profesional');
select is((select user_id from public.professional_profiles), '11111111-1111-4111-8111-111111111111'::uuid, 'y no el de otro profesional');
select is((select count(*) from public.profiles), 1::bigint, 'cli-a solo ve su propio perfil (el nombre del profesional llega por RPC)');
select is((select count(*) from public.client_profiles), 1::bigint, 'cli-a solo ve su perfil de cliente');

select throws_ok($$ insert into public.client_links (professional_id, client_id, status, started_at) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', now()) $$, '42501', 'permission denied for table client_links', 'cli-a no crea vínculos desde la API');
select throws_ok($$ update public.client_links set status = 'ended', ended_at = now() where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '42501', 'permission denied for table client_links', 'cli-a no termina su vínculo desde la API');
select throws_ok($$ delete from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$, '42501', 'permission denied for table client_links', 'cli-a no borra su vínculo');
select throws_ok($$ insert into public.invitations (professional_id, code) values ('11111111-1111-4111-8111-111111111111', 'ZZZZ2345') $$, '42501', 'permission denied for table invitations', 'cli-a no crea invitaciones');
select lives_ok($$ update public.professional_profiles set bio = 'Hackeado por cli-a' where user_id = '11111111-1111-4111-8111-111111111111' $$, 'cli-a intenta editar el perfil profesional de pro-a: RLS filtra la fila sin error');
select throws_ok($$ delete from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111' $$, '42501', 'permission denied for table professional_profiles', 'cli-a no borra el perfil profesional de pro-a');
select results_eq($$ select private.my_professional_ids() $$, $$ values ('11111111-1111-4111-8111-111111111111'::uuid) $$, 'my_professional_ids: solo pro-a');
select is_empty($$ select private.my_client_ids() $$, 'my_client_ids: cli-a no es profesional de nadie');
reset role;

select is((select bio from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111'), null::text, 'el perfil profesional de pro-a no cambió (sin biografía)');

-- cli-sin-rol: no ve nada ------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.client_links), 0::bigint, 'cli-sin-rol no ve vínculos');
select is((select count(*) from public.professional_profiles), 0::bigint, 'cli-sin-rol no ve perfiles profesionales');
reset role;

-- Un vínculo pendiente no da acceso; uno activo, sí -----------------------------------------------------------------
insert into public.client_links (id, professional_id, client_id, status)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', '11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'pending');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.client_links where client_id = '77777777-7777-4777-8777-777777777777'), 1::bigint, 'pro-a ve el vínculo pendiente');
select is((select count(*) from public.profiles where id = '77777777-7777-4777-8777-777777777777'), 0::bigint, 'pero no el perfil de un cliente con vínculo solo pendiente');
select is((select private.is_pro_of('77777777-7777-4777-8777-777777777777')), false, 'is_pro_of es falso con un vínculo pendiente');
select is((select count(*) from private.my_client_ids() as c where c = '77777777-7777-4777-8777-777777777777'), 0::bigint, 'my_client_ids no incluye un vínculo pendiente');
reset role;

update public.client_links set status = 'active', started_at = now() where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.profiles where id = '77777777-7777-4777-8777-777777777777'), 1::bigint, 'al activarse el vínculo, pro-a ve el perfil del cliente');
select is((select private.is_pro_of('77777777-7777-4777-8777-777777777777')), true, 'is_pro_of es cierto con el vínculo activo');
select is((select count(*) from private.my_client_ids() as c where c = '77777777-7777-4777-8777-777777777777'), 1::bigint, 'my_client_ids incluye el vínculo activo');
reset role;

-- Terminar el vínculo quita el acceso al instante ----------------------------------------------------------------
update public.client_links
set status = 'ended', ended_at = now(), ended_by = '11111111-1111-4111-8111-111111111111'
where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

-- Transiciones: `ended` es terminal y las partes, el inicio y la invitación no cambian (como postgres)
select throws_ok(
  $$ update public.client_links set status = 'active', ended_at = null where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$,
  '42501', 'invalid link status transition', 'un vínculo terminado no se reabre'
);
select throws_ok(
  $$ update public.client_links set ended_at = now() + interval '1 day' where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$,
  '42501', 'ended link is immutable', 'la fecha de fin de un vínculo terminado no cambia'
);
select throws_ok(
  $$ update public.client_links set ended_by = '44444444-4444-4444-8444-444444444444' where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$,
  '42501', 'ended link is immutable', 'quien terminó un vínculo no cambia (salvo a nulo)'
);
select lives_ok(
  $$ update public.client_links set ended_by = null where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' $$,
  'ended_by pasa a nulo (lo hace la clave foránea al borrar esa cuenta)'
);
select throws_ok(
  $$ update public.client_links set status = 'pending' where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1' $$,
  '42501', 'invalid link status transition', 'un vínculo activo no vuelve a pendiente'
);
select throws_ok(
  $$ update public.client_links set professional_id = '33333333-3333-4333-8333-333333333333' where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1' $$,
  '42501', 'link parties are immutable', 'un vínculo no pasa a otro profesional'
);
select throws_ok(
  $$ update public.client_links set client_id = '77777777-7777-4777-8777-777777777777' where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1' $$,
  '42501', 'link parties are immutable', 'un vínculo no pasa a otro cliente'
);
select throws_ok(
  $$ update public.client_links set started_at = now() - interval '1 day' where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1' $$,
  '42501', 'link start is immutable', 'el inicio de un vínculo no cambia'
);
select throws_ok(
  $$ update public.client_links set invitation_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2' where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1' $$,
  '42501', 'link invitation is immutable', 'un vínculo no cambia de invitación'
);

-- Si la invitación se borra, el vínculo sigue sin ella
delete from public.invitations where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
select is((select invitation_id from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), null::uuid, 'borrar la invitación anula invitation_id');
select is((select status::text from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'ended', 'y el vínculo se conserva');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.profiles where id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'terminado el vínculo, pro-a deja de ver el perfil de cli-a');
select is((select count(*) from public.client_profiles where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'y su perfil de cliente');
reset role;

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.professional_profiles), 0::bigint, 'terminado el vínculo, cli-a deja de ver el perfil profesional de pro-a');
select is((select count(*) from public.client_links), 1::bigint, 'pero conserva su vínculo terminado');
reset role;

select lives_ok(
  $$ insert into public.client_links (professional_id, client_id, status, started_at) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', now()) $$,
  'terminado el vínculo, cli-a puede vincularse con otro profesional'
);

-- Borrados en cascada ---------------------------------------------------------------------------------------------
delete from auth.users where id = '55555555-5555-4555-8555-555555555555';
select is_empty($$ select 1 from public.client_links where client_id = '55555555-5555-4555-8555-555555555555' $$, 'borrar al cliente borra sus vínculos');
select is((select count(*) from public.invitations where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1' and redeemed_by is null and status = 'redeemed'), 1::bigint, 'y deja la invitación canjeada sin canjeador');

delete from auth.users where id = '11111111-1111-4111-8111-111111111111';
select is_empty($$ select 1 from public.invitations where professional_id = '11111111-1111-4111-8111-111111111111' $$, 'borrar al profesional borra sus invitaciones');
select is_empty($$ select 1 from public.client_links where professional_id = '11111111-1111-4111-8111-111111111111' $$, 'y sus vínculos');

select * from finish();

rollback;
