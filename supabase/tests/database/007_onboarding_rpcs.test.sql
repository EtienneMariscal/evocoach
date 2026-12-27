-- Migración 007 (T1.11): RPC de alta, invitaciones y fin de vínculo, y el limitador de intentos.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   invitaciones de pro-a: KJ7M2Q9X (para ver), RP4T8W3Z (se revoca), REVK0001 (ya revocada), EXP12345 (caducada), RDM00001 (se
--     canjea), NB000001, NB000002 y NB000003 (altas de clientes), K0K0K0K0 (con ceros) · de pro-b: BBBB2222 y BC000001
--     · canjeadas (del arnés): ABCD2345 (cli-a) y WXYZ6789 (cli-b)
--   usuarios nuevos sin rol: 7111…1 a 7111…5 (altas de profesional), 7222…1 a 7222…3 (altas de cliente), 7333…1 a 7333…7 (limitador)
--   usuarios clientes sin vínculo: 7444…1 y 7444…2 · 7555…1: cliente con un vínculo solo pendiente con pro-a · 7666…1: para
--     simular un cruce al canjear
--   planes para terminar vínculos: 1…10 dieta activa, 1…20 rutina activa y 1…30 dieta en borrador de cli-a (pro-a);
--     1…110 dieta activa de cli-b (pro-b); 1…120 dieta activa de pro-a para 7555…1 (otro cliente suyo) y 1…130 rutina activa de
--     pro-b para ese mismo cliente (otro profesional del mismo cliente): terminar el vínculo de un par no toca los de los demás
begin;

\ir support/harness.psql

select plan(199);

select pg_temp.setup_actors();

-- Para guardar el id que devuelve una RPC y comparar después
create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

select pg_temp.new_user('71111111-1111-4111-8111-111111111111');
select pg_temp.new_user('71111111-1111-4111-8111-111111111112');
select pg_temp.new_user('71111111-1111-4111-8111-111111111113');
select pg_temp.new_user('71111111-1111-4111-8111-111111111114');
select pg_temp.new_user('72222222-2222-4222-8222-222222222221');
select pg_temp.new_user('72222222-2222-4222-8222-222222222222');
select pg_temp.new_user('73333333-3333-4333-8333-333333333331');
select pg_temp.new_user('73333333-3333-4333-8333-333333333332');
select pg_temp.new_user('73333333-3333-4333-8333-333333333333');
select pg_temp.new_user('73333333-3333-4333-8333-333333333334');
select pg_temp.new_user('74444444-4444-4444-8444-444444444441');
select pg_temp.new_user('74444444-4444-4444-8444-444444444442');
select pg_temp.new_user('75555555-5555-4555-8555-555555555551');
select pg_temp.new_user('71111111-1111-4111-8111-111111111115');
select pg_temp.new_user('72222222-2222-4222-8222-222222222223');
select pg_temp.new_user('73333333-3333-4333-8333-333333333335');
select pg_temp.new_user('73333333-3333-4333-8333-333333333336');
select pg_temp.new_user('73333333-3333-4333-8333-333333333337');
select pg_temp.new_user('76666666-6666-4666-8666-666666666661');
update public.profiles set role = 'client', full_name = 'Cliente de la simulación' where id = '76666666-6666-4666-8666-666666666661';
update public.profiles set role = 'client', full_name = 'Cliente 1' where id = '74444444-4444-4444-8444-444444444441';
update public.profiles set role = 'client', full_name = 'Cliente 2' where id = '74444444-4444-4444-8444-444444444442';
update public.profiles set role = 'client', full_name = 'Cliente pendiente' where id = '75555555-5555-4555-8555-555555555551';
-- Todos con el permiso de los datos de salud, que la app guarda antes de terminar el alta (sin él: 056)
select pg_temp.give_health_consent(variadic array(select id from auth.users where email like 'u7%@evocoach.test'));
insert into public.client_links (professional_id, client_id, status) values ('11111111-1111-4111-8111-111111111111', '75555555-5555-4555-8555-555555555551', 'pending');

insert into public.invitations (id, professional_id, code, status, created_at, expires_at)
values
  ('b0000000-0000-4000-8000-000000000009', '11111111-1111-4111-8111-111111111111', 'KJ7M2Q9X', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'RP4T8W3Z', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111', 'REVK0001', 'revoked', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'EXP12345', 'pending', now() - interval '10 days', now() - interval '3 days'),
  ('b0000000-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111', 'RDM00001', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'NB000001', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'NB000002', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', 'NB000003', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-00000000000a', '11111111-1111-4111-8111-111111111111', 'K0K0K0K0', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'BBBB2222', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-00000000000b', '22222222-2222-4222-8222-222222222222', 'BC000001', 'pending', now(), now() + interval '7 days'),
  ('b0000000-0000-4000-8000-00000000000c', '11111111-1111-4111-8111-111111111111', 'SYM00001', 'pending', now(), now() + interval '7 days');

insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, source, source_ref)
values ('f0000000-0000-4000-8000-000000000001', null, 'Pechuga de pollo', 110, 23, 0, 1.5, 'bedca', 'B001');

insert into public.plans (id, professional_id, client_id, kind, name, status, published_at)
values
  ('10000000-0000-4000-8000-000000000010', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta activa', 'active', now() - interval '5 days'),
  ('10000000-0000-4000-8000-000000000020', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina activa', 'active', now() - interval '5 days'),
  ('10000000-0000-4000-8000-000000000030', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta en borrador', 'draft', null),
  ('10000000-0000-4000-8000-000000000110', '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'diet', 'Dieta de cli-b', 'active', now() - interval '5 days'),
  ('10000000-0000-4000-8000-000000000120', '11111111-1111-4111-8111-111111111111', '75555555-5555-4555-8555-555555555551', 'diet', 'Dieta de otro cliente de pro-a', 'active', now() - interval '5 days'),
  ('10000000-0000-4000-8000-000000000130', '22222222-2222-4222-8222-222222222222', '75555555-5555-4555-8555-555555555551', 'routine', 'Rutina de otro profesional', 'active', now() - interval '5 days');

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'create_invitation', array[]::text[], 'existe public.create_invitation');
select has_function('public', 'revoke_invitation', array['uuid'], 'existe public.revoke_invitation');
select has_function('public', 'preview_invitation', array['text'], 'existe public.preview_invitation');
select has_function('public', 'redeem_invitation', array['text'], 'existe public.redeem_invitation');
select has_function('public', 'complete_onboarding', array['user_role', 'text', 'specialty[]', 'text', 'text', 'text'], 'existe public.complete_onboarding');
select has_function('public', 'end_link', array['uuid'], 'existe public.end_link');
select has_table('private', 'rate_limits', 'existe private.rate_limits');

-- EXECUTE: las RPC públicas y su lógica, solo para authenticated; las auxiliares, para nadie
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('create_invitation', 'revoke_invitation', 'preview_invitation', 'redeem_invitation', 'complete_onboarding', 'end_link'))
       or (n.nspname = 'private' and p.proname in (
         'create_invitation', 'revoke_invitation', 'preview_invitation', 'redeem_invitation', 'complete_onboarding', 'end_link',
         'hit_rate_limit', 'hit_invitation_code_limits', 'generate_invitation_code', 'normalize_invitation_code', 'find_invitation'
       ))
    order by 1, 2
  $$,
  $$
    values
      ('private', 'complete_onboarding', false, true, false),
      ('private', 'create_invitation', false, true, false),
      ('private', 'end_link', false, true, false),
      ('private', 'find_invitation', false, false, false),
      ('private', 'generate_invitation_code', false, false, false),
      ('private', 'hit_invitation_code_limits', false, false, false),
      ('private', 'hit_rate_limit', false, false, false),
      ('private', 'normalize_invitation_code', false, false, false),
      ('private', 'preview_invitation', false, true, false),
      ('private', 'redeem_invitation', false, true, false),
      ('private', 'revoke_invitation', false, true, false),
      ('public', 'complete_onboarding', false, true, false),
      ('public', 'create_invitation', false, true, false),
      ('public', 'end_link', false, true, false),
      ('public', 'preview_invitation', false, true, false),
      ('public', 'redeem_invitation', false, true, false),
      ('public', 'revoke_invitation', false, true, false)
  $$,
  'EXECUTE de las RPC de alta e invitaciones y de sus auxiliares'
);
-- La capa pública no eleva privilegios; la lógica y las búsquedas, sí, con search_path vacío; el generador, el normalizador
-- y la copia corren con los permisos de quien llama (el dueño, dentro de las RPC)
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default", p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('create_invitation', 'revoke_invitation', 'preview_invitation', 'redeem_invitation', 'complete_onboarding', 'end_link'))
       or (n.nspname = 'private' and p.proname in (
         'create_invitation', 'revoke_invitation', 'preview_invitation', 'redeem_invitation', 'complete_onboarding', 'end_link',
         'hit_rate_limit', 'hit_invitation_code_limits', 'generate_invitation_code', 'normalize_invitation_code', 'find_invitation'
       ))
    order by 1, 2
  $$,
  $$
    values
      ('private', 'complete_onboarding', true, 'search_path=""'),
      ('private', 'create_invitation', true, 'search_path=""'),
      ('private', 'end_link', true, 'search_path=""'),
      ('private', 'find_invitation', true, 'search_path=""'),
      ('private', 'generate_invitation_code', false, 'search_path=""'),
      ('private', 'hit_invitation_code_limits', true, 'search_path=""'),
      ('private', 'hit_rate_limit', true, 'search_path=""'),
      ('private', 'normalize_invitation_code', false, 'search_path=""'),
      ('private', 'preview_invitation', true, 'search_path=""'),
      ('private', 'redeem_invitation', true, 'search_path=""'),
      ('private', 'revoke_invitation', true, 'search_path=""'),
      ('public', 'complete_onboarding', false, 'search_path=""'),
      ('public', 'create_invitation', false, 'search_path=""'),
      ('public', 'end_link', false, 'search_path=""'),
      ('public', 'preview_invitation', false, 'search_path=""'),
      ('public', 'redeem_invitation', false, 'search_path=""'),
      ('public', 'revoke_invitation', false, 'search_path=""')
  $$,
  'las funciones públicas son SECURITY INVOKER y la lógica, SECURITY DEFINER; todas con search_path vacío'
);

-- La tabla del limitador: nadie de la API la toca
select ok((select relrowsecurity from pg_class where oid = 'private.rate_limits'::regclass), 'RLS activado en private.rate_limits');
select policies_are('private', 'rate_limits', array[]::text[], 'private.rate_limits no tiene políticas (nadie de la API la lee)');
select table_privs_are('private', 'rate_limits', 'anon', array[]::text[], 'anon no tiene permisos en private.rate_limits');
select table_privs_are('private', 'rate_limits', 'authenticated', array[]::text[], 'authenticated no tiene permisos en private.rate_limits');
select table_privs_are('private', 'rate_limits', 'service_role', array[]::text[], 'service_role no tiene permisos en private.rate_limits');
select pg_temp.act_as('pro_a');
select throws_ok($$ select 1 from private.rate_limits $$, '42501', 'permission denied for table rate_limits', 'un profesional no lee private.rate_limits');
select pg_temp.act_reset();

-- Códigos: generador y normalizador -------------------------------------------------------------------------------
select is(
  (select count(distinct c) from (select private.generate_invitation_code() as c from generate_series(1, 200)) s),
  200::bigint,
  'el generador da códigos distintos'
);
select is(
  (select count(*) from (select private.generate_invitation_code() as c from generate_series(1, 200)) s where c ~ '^[0-9A-HJKMNP-TV-Z]{8}$'),
  200::bigint,
  'y todos con 8 caracteres de base 32 de Crockford (sin I, L, O ni U)'
);
select is(private.normalize_invitation_code('kj7m-2q9x'), 'KJ7M2Q9X', 'el normalizador quita el guion y pasa a mayúsculas');
select is(private.normalize_invitation_code(' kj7m 2q9x '), 'KJ7M2Q9X', 'y los espacios');
select is(private.normalize_invitation_code('il o-0'), '1100', 'y lee I y L como 1 y O como 0 (Crockford)');
select is(private.normalize_invitation_code(null), null::text, 'un código nulo sigue siendo nulo');

-- create_invitation ------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'inv1', (public.create_invitation()).id $$, 'pro-a crea una invitación');
select lives_ok($$ insert into pg_temp.ids select 'inv2', (public.create_invitation()).id $$, 'y otra');
select results_eq(
  $$ select professional_id, status::text collate "default", code ~ '^[0-9A-HJKMNP-TV-Z]{8}$', expires_at = created_at + interval '7 days', redeemed_by is null, redeemed_at is null
     from public.invitations where id = pg_temp.id_of('inv1') $$,
  $$ values ('11111111-1111-4111-8111-111111111111'::uuid, 'pending'::text, true, true, true, true) $$,
  'la invitación es de pro-a, está pendiente, con código válido, caduca a los 7 días y sin canjear'
);
select isnt((select code from public.invitations where id = pg_temp.id_of('inv1')), (select code from public.invitations where id = pg_temp.id_of('inv2')), 'las dos invitaciones tienen códigos distintos');
select pg_temp.act_as('pro_b');
select is_empty($$ select 1 from public.invitations where id in (pg_temp.id_of('inv1'), pg_temp.id_of('inv2')) $$, 'pro-b no ve las invitaciones de pro-a');
select pg_temp.act_as('pro_sin_vinculo');
select lives_ok($$ select public.create_invitation() $$, 'un profesional sin clientes también crea invitaciones');
select pg_temp.act_as('pro_b');
select is((select count(*) from generate_series(1, 20) g where (public.create_invitation()).id is not null), 20::bigint, 'un profesional crea 20 invitaciones en una hora');
select throws_ok($$ select public.create_invitation() $$, 'P0001', 'rate_limited', 'la 21.ª da rate_limited');
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.create_invitation() $$, '42501', 'forbidden', 'un cliente no crea invitaciones');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select public.create_invitation() $$, '42501', 'forbidden', 'quien no ha completado el alta no crea invitaciones');
select pg_temp.act_reset();

-- revoke_invitation -------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text collate "default" from public.revoke_invitation('b0000000-0000-4000-8000-000000000001') $$,
  $$ values ('revoked'::text) $$,
  'pro-a revoca una invitación pendiente'
);
select results_eq(
  $$ select status::text collate "default" from public.revoke_invitation('b0000000-0000-4000-8000-000000000001') $$,
  $$ values ('revoked'::text) $$,
  'revocarla otra vez no hace nada'
);
select results_eq(
  $$ select status::text collate "default" from public.revoke_invitation('b0000000-0000-4000-8000-000000000002') $$,
  $$ values ('revoked'::text) $$,
  'también se revoca una que ya había caducado'
);
select throws_ok($$ select public.revoke_invitation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1') $$, 'P0001', 'invalid_invitation_state', 'una invitación ya canjeada no se revoca');
select throws_ok($$ select public.revoke_invitation('b0000000-0000-4000-8000-000000000003') $$, '42501', 'forbidden', 'pro-a no revoca la invitación de pro-b');
select throws_ok($$ select public.revoke_invitation('b0000000-0000-4000-8000-0000000000ff') $$, '42501', 'forbidden', 'una invitación que no existe da el mismo error que una ajena');
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.revoke_invitation('b0000000-0000-4000-8000-000000000009') $$, '42501', 'forbidden', 'un cliente no revoca invitaciones');
select pg_temp.act_reset();
select is((select status::text from public.invitations where id = 'b0000000-0000-4000-8000-000000000009'), 'pending', 'las invitaciones que nadie revocó siguen pendientes');

-- preview_invitation --------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_sin_rol');
select is(
  public.preview_invitation('KJ7M2Q9X'),
  '{"ok": true, "professional": {"full_name": "Pro A", "business_name": "Consulta A", "specialties": ["nutrition"]}}'::jsonb,
  'quien tiene un código válido ve el nombre, el negocio y las especialidades del profesional'
);
select is((public.preview_invitation('kj7m-2q9x') ->> 'ok')::boolean, true, 'el código se admite en minúsculas y con guion');
select is((public.preview_invitation('KOKOKOKO') ->> 'ok')::boolean, true, 'y con la O por el cero (Crockford)');
select is(public.preview_invitation('ZZZZ9999'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'un código que no existe es invitation_invalid');
select is(public.preview_invitation('abc'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'uno con un formato que no es es invitation_invalid');
select is(public.preview_invitation(null), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'uno nulo, también');
-- (cada usuario tiene 10 intentos por hora: el resto de comprobaciones va con otro)
select pg_temp.act_as('pro_sin_vinculo');
select is(public.preview_invitation('REVK0001'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'una invitación revocada es invitation_invalid');
select is(public.preview_invitation('RP4T8W3Z'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'también la que se acaba de revocar');
select is(public.preview_invitation('ABCD2345'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'una ya canjeada es invitation_invalid');
select is(public.preview_invitation('EXP12345'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'una caducada que se revocó es invitation_invalid');
select pg_temp.act_reset();
-- Una caducada sin revocar da invitation_expired
update public.invitations set status = 'pending' where id = 'b0000000-0000-4000-8000-000000000002';
select pg_temp.act_as('pro_sin_vinculo');
select is(public.preview_invitation('EXP12345'), '{"ok": false, "error": "invitation_expired"}'::jsonb, 'una invitación caducada es invitation_expired');
select pg_temp.act_reset();
update public.invitations set status = 'expired' where id = 'b0000000-0000-4000-8000-00000000000a';
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.revoke_invitation('b0000000-0000-4000-8000-00000000000a') $$, 'P0001', 'invalid_invitation_state', 'una invitación en estado expired no se revoca');
select pg_temp.act_as('cli_a');
select is((public.preview_invitation('KJ7M2Q9X') ->> 'ok')::boolean, true, 'un cliente ya vinculado también puede ver quién invita');
select pg_temp.act_as('pro_a');
select is((public.preview_invitation('KJ7M2Q9X') ->> 'ok')::boolean, true, 'y un profesional');
select pg_temp.act_reset();
select is((select status::text from public.invitations where id = 'b0000000-0000-4000-8000-000000000009'), 'pending', 'ver una invitación no la gasta');
-- El estado expired (que pondrá un trabajo programado) también da invitation_expired
update public.invitations set status = 'expired' where id = 'b0000000-0000-4000-8000-00000000000a';
select pg_temp.act_as('pro_a');
select is(public.preview_invitation('K0K0K0K0'), '{"ok": false, "error": "invitation_expired"}'::jsonb, 'una invitación en estado expired es invitation_expired');
select pg_temp.act_reset();

-- Limitador: 10 intentos por hora y usuario, compartidos entre preview, redeem y complete_onboarding -------------------
select pg_temp.act_as('73333333-3333-4333-8333-333333333331');
select is(
  (select count(*) from generate_series(1, 10) g where (public.preview_invitation('ZZZZ9999') ->> 'ok') = 'false'),
  10::bigint,
  'los 10 primeros intentos de un usuario se atienden'
);
select throws_ok($$ select public.preview_invitation('ZZZZ9999') $$, 'P0001', 'rate_limited', 'el 11.º intento da rate_limited');
select throws_ok($$ select public.preview_invitation('KJ7M2Q9X') $$, 'P0001', 'rate_limited', 'aunque el código sea bueno, hasta que acabe la hora');
select pg_temp.act_as('73333333-3333-4333-8333-333333333332');
select is((public.preview_invitation('KJ7M2Q9X') ->> 'ok')::boolean, true, 'otro usuario no se ve afectado');
select pg_temp.act_reset();
select is((select hits from private.rate_limits where user_id = '73333333-3333-4333-8333-333333333331' and action = 'invitation_code'), 10, 'el contador se queda en el límite: el intento rechazado no suma');
-- Al cambiar de ventana se vuelve a poder, y se borran las ventanas viejas
update private.rate_limits set window_start = window_start - interval '2 hours' where user_id = '73333333-3333-4333-8333-333333333331' and action = 'invitation_code';
select pg_temp.act_as('73333333-3333-4333-8333-333333333331');
select is((public.preview_invitation('KJ7M2Q9X') ->> 'ok')::boolean, true, 'en la ventana siguiente se vuelve a poder');
select pg_temp.act_reset();
select results_eq(
  $$ select count(*), max(hits) from private.rate_limits where user_id = '73333333-3333-4333-8333-333333333331' and action = 'invitation_code' $$,
  $$ values (1::bigint, 1) $$,
  'y la ventana vieja se borra: solo queda la actual, con un intento'
);
-- Las ventanas empiezan en la hora en punto y en el cambio de día (UTC)
select is(
  (select window_start from private.rate_limits where user_id = '73333333-3333-4333-8333-333333333332' and action = 'invitation_code'),
  date_bin(interval '1 hour', now(), timestamptz '2000-01-01 00:00:00+00'),
  'la ventana por hora empieza en la hora en punto'
);
select is(
  (select window_start from private.rate_limits where user_id = '73333333-3333-4333-8333-333333333332' and action = 'invitation_code_day'),
  date_bin(interval '1 day', now(), timestamptz '2000-01-01 00:00:00+00'),
  'y la diaria, en el cambio de día'
);
-- Además del límite por hora hay uno de 30 al día: 3 horas de 10 intentos y el siguiente da rate_limited
-- (cada hora con una RPC distinta, para que el contador diario también lo compartan las tres)
select pg_temp.act_as('73333333-3333-4333-8333-333333333335');
select is((select count(*) from generate_series(1, 10) g where (public.preview_invitation('ZZZZ9999') ->> 'ok') = 'false'), 10::bigint, 'primera hora: 10 vistas previas');
select pg_temp.act_reset();
update private.rate_limits set window_start = window_start - interval '2 hours' where user_id = '73333333-3333-4333-8333-333333333335' and action = 'invitation_code';
select pg_temp.act_as('73333333-3333-4333-8333-333333333335');
select is((select count(*) from generate_series(1, 10) g where (public.redeem_invitation('ZZZZ9999') ->> 'ok') = 'false'), 10::bigint, 'segunda hora: otros 10 intentos de canje');
select pg_temp.act_reset();
update private.rate_limits set window_start = window_start - interval '2 hours' where user_id = '73333333-3333-4333-8333-333333333335' and action = 'invitation_code';
select pg_temp.act_as('73333333-3333-4333-8333-333333333335');
select is((select count(*) from generate_series(1, 10) g where (public.complete_onboarding('client', 'Cliente', null, 'ZZZZ9999') ->> 'ok') = 'false'), 10::bigint, 'tercera hora: otros 10 altas de cliente');
select pg_temp.act_reset();
update private.rate_limits set window_start = window_start - interval '2 hours' where user_id = '73333333-3333-4333-8333-333333333335' and action = 'invitation_code';
select pg_temp.act_as('73333333-3333-4333-8333-333333333335');
select throws_ok($$ select public.preview_invitation('KJ7M2Q9X') $$, 'P0001', 'rate_limited', 'en una hora nueva, pero con 30 intentos ya en el día, da rate_limited');
select pg_temp.act_reset();
select is((select hits from private.rate_limits where user_id = '73333333-3333-4333-8333-333333333335' and action = 'invitation_code_day'), 30, 'el contador diario se queda en el límite');
-- La ventana diaria dura un día entero (sea cual sea la paridad del día): con el contador de ayer lleno se vuelve a poder, con el
-- de hoy lleno no
insert into private.rate_limits (user_id, action, window_start, hits)
values
  ('73333333-3333-4333-8333-333333333336', 'invitation_code_day', date_bin(interval '1 day', now(), timestamptz '2000-01-01 00:00:00+00') - interval '2 days', 5),
  ('73333333-3333-4333-8333-333333333336', 'invitation_code_day', date_bin(interval '1 day', now(), timestamptz '2000-01-01 00:00:00+00') - interval '1 day', 30),
  ('73333333-3333-4333-8333-333333333337', 'invitation_code_day', date_bin(interval '1 day', now(), timestamptz '2000-01-01 00:00:00+00'), 30);
select pg_temp.act_as('73333333-3333-4333-8333-333333333336');
select is((public.preview_invitation('KJ7M2Q9X') ->> 'ok')::boolean, true, 'con el contador diario de ayer lleno, hoy se vuelve a poder');
select pg_temp.act_as('73333333-3333-4333-8333-333333333337');
select throws_ok($$ select public.preview_invitation('KJ7M2Q9X') $$, 'P0001', 'rate_limited', 'con el de hoy lleno, no');
select pg_temp.act_reset();
select results_eq(
  $$ select window_start, hits from private.rate_limits where user_id = '73333333-3333-4333-8333-333333333336' and action = 'invitation_code_day' order by 1 $$,
  $$ values
       (date_bin(interval '1 day', now(), timestamptz '2000-01-01 00:00:00+00') - interval '1 day', 30),
       (date_bin(interval '1 day', now(), timestamptz '2000-01-01 00:00:00+00'), 1) $$,
  'y de las ventanas diarias solo quedan la de ayer y la de hoy: la de anteayer se borra'
);
-- El cubo es el mismo para las tres RPC: 5 vistas previas y 5 altas de cliente con un código que falla son 10 intentos
select pg_temp.act_as('73333333-3333-4333-8333-333333333333');
select is((select count(*) from generate_series(1, 5) g where (public.preview_invitation('ZZZZ9999') ->> 'ok') = 'false'), 5::bigint, '5 vistas previas fallidas');
select is(
  (select count(*) from generate_series(1, 5) g where (public.complete_onboarding('client', 'Cliente', null, 'ZZZZ9999') ->> 'ok') = 'false'),
  5::bigint,
  'y 5 altas de cliente con un código que falla'
);
select throws_ok($$ select public.preview_invitation('KJ7M2Q9X') $$, 'P0001', 'rate_limited', 'el siguiente intento, de cualquiera de las tres, da rate_limited');
select throws_ok($$ select public.complete_onboarding('client', 'Cliente', null, 'NB000001') $$, 'P0001', 'rate_limited', 'también el de complete_onboarding, aunque el código sea bueno');
select throws_ok($$ select public.redeem_invitation('NB000001') $$, 'P0001', 'rate_limited', 'y el de redeem_invitation: el limitador va antes que la comprobación del rol');
select pg_temp.act_reset();
select is((select role from public.profiles where id = '73333333-3333-4333-8333-333333333333'), null::public.user_role, 'y el usuario sigue sin rol: los intentos fallidos no escribieron nada');
select is((select status::text from public.invitations where id = 'b0000000-0000-4000-8000-000000000004'), 'pending', 'ni gastaron la invitación');

-- redeem_invitation ----------------------------------------------------------------------------------------------------
select pg_temp.act_as('74444444-4444-4444-8444-444444444441');
select results_eq(
  $$ select r ->> 'ok', r ->> 'professional_id' from (select public.redeem_invitation('BBBB2222') as r) s $$,
  $$ values ('true'::text, '22222222-2222-4222-8222-222222222222'::text) $$,
  'un cliente sin vínculo canjea un código y queda vinculado con pro-b'
);
select pg_temp.act_reset();
select results_eq(
  $$ select professional_id, client_id, status::text collate "default", invitation_id, started_at is not null, ended_at is null
     from public.client_links where client_id = '74444444-4444-4444-8444-444444444441' $$,
  $$ values ('22222222-2222-4222-8222-222222222222'::uuid, '74444444-4444-4444-8444-444444444441'::uuid, 'active'::text, 'b0000000-0000-4000-8000-000000000003'::uuid, true, true) $$,
  'el vínculo es activo y nace de esa invitación'
);
select results_eq(
  $$ select status::text collate "default", redeemed_by, redeemed_at is not null from public.invitations where id = 'b0000000-0000-4000-8000-000000000003' $$,
  $$ values ('redeemed'::text, '74444444-4444-4444-8444-444444444441'::uuid, true) $$,
  'la invitación queda canjeada por ese cliente'
);
select pg_temp.act_as('74444444-4444-4444-8444-444444444441');
select is((select count(*) from public.professional_profiles where user_id = '22222222-2222-4222-8222-222222222222'), 0::bigint, 'el cliente recién vinculado NO lee el perfil profesional de su profesional (migración 030)');
select is(public.redeem_invitation('RDM00001'), '{"ok": false, "error": "already_linked"}'::jsonb, 'con un vínculo abierto no se canjea otro código: already_linked');
select pg_temp.act_as('74444444-4444-4444-8444-444444444442');
select is(public.redeem_invitation('BBBB2222'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'un código ya canjeado no sirve a otro cliente');
select is(public.redeem_invitation('REVK0001'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'ni uno revocado');
select is(public.redeem_invitation('EXP12345'), '{"ok": false, "error": "invitation_expired"}'::jsonb, 'ni uno caducado: invitation_expired');
select is(public.redeem_invitation('ZZZZ9999'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'ni uno que no existe');
select pg_temp.act_reset();
select is((select count(*) from public.client_links where client_id = '74444444-4444-4444-8444-444444444442'), 0::bigint, 'los intentos fallidos no dejan ningún vínculo');
select pg_temp.act_as('74444444-4444-4444-8444-444444444442');
select results_eq(
  $$ select r ->> 'ok', r ->> 'professional_id' from (select public.redeem_invitation('rdm0-0001') as r) s $$,
  $$ values ('true'::text, '11111111-1111-4111-8111-111111111111'::text) $$,
  'el otro cliente canjea un código bueno (escrito en minúsculas y con guion)'
);
-- Un cruce con otro canje del mismo cliente (se simula con un disparador temporal que lanza la violación del índice único)
select pg_temp.act_reset();
create function public.zz_sim_dup() returns trigger language plpgsql as $f$
begin
  raise unique_violation using message = 'simulated duplicate';
end;
$f$;
create trigger zz_sim_dup before insert on public.client_links for each row execute function public.zz_sim_dup();
select pg_temp.act_as('76666666-6666-4666-8666-666666666661');
select is(public.redeem_invitation('SYM00001'), '{"ok": false, "error": "already_linked"}'::jsonb, 'si el vínculo se cruza con otro, already_linked');
select pg_temp.act_reset();
drop trigger zz_sim_dup on public.client_links;
drop function public.zz_sim_dup();
select is((select status::text from public.invitations where id = 'b0000000-0000-4000-8000-00000000000c'), 'pending', 'y la invitación no se gasta');
select is((select count(*) from public.client_links where client_id = '76666666-6666-4666-8666-666666666661'), 0::bigint, 'ni queda un vínculo');
select pg_temp.act_as('pro_a');
select is(public.redeem_invitation('KJ7M2Q9X'), '{"ok": false, "error": "forbidden"}'::jsonb, 'un profesional no canjea códigos: forbidden');
select pg_temp.act_as('cli_sin_rol');
select is(public.redeem_invitation('KJ7M2Q9X'), '{"ok": false, "error": "forbidden"}'::jsonb, 'quien no ha completado el alta, tampoco: forbidden');
select pg_temp.act_reset();
select is((select status::text from public.invitations where id = 'b0000000-0000-4000-8000-000000000009'), 'pending', 'y esas invitaciones siguen pendientes');

-- complete_onboarding: profesional ---------------------------------------------------------------------------------------
select pg_temp.act_as('71111111-1111-4111-8111-111111111111');
select is(
  public.complete_onboarding('professional', 'Ana Pérez', array['nutrition', 'training']::public.specialty[], null, 'es-ES', 'Europe/Madrid'),
  '{"ok": true, "role": "professional"}'::jsonb,
  'un usuario sin rol se da de alta como profesional'
);
select pg_temp.act_reset();
select results_eq(
  $$ select role::text collate "default", full_name, locale, timezone, onboarding_completed_at is not null from public.profiles where id = '71111111-1111-4111-8111-111111111111' $$,
  $$ values ('professional'::text, 'Ana Pérez'::text, 'es-ES'::text, 'Europe/Madrid'::text, true) $$,
  'el perfil queda con el rol, el nombre, el idioma, la zona horaria y la fecha de fin del alta'
);
select results_eq(
  $$ select specialties::text from public.professional_profiles where user_id = '71111111-1111-4111-8111-111111111111' $$,
  $$ values ('{nutrition,training}'::text) $$,
  'y su perfil profesional con las especialidades'
);
select pg_temp.act_as('71111111-1111-4111-8111-111111111111');
select throws_ok($$ select public.complete_onboarding('professional', 'Otra vez', array['nutrition']::public.specialty[]) $$, 'P0001', 'already_onboarded', 'el rol se fija una sola vez: already_onboarded');
select throws_ok($$ select public.complete_onboarding('client', 'Otra vez', null, 'KJ7M2Q9X') $$, 'P0001', 'already_onboarded', 'ni se cambia a cliente');
select pg_temp.act_as('71111111-1111-4111-8111-111111111112');
select is(public.complete_onboarding('professional', 'Berta', array['training']::public.specialty[], null, 'ca-ES', 'Atlantic/Canary') ->> 'ok', 'true', 'otro profesional, con idioma y zona horaria propios');
select pg_temp.act_reset();
select results_eq(
  $$ select locale, timezone from public.profiles where id = '71111111-1111-4111-8111-111111111112' $$,
  $$ values ('ca-ES'::text, 'Atlantic/Canary'::text) $$,
  'se guardan'
);
select pg_temp.act_as('71111111-1111-4111-8111-111111111115');
select is(public.complete_onboarding('professional', '  Eli  ', array['nutrition', 'training', 'nutrition']::public.specialty[]) ->> 'ok', 'true', 'las especialidades repetidas se quitan y el nombre se recorta');
select pg_temp.act_reset();
select results_eq(
  $$ select pr.full_name, pp.specialties::text from public.profiles pr join public.professional_profiles pp on pp.user_id = pr.id where pr.id = '71111111-1111-4111-8111-111111111115' $$,
  $$ values ('Eli'::text, '{nutrition,training}'::text) $$,
  'se guardan "Eli" y las dos especialidades una sola vez'
);
select pg_temp.act_as('71111111-1111-4111-8111-111111111114');
select is(public.complete_onboarding('professional', 'Carla', array['nutrition']::public.specialty[], 'NB000003') ->> 'ok', 'true', 'un profesional que manda un código lo ignora');
select pg_temp.act_reset();
select results_eq(
  $$ select locale, timezone from public.profiles where id = '71111111-1111-4111-8111-111111111114' $$,
  $$ values ('es-ES'::text, 'Europe/Madrid'::text) $$,
  'sin idioma ni zona horaria se quedan los de por defecto'
);
select is((select status::text from public.invitations where id = 'b0000000-0000-4000-8000-000000000006'), 'pending', 'y la invitación sigue pendiente');
select is((select count(*) from private.rate_limits where user_id = '71111111-1111-4111-8111-111111111114'), 0::bigint, 'el alta de un profesional no gasta intentos del limitador');
-- Datos que no valen: salen los errores de las restricciones y no se escribe nada
select pg_temp.act_as('71111111-1111-4111-8111-111111111113');
select throws_ok($$ select public.complete_onboarding('professional', 'Dani', array[]::public.specialty[]) $$, '23514', 'new row for relation "professional_profiles" violates check constraint "professional_profiles_specialties_valid"', 'las especialidades no pueden estar vacías');
select throws_ok($$ select public.complete_onboarding('professional', E'Dani\u202e', array['nutrition']::public.specialty[]) $$, '23514', 'invalid_onboarding', 'el nombre no admite marcas de dirección del texto');
select throws_ok($$ select public.complete_onboarding('professional', E'Da\tni', array['nutrition']::public.specialty[]) $$, '23514', 'invalid_onboarding', 'ni caracteres de control');
select throws_ok($$ select public.complete_onboarding('professional', 'Dani') $$, '23502', 'null value in column "specialties" of relation "professional_profiles" violates not-null constraint', 'ni faltar');
select throws_ok($$ select public.complete_onboarding('professional', 'Dani', array['nutrition']::public.specialty[], null, null, 'Marte/Fobos') $$, '23514', 'invalid time zone', 'la zona horaria tiene que existir');
select throws_ok($$ select public.complete_onboarding('professional', 'Dani', array['nutrition']::public.specialty[], null, 'es_ES') $$, '23514', 'new row for relation "profiles" violates check constraint "profiles_locale_format"', 'el idioma tiene formato es-ES');
select throws_ok($$ select public.complete_onboarding('professional', ' ', array['nutrition']::public.specialty[]) $$, '23514', 'new row for relation "profiles" violates check constraint "profiles_full_name_valid"', 'el nombre no puede estar en blanco');
select throws_ok($$ select public.complete_onboarding('professional', null, array['nutrition']::public.specialty[]) $$, '23514', 'invalid_onboarding', 'ni faltar');
select throws_ok($$ select public.complete_onboarding(null, 'Dani', array['nutrition']::public.specialty[]) $$, '23514', 'invalid_onboarding', 'el rol tampoco');
select pg_temp.act_reset();
select results_eq(
  $$ select role::text collate "default", onboarding_completed_at is null from public.profiles where id = '71111111-1111-4111-8111-111111111113' $$,
  $$ values (null::text, true) $$,
  'después de tantos errores el usuario sigue sin rol y puede volver a intentarlo'
);
select is((select count(*) from public.professional_profiles where user_id = '71111111-1111-4111-8111-111111111113'), 0::bigint, 'y sin perfil profesional');

-- create_invitation: el tope de 50 pendientes vigentes
-- (una caducada y una canjeada no cuentan para el tope)
insert into public.invitations (professional_id, code, created_at, expires_at)
values ('71111111-1111-4111-8111-111111111111', private.generate_invitation_code(), now() - interval '10 days', now() - interval '3 days');
insert into public.invitations (professional_id, code, status, redeemed_by, redeemed_at)
values ('71111111-1111-4111-8111-111111111111', private.generate_invitation_code(), 'redeemed', '74444444-4444-4444-8444-444444444441', now());
insert into public.invitations (professional_id, code)
select '71111111-1111-4111-8111-111111111111', private.generate_invitation_code() from generate_series(1, 49);
select pg_temp.act_as('71111111-1111-4111-8111-111111111111');
select lives_ok($$ select public.create_invitation() $$, 'con 49 pendientes se crea la 50.ª');
select throws_ok($$ select public.create_invitation() $$, 'P0001', 'too_many_invitations', 'con 50 pendientes vigentes no se crea otra');
select pg_temp.act_reset();
update public.invitations set status = 'revoked' where id = (select id from public.invitations where professional_id = '71111111-1111-4111-8111-111111111111' and status = 'pending' and expires_at > now() order by id limit 1);
select pg_temp.act_as('71111111-1111-4111-8111-111111111111');
select lives_ok($$ select public.create_invitation() $$, 'al revocar una se vuelve a poder');
select pg_temp.act_reset();

-- complete_onboarding: cliente ----------------------------------------------------------------------------------------------
select pg_temp.act_as('72222222-2222-4222-8222-222222222221');
select results_eq(
  $$ select r ->> 'ok', r ->> 'role', r ->> 'professional_id' from (select public.complete_onboarding('client', 'Eva López', null, 'nb00-0001') as r) s $$,
  $$ values ('true'::text, 'client'::text, '11111111-1111-4111-8111-111111111111'::text) $$,
  'un usuario sin rol se da de alta como cliente con un código válido (en minúsculas y con guion)'
);
select is((select count(*) from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111'), 0::bigint, 'y no lee el perfil profesional de su profesional (migración 030)');
select throws_ok($$ select public.complete_onboarding('client', 'Otra vez', null, 'NB000002') $$, 'P0001', 'already_onboarded', 'el alta no se repite: already_onboarded');
select pg_temp.act_reset();
select results_eq(
  $$ select role::text collate "default", full_name, onboarding_completed_at is not null from public.profiles where id = '72222222-2222-4222-8222-222222222221' $$,
  $$ values ('client'::text, 'Eva López'::text, true) $$,
  'el perfil queda con el rol de cliente, el nombre y la fecha de fin del alta'
);
select results_eq(
  $$ select professional_id, status::text collate "default", invitation_id, started_at is not null from public.client_links where client_id = '72222222-2222-4222-8222-222222222221' $$,
  $$ values ('11111111-1111-4111-8111-111111111111'::uuid, 'active'::text, 'b0000000-0000-4000-8000-000000000004'::uuid, true) $$,
  'el vínculo es activo y nace de esa invitación'
);
select results_eq(
  $$ select status::text collate "default", redeemed_by from public.invitations where id = 'b0000000-0000-4000-8000-000000000004' $$,
  $$ values ('redeemed'::text, '72222222-2222-4222-8222-222222222221'::uuid) $$,
  'y la invitación queda canjeada'
);
-- Un código bueno con unos datos de perfil que no valen no escribe nada, gasta el intento y se puede volver a intentar
select pg_temp.act_as('72222222-2222-4222-8222-222222222223');
select is(public.complete_onboarding('client', ' ', null, 'NB000003'), '{"ok": false, "error": "invalid_onboarding"}'::jsonb, 'un nombre en blanco con un código bueno da invalid_onboarding');
select is(public.complete_onboarding('client', 'Gus', null, 'NB000003', null, 'Marte/Fobos'), '{"ok": false, "error": "invalid_onboarding"}'::jsonb, 'y una zona horaria que no existe');
select pg_temp.act_reset();
select results_eq(
  $$ select role::text collate "default", onboarding_completed_at is null from public.profiles where id = '72222222-2222-4222-8222-222222222223' $$,
  $$ values (null::text, true) $$,
  'el usuario sigue sin rol'
);
select is((select status::text from public.invitations where id = 'b0000000-0000-4000-8000-000000000006'), 'pending', 'la invitación sigue pendiente');
select is((select hits from private.rate_limits where user_id = '72222222-2222-4222-8222-222222222223' and action = 'invitation_code'), 2, 'pero los dos intentos contaron (no se puede probar un código sin gastar intentos)');
select pg_temp.act_as('72222222-2222-4222-8222-222222222223');
select is((public.complete_onboarding('client', 'Gus', null, 'NB000003') ->> 'ok')::boolean, true, 'con datos buenos se da de alta con ese mismo código');
select pg_temp.act_reset();
-- Un código que falla no escribe nada y se puede volver a intentar
select pg_temp.act_as('72222222-2222-4222-8222-222222222222');
select is(public.complete_onboarding('client', 'Félix', null, null), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'un cliente sin código no se da de alta: invitation_invalid');
select is(public.complete_onboarding('client', 'Félix', null, ''), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'ni con un código vacío');
select is(public.complete_onboarding('client', 'Félix', null, 'ZZZZ9999'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'ni con uno que no existe');
select is(public.complete_onboarding('client', 'Félix', null, 'REVK0001'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'ni con uno revocado');
select is(public.complete_onboarding('client', 'Félix', null, 'WXYZ6789'), '{"ok": false, "error": "invitation_invalid"}'::jsonb, 'ni con uno ya canjeado');
select is(public.complete_onboarding('client', 'Félix', null, 'EXP12345'), '{"ok": false, "error": "invitation_expired"}'::jsonb, 'ni con uno caducado: invitation_expired');
select pg_temp.act_reset();
select results_eq(
  $$ select role::text collate "default", onboarding_completed_at is null from public.profiles where id = '72222222-2222-4222-8222-222222222222' $$,
  $$ values (null::text, true) $$,
  'tras seis intentos fallidos sigue sin rol'
);
select is((select count(*) from public.client_links where client_id = '72222222-2222-4222-8222-222222222222'), 0::bigint, 'y sin vínculo');
select is((select status::text from public.invitations where id = 'b0000000-0000-4000-8000-000000000005'), 'pending', 'la invitación que quería usar sigue pendiente');
select is((select hits from private.rate_limits where user_id = '72222222-2222-4222-8222-222222222222' and action = 'invitation_code'), 6, 'los seis intentos fallidos contaron (se confirman porque la RPC devuelve el resultado en vez de lanzar)');
select pg_temp.act_as('72222222-2222-4222-8222-222222222222');
select is((public.complete_onboarding('client', 'Félix', null, 'NB000002') ->> 'ok')::boolean, true, 'y con un código bueno se da de alta a la séptima');
select pg_temp.act_reset();
select is((select hits from private.rate_limits where user_id = '72222222-2222-4222-8222-222222222222' and action = 'invitation_code'), 7, 'que también cuenta');
-- Quien no tiene perfil o sesión
select pg_temp.act_as('anon');
select throws_ok($$ select public.complete_onboarding('professional', 'Anónimo', array['nutrition']::public.specialty[]) $$, '42501', 'permission denied for function complete_onboarding', 'anon no se da de alta');
select pg_temp.act_as('77777777-7777-4777-8777-777777777777');
select throws_ok($$ select public.complete_onboarding('professional', 'Fantasma', array['nutrition']::public.specialty[]) $$, '42501', 'forbidden', 'un usuario sin perfil no se da de alta: forbidden');
select pg_temp.act_reset();
-- Un atacante que prueba códigos en el alta: el 11.º intento da rate_limited y sigue sin rol
select pg_temp.act_as('73333333-3333-4333-8333-333333333334');
select is(
  (select count(*) from generate_series(1, 10) g where (public.complete_onboarding('client', 'Intruso', null, 'ZZZZ9999') ->> 'ok') = 'false'),
  10::bigint,
  'diez intentos de alta como cliente con códigos que no existen'
);
select throws_ok($$ select public.complete_onboarding('client', 'Intruso', null, 'NB000001') $$, 'P0001', 'rate_limited', 'el 11.º da rate_limited');
select pg_temp.act_reset();
select is((select role from public.profiles where id = '73333333-3333-4333-8333-333333333334'), null::public.user_role, 'y sigue sin rol');

-- end_link ---------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_b');
select throws_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, '42501', 'forbidden', 'pro-b no termina el vínculo de pro-a con cli-a');
select pg_temp.act_as('cli_b');
select throws_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, '42501', 'forbidden', 'cli-b tampoco');
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, '42501', 'forbidden', 'ni un profesional sin vínculo');
select throws_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-0000000000ff') $$, '42501', 'forbidden', 'un vínculo que no existe da el mismo error que uno ajeno');
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select status::text collate "default", ended_by, ended_at is not null from public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$,
  $$ values ('ended'::text, '44444444-4444-4444-8444-444444444444'::uuid, true) $$,
  'cli-a termina su vínculo con pro-a'
);
select pg_temp.act_reset();
select results_eq(
  $$ select id, status::text collate "default" from public.plans where client_id = '44444444-4444-4444-8444-444444444444' order by 1 $$,
  $$
    values
      ('10000000-0000-4000-8000-000000000010'::uuid, 'archived'::text),
      ('10000000-0000-4000-8000-000000000020'::uuid, 'archived'::text),
      ('10000000-0000-4000-8000-000000000030'::uuid, 'draft'::text)
  $$,
  'los planes activos del par se archivan y el borrador se queda'
);
select is(
  (select count(*) from public.plans where id in ('10000000-0000-4000-8000-000000000110', '10000000-0000-4000-8000-000000000120', '10000000-0000-4000-8000-000000000130') and status = 'active'),
  3::bigint,
  'los planes de otros pares no se tocan (los de cli-b, los de otro cliente de pro-a y los de otro profesional de otro cliente)'
);
select pg_temp.act_as('pro_a');
select is((select count(*) from public.profiles where id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'pro-a ya no lee el perfil de cli-a');
select is((select count(*) from public.plans where client_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'ni ve ya los planes de cli-a');
select throws_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000030') $$, '42501', 'not_linked', 'ni publica su borrador: not_linked');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111'), 0::bigint, 'cli-a sigue sin leer el perfil profesional de pro-a');
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select ended_by, status::text collate "default" from public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid, 'ended'::text) $$,
  'terminar un vínculo ya terminado lo devuelve sin cambios (sigue figurando quien lo terminó)'
);
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans), 2::bigint, 'cli-a conserva sus planes (archivados) tras terminar el vínculo');
select pg_temp.act_reset();
-- Una de las partes termina un vínculo pendiente
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text collate "default", ended_by from public.end_link((select id from public.client_links where client_id = '75555555-5555-4555-8555-555555555551')) $$,
  $$ values ('ended'::text, '11111111-1111-4111-8111-111111111111'::uuid) $$,
  'pro-a termina un vínculo que seguía pendiente'
);
select pg_temp.act_as('pro_b');
select results_eq(
  $$ select status::text collate "default", ended_by from public.end_link('dddddddd-dddd-4ddd-8ddd-ddddddddddd1') $$,
  $$ values ('ended'::text, '22222222-2222-4222-8222-222222222222'::uuid) $$,
  'pro-b termina su vínculo con cli-b'
);
select pg_temp.act_reset();
select results_eq(
  $$ select id, status::text collate "default" from public.plans where id in ('10000000-0000-4000-8000-000000000120', '10000000-0000-4000-8000-000000000130') order by 1 $$,
  $$ values ('10000000-0000-4000-8000-000000000120'::uuid, 'archived'::text), ('10000000-0000-4000-8000-000000000130'::uuid, 'active'::text) $$,
  'al terminar el vínculo pendiente de pro-a con 7555…1 se archiva el plan de pro-a, no el de pro-b'
);
select is((select status::text from public.plans where id = '10000000-0000-4000-8000-000000000110'), 'archived', 'y su plan activo con cli-b se archiva');
-- Tras terminar, el cliente puede vincularse con otro profesional
select pg_temp.act_as('cli_a');
select is((public.redeem_invitation('BC000001') ->> 'ok')::boolean, true, 'cli-a canjea un código de pro-b y vuelve a tener un vínculo');
select pg_temp.act_reset();
select results_eq(
  $$ select professional_id, status::text collate "default" from public.client_links where client_id = '44444444-4444-4444-8444-444444444444' and status <> 'ended' $$,
  $$ values ('22222222-2222-4222-8222-222222222222'::uuid, 'active'::text) $$,
  'el vínculo nuevo es activo y el único abierto de cli-a'
);
-- El siguiente profesional publica su plan sin chocar con el del anterior (que ya está archivado)
select pg_temp.act_as('pro_b');
select lives_ok($$ insert into public.plans (professional_id, client_id, kind, name) values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta de pro-b') $$, 'pro-b crea un plan para cli-a');
select lives_ok($$ insert into public.plan_days (plan_id, position) select id, 1 from public.plans where name = 'Dieta de pro-b' $$, 'con un día');
select lives_ok($$ insert into public.diet_meals (plan_day_id, position, meal_type) select d.id, 1, 'lunch' from public.plan_days d join public.plans p on p.id = d.plan_id where p.name = 'Dieta de pro-b' $$, 'una comida');
select lives_ok($$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) select m.id, 1, 'f0000000-0000-4000-8000-000000000001', 150 from public.diet_meals m join public.plans p on p.id = m.plan_id where p.name = 'Dieta de pro-b' $$, 'y un ítem');
select is((select status::text from public.publish_plan((select id from public.plans where name = 'Dieta de pro-b'))), 'active', 'pro-b publica el plan: queda activo');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.plans where status = 'active' and kind = 'diet'), 1::bigint, 'cli-a ve una sola dieta activa: la de pro-b');
select pg_temp.act_reset();

-- anon y sesiones sin usuario ---------------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select public.create_invitation() $$, '42501', 'permission denied for function create_invitation', 'anon no crea invitaciones');
select throws_ok($$ select public.revoke_invitation('b0000000-0000-4000-8000-000000000009') $$, '42501', 'permission denied for function revoke_invitation', 'anon no revoca invitaciones');
select throws_ok($$ select public.preview_invitation('KJ7M2Q9X') $$, '42501', 'permission denied for function preview_invitation', 'anon no ve invitaciones');
select throws_ok($$ select public.redeem_invitation('KJ7M2Q9X') $$, '42501', 'permission denied for function redeem_invitation', 'anon no canjea invitaciones');
select throws_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, '42501', 'permission denied for function end_link', 'anon no termina vínculos');
select pg_temp.act_reset();
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.create_invitation() $$, '42501', 'forbidden', 'sin usuario en el JWT no se crean invitaciones');
select throws_ok($$ select public.revoke_invitation('b0000000-0000-4000-8000-000000000009') $$, '42501', 'forbidden', 'ni se revocan');
select throws_ok($$ select public.preview_invitation('KJ7M2Q9X') $$, '42501', 'forbidden', 'ni se ven');
select throws_ok($$ select public.redeem_invitation('KJ7M2Q9X') $$, '42501', 'forbidden', 'ni se canjean');
select throws_ok($$ select public.complete_onboarding('professional', 'Nadie', array['nutrition']::public.specialty[]) $$, '42501', 'forbidden', 'ni se da de alta');
select throws_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, '42501', 'forbidden', 'ni se terminan vínculos');
reset role;

-- Los intentos del limitador se borran con el usuario
select is((select count(*) from private.rate_limits where user_id = '73333333-3333-4333-8333-333333333332'), 2::bigint, 'el usuario tenía dos ventanas en el limitador (la de la hora y la del día)');
delete from auth.users where id = '73333333-3333-4333-8333-333333333332';
select is((select count(*) from private.rate_limits where user_id = '73333333-3333-4333-8333-333333333332'), 0::bigint, 'y se borra con él');

-- Si el generador repitiese un código que ya existe (se simula con un generador que choca las primeras N veces: una secuencia
-- temporal cuenta las llamadas, porque un contador en una tabla o en un parámetro se deshace con cada intento fallido), la RPC
-- lo reintenta hasta cinco veces en total y después da conflict sin dejar nada a medias
create temp sequence sim_calls;
create temp table sim_cfg (collisions integer not null);
insert into sim_cfg values (2);
create or replace function private.generate_invitation_code() returns text language plpgsql as $f$
declare
  n integer := nextval('pg_temp.sim_calls');
begin
  if n > 20 then
    raise exception 'sim_runaway';
  end if;
  return case when n <= (select collisions from pg_temp.sim_cfg) then 'KJ7M2Q9X' else 'SYM' || lpad(n::text, 5, '0') end;
end;
$f$;
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'sim1', (public.create_invitation()).id $$, 'si el código choca dos veces, create_invitation lo reintenta y crea la invitación');
select pg_temp.act_reset();
select is((select code from public.invitations where id = pg_temp.id_of('sim1')), 'SYM00003', 'con el tercer código');
select is((select last_value from pg_temp.sim_calls), 3::bigint, 'tras tres llamadas al generador');
select setval('pg_temp.sim_calls', 1, false);
update sim_cfg set collisions = 4;
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into pg_temp.ids select 'sim2', (public.create_invitation()).id $$, 'si choca cuatro veces, el quinto intento todavía vale');
select pg_temp.act_reset();
select is((select code from public.invitations where id = pg_temp.id_of('sim2')), 'SYM00005', 'con el quinto código');
select is((select last_value from pg_temp.sim_calls), 5::bigint, 'tras cinco llamadas al generador');
select setval('pg_temp.sim_calls', 1, false);
update sim_cfg set collisions = 100;
select pg_temp.act_as('pro_a');
select throws_ok($$ select public.create_invitation() $$, '23505', 'conflict', 'si el código se repite cinco veces, create_invitation da conflict');
select pg_temp.act_reset();
select is((select last_value from pg_temp.sim_calls), 5::bigint, 'tras exactamente cinco llamadas al generador');
select is((select count(*) from public.invitations where code = 'KJ7M2Q9X'), 1::bigint, 'y no crea ninguna invitación repetida');

select * from finish();
rollback;
