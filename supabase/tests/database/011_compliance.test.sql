-- Migración 011 (T1.10): consentimientos, registro de accesos, borrado de cuenta, exportaciones y configuración.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   fotos de progreso (81…N): 01 y 02 de cli-a y 03 de cli-b (para la lectura del profesional con consentimiento)
--   usuarios nuevos sin rol: 7aaa…1 (el límite de record_consent), 7aaa…2 y 7aaa…3 (su ventana horaria)
begin;

\ir support/harness.psql

select plan(177);

select pg_temp.setup_actors();

create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
grant execute on function pg_temp.today() to public;
create function pg_temp.affected(p_sql text) returns bigint language plpgsql as $f$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end;
$f$;
grant execute on function pg_temp.affected(text) to public;

select pg_temp.new_user('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
select pg_temp.new_user('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
select pg_temp.new_user('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3');

insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
select p.id, p.client_id, pg_temp.today(), p.pose::public.photo_pose, p.client_id::text || '/' || p.id::text || '.jpg', 1200, 1600, 400000
from (values
  ('81000000-0000-4000-8000-000000000001'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'front'),
  ('81000000-0000-4000-8000-000000000002'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'side'),
  ('81000000-0000-4000-8000-000000000003'::uuid, '55555555-5555-4555-8555-555555555555'::uuid, 'front')
) as p(id, client_id, pose);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_table('public', 'consents', 'existe consents');
select has_table('public', 'access_logs', 'existe access_logs');
select has_table('public', 'deletion_requests', 'existe deletion_requests');
select has_table('public', 'data_exports', 'existe data_exports');
select has_table('public', 'app_config', 'existe app_config');
select has_view('public', 'current_consents', 'existe la vista current_consents');
select ok(
  (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'public.current_consents'::regclass),
  'current_consents es security_invoker: respeta la RLS de consents'
);
select is(
  (select count(*) from pg_class where oid in (
    'public.consents'::regclass, 'public.access_logs'::regclass, 'public.deletion_requests'::regclass,
    'public.data_exports'::regclass, 'public.app_config'::regclass
  ) and relrowsecurity),
  5::bigint,
  'RLS activado en las cinco tablas'
);

-- Permisos: anon y service_role, ninguno; authenticated, solo leer (la API no escribe nada de esto)
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default", privilege_type::text collate "default"
    from information_schema.table_privileges
    where table_schema = 'public'
      and table_name in ('consents', 'access_logs', 'deletion_requests', 'data_exports', 'app_config', 'current_consents')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3
  $$,
  $$
    values
      ('authenticated', 'access_logs', 'SELECT'), ('authenticated', 'app_config', 'SELECT'), ('authenticated', 'consents', 'SELECT'),
      ('authenticated', 'current_consents', 'SELECT'), ('authenticated', 'data_exports', 'SELECT'), ('authenticated', 'deletion_requests', 'SELECT')
  $$,
  'permisos de tabla: lista cerrada (nada para anon ni service_role, y la API solo lee)'
);
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default", column_name::text collate "default", privilege_type::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name in ('consents', 'access_logs', 'deletion_requests', 'data_exports', 'app_config', 'current_consents')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3, 4
  $$,
  $$
    select 'authenticated', col.table_name::text collate "default", col.column_name::text collate "default", 'SELECT'
    from information_schema.columns col
    where col.table_schema = 'public'
      and col.table_name in ('consents', 'access_logs', 'deletion_requests', 'data_exports', 'app_config', 'current_consents')
    order by 1, 2, 3, 4
  $$,
  'permisos por columna: solo lectura de todas'
);
select policies_are('public', 'consents', array['consents_select_own'], 'políticas de consents');
select policies_are('public', 'access_logs', array['access_logs_select_subject'], 'políticas de access_logs');
select policies_are('public', 'deletion_requests', array['deletion_requests_select_own'], 'políticas de deletion_requests');
select policies_are('public', 'data_exports', array['data_exports_select_own'], 'políticas de data_exports');
select policies_are('public', 'app_config', array['app_config_select'], 'políticas de app_config');
select policies_are('public', 'progress_photos', array['progress_photos_select', 'progress_photos_insert_own', 'progress_photos_delete_own'], 'progress_photos: una sola política de lectura (la del profesional con consentimiento incluida)');

select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute'),
           p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname = 'record_consent')
       or (n.nspname = 'private' and p.proname in ('record_consent', 'my_photo_client_ids', 'protect_consent', 'protect_access_log'))
    order by 1, 2
  $$,
  $$
    values
      ('private', 'my_photo_client_ids', false, true, false, true, 'search_path=""'),
      ('private', 'protect_access_log', false, false, false, false, 'search_path=""'),
      ('private', 'protect_consent', false, false, false, false, 'search_path=""'),
      ('private', 'record_consent', false, true, false, true, 'search_path=""'),
      ('public', 'record_consent', false, true, false, false, 'search_path=""')
  $$,
  'EXECUTE y SECURITY DEFINER de las funciones de cumplimiento: lista cerrada, todas con search_path vacío'
);
select results_eq(
  $$
    select c.relname::text collate "default", t.tgname::text collate "default",
           (t.tgtype & 2) <> 0 as before_row, (t.tgtype & 4) <> 0 as on_insert, (t.tgtype & 16) <> 0 as on_update, (t.tgtype & 8) <> 0 as on_delete
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
      and c.relname in ('consents', 'access_logs', 'deletion_requests', 'data_exports', 'app_config')
    order by 1, 2
  $$,
  $$
    values
      ('access_logs', 'access_logs_protect', true, false, true, false),
      ('app_config', 'app_config_set_updated_at', true, false, true, false),
      ('consents', 'consents_protect', true, false, true, false)
  $$,
  'triggers de cumplimiento: lista cerrada (consents y access_logs no se editan; los borra la retención o la cascada)'
);

-- consents: record_consent -------------------------------------------------------------------------------------------------
-- Aquí se cuentan las filas: se parte de cero, sin las que da el arnés para vincular a los clientes.
select pg_temp.act_reset();
delete from public.consents;
create temp table cons (k text primary key, id bigint);
grant select, insert on table pg_temp.cons to public;
create function pg_temp.cons_id(p_k text) returns bigint language sql stable as $f$ select id from pg_temp.cons where k = p_k $f$;
grant execute on function pg_temp.cons_id(text) to public;

select pg_temp.act_as('cli_a');
select results_eq(
  $$ select user_id, purpose::text collate "default", granted, policy_version::text collate "default", source::text collate "default", text_hash is null, granted_at = now()
     from public.record_consent('health_data', true, '1.0') $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid, 'health_data'::text, true, '1.0'::text, 'app'::text, true, true) $$,
  'cli-a registra su consentimiento de datos de salud'
);
select lives_ok($$ insert into pg_temp.cons select 'hd1', max(id) from public.consents where purpose = 'health_data' $$, 'se anota su id');
select is((select id from public.record_consent('health_data', true, '1.0')), pg_temp.cons_id('hd1'), 'repetir lo vigente devuelve la misma fila');
select is((select count(*) from public.consents where purpose = 'health_data'), 1::bigint, 'y no crea otra');
select isnt((select id from public.record_consent('health_data', true, '1.1')), pg_temp.cons_id('hd1'), 'con otra versión del texto sí es una fila nueva');
select is((select count(*) from public.consents where purpose = 'health_data'), 2::bigint, 'son dos');
select is((select granted from public.record_consent('health_data', false, '1.1')), false, 'retirarlo es otra fila, con granted = false');
select is((select granted from public.current_consents where purpose = 'health_data'), false, 'y ahora el vigente es «retirado»');
select is((select status::text from public.client_links where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'ended', 'y termina su vínculo con pro-a (T9.2; el detalle, en 047)');
select is((select granted from public.record_consent('health_data', true, '1.1')), true, 'volver a concederlo es otra fila más');
select is((select count(*) from public.consents where purpose = 'health_data'), 4::bigint, 'son cuatro: nada se edita ni se borra');
-- Las pruebas de las fotos, más abajo, necesitan un vínculo activo: se vincula otra vez
select pg_temp.act_reset();
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '11111111-1111-4111-8111-111111111111', 'NWV00236', 'redeemed', '44444444-4444-4444-8444-444444444444', now());
insert into public.client_links (id, professional_id, client_id, status, invitation_id, started_at)
values ('cccccccc-cccc-4ccc-8ccc-ccccccccccc2', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'active', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', now());
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select granted, source::text collate "default", text_hash::text collate "default" from public.record_consent('analytics', true, '1.0', repeat('a', 64), 'settings') $$,
  $$ values (true, 'settings'::text, repeat('a', 64)) $$,
  'con el hash del texto y desde los ajustes'
);
select lives_ok($$ select public.record_consent('terms', true, '1.0') $$, 'acepta los términos');
select lives_ok($$ select public.record_consent('privacy_policy', true, '1.0') $$, 'y la política de privacidad');
select throws_ok($$ select public.record_consent('terms', false, '1.0') $$, '23514', 'new row for relation "consents" violates check constraint "consents_required_are_granted"', 'los términos no se retiran');
select throws_ok($$ select public.record_consent('privacy_policy', false, '1.0') $$, '23514', 'new row for relation "consents" violates check constraint "consents_required_are_granted"', 'ni la política de privacidad');
select throws_ok($$ select public.record_consent('analytics', true, '') $$, '23514', 'new row for relation "consents" violates check constraint "consents_policy_version_valid"', 'la versión del texto no puede estar vacía');
select throws_ok($$ select public.record_consent('analytics', true, 'a b') $$, '23514', 'new row for relation "consents" violates check constraint "consents_policy_version_valid"', 'ni llevar espacios');
select throws_ok($$ select public.record_consent('analytics', true, repeat('1', 21)) $$, '23514', 'new row for relation "consents" violates check constraint "consents_policy_version_valid"', 'ni pasar de 20 caracteres');
select lives_ok($$ select public.record_consent('analytics', true, repeat('1', 20)) $$, 'pero 20 sí');
select throws_ok($$ select public.record_consent('analytics', true, '..') $$, '23514', 'new row for relation "consents" violates check constraint "consents_policy_version_valid"', 'la versión son números separados por puntos: «..» no');
select throws_ok($$ select public.record_consent('analytics', true, '1.') $$, '23514', 'new row for relation "consents" violates check constraint "consents_policy_version_valid"', 'ni «1.»');
select throws_ok($$ select public.record_consent('analytics', true, '1..0') $$, '23514', 'new row for relation "consents" violates check constraint "consents_policy_version_valid"', 'ni «1..0»');
select throws_ok($$ select public.record_consent('analytics', true, 'v1') $$, '23514', 'new row for relation "consents" violates check constraint "consents_policy_version_valid"', 'ni con letras');
select throws_ok($$ select public.record_consent('analytics', true, '1.0.0.0.0') $$, '23514', 'new row for relation "consents" violates check constraint "consents_policy_version_valid"', 'ni cinco partes');
select lives_ok($$ select public.record_consent('analytics', true, '1.0.0.0') $$, 'cuatro partes sí');
select throws_ok($$ select public.record_consent('analytics', true, '1.0', 'xyz') $$, '23514', 'new row for relation "consents" violates check constraint "consents_text_hash_valid"', 'el hash del texto es un SHA-256 en hexadecimal');
select throws_ok($$ select public.record_consent('analytics', true, '1.0', repeat('A', 64)) $$, '23514', 'new row for relation "consents" violates check constraint "consents_text_hash_valid"', 'en minúsculas');
select throws_ok($$ select public.record_consent('analytics', true, '1.0', repeat('a', 65)) $$, '23514', 'new row for relation "consents" violates check constraint "consents_text_hash_valid"', 'y de 64 caracteres');
select throws_ok($$ select public.record_consent('analytics', true, '1.0', null, 'otra') $$, '23514', 'new row for relation "consents" violates check constraint "consents_source_valid"', 'el origen es uno de los conocidos');
select lives_ok($$ select public.record_consent('analytics', true, '1.0', null, 'onboarding') $$, 'como el alta');
select lives_ok($$ select public.record_consent('analytics', true, '1.0', null, 'web') $$, 'o la web');
select throws_ok($$ select public.record_consent(null, true, '1.0') $$, '23502', 'null value in column "purpose" of relation "consents" violates not-null constraint', 'la finalidad es obligatoria');
select throws_ok($$ select public.record_consent('analytics', null, '1.0') $$, '23502', 'null value in column "granted" of relation "consents" violates not-null constraint', 'concedido o retirado, también');
select throws_ok($$ select public.record_consent('analytics', true, null) $$, '23502', 'null value in column "policy_version" of relation "consents" violates not-null constraint', 'y la versión');
-- La API no escribe consents directamente
select throws_ok($$ insert into public.consents (user_id, purpose, granted, policy_version) values ('44444444-4444-4444-8444-444444444444', 'analytics', true, '1.0') $$, '42501', 'permission denied for table consents', 'cli-a no inserta en consents por la API');
select throws_ok($$ update public.consents set granted = false where purpose = 'health_data' $$, '42501', 'permission denied for table consents', 'ni edita');
select throws_ok($$ delete from public.consents where purpose = 'health_data' $$, '42501', 'permission denied for table consents', 'ni borra');
select pg_temp.act_as('cli_sin_rol');
select lives_ok($$ select public.record_consent('terms', true, '1.0') $$, 'quien no ha completado el alta también acepta los términos');
select is((select source from public.record_consent('analytics', true, '1.0', null, null)), 'app', 'un origen nulo se guarda como «app»');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.record_consent('analytics', true, '1.0') $$, 'un profesional también registra su consentimiento');
select pg_temp.act_as('anon');
select throws_ok($$ select public.record_consent('analytics', true, '1.0') $$, '42501', 'permission denied for function record_consent', 'anon no registra consentimientos');
select throws_ok($$ select 1 from public.consents $$, '42501', 'permission denied for table consents', 'ni lee consents');
select throws_ok($$ select 1 from public.current_consents $$, '42501', 'permission denied for view current_consents', 'ni current_consents');
select pg_temp.act_as('service_role');
select throws_ok($$ select public.record_consent('analytics', true, '1.0') $$, '42501', 'permission denied for function record_consent', 'service_role tampoco');
select throws_ok($$ select 1 from public.consents $$, '42501', 'permission denied for table consents', 'ni lee consents');
select pg_temp.act_reset();
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.record_consent('analytics', true, '1.0') $$, '42501', 'forbidden', 'sin usuario en el JWT no se registra nada');
reset role;
select pg_temp.act_reset();
-- El límite: 30 llamadas por hora
select pg_temp.act_as('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
select is(
  (select count(*) from generate_series(1, 30) g where (public.record_consent('analytics', g % 2 = 0, '1.0')).id is not null),
  30::bigint,
  'un usuario hace 30 llamadas en una hora'
);
select throws_ok($$ select public.record_consent('analytics', true, '1.0') $$, 'P0001', 'rate_limited', 'la 31.ª da rate_limited');
-- La ventana del límite es de una hora: con el contador de la hora anterior lleno se vuelve a poder, con el de esta hora lleno no
select pg_temp.act_reset();
insert into private.rate_limits (user_id, action, window_start, hits)
values
  ('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'record_consent', date_bin(interval '1 hour', now(), timestamptz '2000-01-01 00:00:00+00') - interval '1 hour', 30),
  ('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'record_consent', date_bin(interval '1 hour', now(), timestamptz '2000-01-01 00:00:00+00'), 30);
select pg_temp.act_as('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
select lives_ok($$ select public.record_consent('analytics', true, '1.0') $$, 'con el contador de la hora anterior lleno, esta hora se vuelve a poder');
select pg_temp.act_as('7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3');
select throws_ok($$ select public.record_consent('analytics', true, '1.0') $$, 'P0001', 'rate_limited', 'con el de esta hora lleno, no');
select pg_temp.act_reset();
-- Quién lee qué
select pg_temp.act_as('cli_a');
select is((select count(*) from public.consents), 10::bigint, 'cli-a lee sus diez filas');
select is((select count(*) from public.consents where user_id <> '44444444-4444-4444-8444-444444444444'), 0::bigint, 'y ninguna ajena');
select is((select count(distinct granted_at) from public.consents), 1::bigint, 'todas con la misma hora (una sola transacción): manda la última por su id');
select results_eq(
  $$ select purpose::text collate "default", granted, policy_version::text collate "default" from public.current_consents order by 1 $$,
  $$ values ('analytics'::text, true, '1.0'::text), ('health_data'::text, true, '1.1'::text), ('privacy_policy'::text, true, '1.0'::text), ('terms'::text, true, '1.0'::text) $$,
  'los vigentes de cli-a: la última fila de cada finalidad'
);
select pg_temp.act_as('cli_b');
select is((select count(*) from public.consents), 0::bigint, 'cli-b no lee consentimientos de cli-a (ni tiene)');
select is((select count(*) from public.current_consents), 0::bigint, 'ni en la vista');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.consents), 1::bigint, 'pro-a solo lee el suyo, no los de su cliente');
select is((select count(*) from public.current_consents), 1::bigint, 'ni en la vista');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.consents), 2::bigint, 'quien no ha completado el alta, solo los suyos');
select pg_temp.act_reset();
select throws_ok($$ update public.consents set granted = false where id = pg_temp.cons_id('hd1') $$, '42501', 'consents are append-only', 'ni quien escribe con privilegios edita una fila');
select is(pg_temp.affected($$ delete from public.consents where user_id = '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' $$), 30::bigint, 'pero la retención o la cascada sí las borran');

-- Fotos: el profesional las lee con el consentimiento del cliente ---------------------------------------------------------------
select pg_temp.act_as('pro_a');
select is((select count(*) from public.progress_photos), 0::bigint, 'pro-a no ve fotos: cli-a no ha dado el consentimiento de fotos (aunque sí otros)');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.progress_photos), 2::bigint, 'cli-a ve sus fotos siempre');
select lives_ok($$ select public.record_consent('progress_photos', true, '1.0') $$, 'cli-a concede el consentimiento de fotos');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.progress_photos where client_id = '44444444-4444-4444-8444-444444444444'), 2::bigint, 'pro-a ve las dos fotos de su cliente');
select is((select count(*) from public.progress_photos where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y ninguna de cli-b');
select throws_ok(
  $$ insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
     values ('81000000-0000-4000-8000-0000000000c1', '44444444-4444-4444-8444-444444444444', pg_temp.today(), 'back', '44444444-4444-4444-8444-444444444444/81000000-0000-4000-8000-0000000000c1.jpg', 1200, 1600, 1000) $$,
  '42501', 'new row violates row-level security policy for table "progress_photos"',
  'pero no sube fotos a su nombre'
);
select is(pg_temp.affected($$ delete from public.progress_photos where client_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las borra');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.progress_photos), 0::bigint, 'pro-b no ve nada: ni vinculado a cli-a ni con consentimiento de cli-b');
select pg_temp.act_as('cli_b');
select lives_ok($$ select public.record_consent('progress_photos', true, '1.0') $$, 'cli-b concede el suyo');
select pg_temp.act_as('pro_b');
select results_eq($$ select id from public.progress_photos order by 1 $$, $$ values ('81000000-0000-4000-8000-000000000003'::uuid) $$, 'y pro-b ve la foto de cli-b, solo esa');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.progress_photos), 2::bigint, 'pro-a sigue viendo solo las de cli-a');
select pg_temp.act_as('pro_sin_vinculo');
select is((select count(*) from public.progress_photos), 0::bigint, 'un profesional sin clientes, nada');
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.record_consent('progress_photos', false, '1.0') $$, 'cli-a retira el consentimiento de fotos');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.progress_photos), 0::bigint, 'pro-a deja de ver las fotos al instante (misma hora: manda la última fila)');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.progress_photos), 2::bigint, 'cli-a conserva sus fotos');
select lives_ok($$ select public.record_consent('progress_photos', true, '1.1') $$, 'cli-a lo concede de nuevo (otra versión del texto)');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.progress_photos), 2::bigint, 'pro-a las vuelve a ver');
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc2') $$, 'cli-a termina su vínculo con pro-a');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.progress_photos), 0::bigint, 'con el vínculo terminado, pro-a no ve fotos aunque el consentimiento siga concedido');
select pg_temp.act_reset();
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'NWV00235', 'redeemed', '44444444-4444-4444-8444-444444444444', now());
insert into public.client_links (professional_id, client_id, status, invitation_id, started_at)
values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', now());
select pg_temp.act_as('pro_b');
select is((select count(*) from public.progress_photos), 3::bigint, 'pro-b, con vínculo nuevo con cli-a, lee sus fotos (el consentimiento vale para el profesional vinculado) y las de cli-b');
select pg_temp.act_reset();

-- El vigente es la última fila por id, no por hora: una retirada con hora anterior pero insertada después gana
insert into public.consents (user_id, purpose, granted, policy_version, granted_at)
values
  ('55555555-5555-4555-8555-555555555555', 'analytics', true, '1.0', now()),
  ('55555555-5555-4555-8555-555555555555', 'analytics', false, '1.0', now() - interval '1 day');
select pg_temp.act_as('cli_b');
select is((select granted from public.current_consents where purpose = 'analytics'), false, 'el vigente de cli-b es la fila de mayor id, aunque su hora sea anterior');
select pg_temp.act_reset();
insert into public.consents (user_id, purpose, granted, policy_version, granted_at)
values ('55555555-5555-4555-8555-555555555555', 'progress_photos', false, '1.0', now() - interval '1 day');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.progress_photos where client_id = '55555555-5555-4555-8555-555555555555'), 0::bigint, 'y pro-b deja de ver las fotos de cli-b con esa retirada, de hora anterior pero la última insertada');
select pg_temp.act_reset();

-- access_logs ------------------------------------------------------------------------------------------------------------------
insert into public.access_logs (actor_id, subject_id, action, resource_type, resource_id, via)
values
  ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_photo', 'progress_photo', '81000000-0000-4000-8000-000000000001', 'photo-access'),
  ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_client', null, null, 'app'),
  ('22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555', 'view_client', null, null, 'app');
select throws_ok($$ insert into public.access_logs (actor_id, subject_id, action, resource_type) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_client', '') $$, '23514', 'new row for relation "access_logs" violates check constraint "access_logs_resource_type_valid"', 'el tipo de recurso no puede estar vacío');
select throws_ok($$ insert into public.access_logs (actor_id, subject_id, action, resource_type) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_client', repeat('x', 41)) $$, '23514', 'new row for relation "access_logs" violates check constraint "access_logs_resource_type_valid"', 'ni de más de 40 caracteres');
select lives_ok($$ insert into public.access_logs (actor_id, subject_id, action, resource_type, via) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'export_data', repeat('x', 40), 'export') $$, 'pero 40 sí, por la exportación');
select throws_ok($$ insert into public.access_logs (actor_id, subject_id, action, via) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_client', 'otra') $$, '23514', 'new row for relation "access_logs" violates check constraint "access_logs_via_valid"', 'la vía es una de las conocidas');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.access_logs), 3::bigint, 'cli-a lee los accesos a sus datos');
select is((select count(*) from public.access_logs where subject_id <> '44444444-4444-4444-8444-444444444444'), 0::bigint, 'y ninguno ajeno');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.access_logs), 1::bigint, 'cli-b, solo el suyo');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.access_logs), 0::bigint, 'pro-a, que accedió, no lee el registro');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.access_logs), 0::bigint, 'pro-b tampoco');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.access_logs), 0::bigint, 'quien no ha completado el alta, nada');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.access_logs $$, '42501', 'permission denied for table access_logs', 'anon no lee access_logs');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.access_logs $$, '42501', 'permission denied for table access_logs', 'service_role no lee access_logs');
select throws_ok($$ insert into public.access_logs (actor_id, subject_id, action) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_client') $$, '42501', 'permission denied for table access_logs', 'ni escribe (de momento: lo concederán T7.3 y T9.7)');
select pg_temp.act_as('cli_a');
select throws_ok($$ insert into public.access_logs (actor_id, subject_id, action) values ('44444444-4444-4444-8444-444444444444', '44444444-4444-4444-8444-444444444444', 'view_client') $$, '42501', 'permission denied for table access_logs', 'cli-a no inserta registros');
select throws_ok($$ update public.access_logs set via = 'app' $$, '42501', 'permission denied for table access_logs', 'ni edita');
select throws_ok($$ delete from public.access_logs $$, '42501', 'permission denied for table access_logs', 'ni borra');
select pg_temp.act_as('pro_a');
select throws_ok($$ insert into public.access_logs (actor_id, subject_id, action) values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'view_client') $$, '42501', 'permission denied for table access_logs', 'pro-a no registra sus propios accesos desde la API');
select pg_temp.act_reset();
select throws_ok($$ update public.access_logs set via = 'app' where subject_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'access logs are append-only', 'una fila del registro no se edita ni con privilegios');
select is(pg_temp.affected($$ delete from public.access_logs where subject_id = '55555555-5555-4555-8555-555555555555' $$), 1::bigint, 'la retención sí las borra');
select throws_ok(
  $$ update public.access_logs set actor_id = '22222222-2222-4222-8222-222222222222' where subject_id = '44444444-4444-4444-8444-444444444444' $$,
  '42501', 'access logs are append-only',
  'el actor de una fila no pasa a ser otro'
);
select throws_ok(
  $$ update public.access_logs set actor_id = null, via = 'export' where subject_id = '44444444-4444-4444-8444-444444444444' $$,
  '42501', 'access logs are append-only',
  'ni se anula el actor y se cambia otra cosa a la vez'
);
select throws_ok(
  $$ update public.access_logs set actor_id = null where subject_id = '44444444-4444-4444-8444-444444444444' $$,
  '42501', 'access logs are append-only',
  'ni se anula el actor con un UPDATE directo: solo lo hace la clave foránea al borrarse su cuenta'
);

-- deletion_requests ----------------------------------------------------------------------------------------------------------
insert into public.deletion_requests (id, user_id) values ('d3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444');
select is((select execute_after - requested_at from public.deletion_requests where id = 'd3000000-0000-4000-8000-000000000001'), interval '14 days', 'el periodo de gracia por defecto es de 14 días');
select throws_ok($$ insert into public.deletion_requests (user_id) values ('44444444-4444-4444-8444-444444444444') $$, '23505', 'duplicate key value violates unique constraint "deletion_requests_one_pending"', 'solo una solicitud pendiente por usuario');
update public.deletion_requests set cancelled_at = now() where id = 'd3000000-0000-4000-8000-000000000001';
select lives_ok($$ insert into public.deletion_requests (id, user_id) values ('d3000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444') $$, 'cancelada la anterior, se puede pedir otra');
update public.deletion_requests set completed_at = now() where id = 'd3000000-0000-4000-8000-000000000002';
select lives_ok($$ insert into public.deletion_requests (id, user_id) values ('d3000000-0000-4000-8000-000000000003', '44444444-4444-4444-8444-444444444444') $$, 'y también tras una completada');
select throws_ok($$ update public.deletion_requests set cancelled_at = now(), completed_at = now() where id = 'd3000000-0000-4000-8000-000000000003' $$, '23514', 'new row for relation "deletion_requests" violates check constraint "deletion_requests_one_outcome"', 'una solicitud se cancela o se completa, no las dos');
select throws_ok($$ update public.deletion_requests set cancelled_at = requested_at - interval '1 day' where id = 'd3000000-0000-4000-8000-000000000003' $$, '23514', 'new row for relation "deletion_requests" violates check constraint "deletion_requests_dates"', 'no se cancela antes de pedirse');
select throws_ok($$ update public.deletion_requests set completed_at = requested_at - interval '1 day' where id = 'd3000000-0000-4000-8000-000000000003' $$, '23514', 'new row for relation "deletion_requests" violates check constraint "deletion_requests_dates"', 'ni se completa antes');
select throws_ok($$ insert into public.deletion_requests (user_id, execute_after) values ('55555555-5555-4555-8555-555555555555', now()) $$, '23514', 'new row for relation "deletion_requests" violates check constraint "deletion_requests_dates"', 'ni vence el mismo instante en que se pide');
insert into public.deletion_requests (id, user_id) values ('d3000000-0000-4000-8000-000000000004', '55555555-5555-4555-8555-555555555555');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.deletion_requests), 3::bigint, 'cli-a lee sus tres solicitudes');
select throws_ok($$ insert into public.deletion_requests (user_id) values ('44444444-4444-4444-8444-444444444444') $$, '42501', 'permission denied for table deletion_requests', 'pero no las crea por la API (lo hace la RPC de T9.4)');
select throws_ok($$ update public.deletion_requests set cancelled_at = now() $$, '42501', 'permission denied for table deletion_requests', 'ni las cancela');
select throws_ok($$ delete from public.deletion_requests $$, '42501', 'permission denied for table deletion_requests', 'ni las borra');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.deletion_requests), 1::bigint, 'cli-b, solo la suya');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.deletion_requests), 0::bigint, 'pro-b, con vínculo activo con cli-a y cli-b, no lee solicitudes de borrado de sus clientes');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.deletion_requests $$, '42501', 'permission denied for table deletion_requests', 'anon no lee deletion_requests');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.deletion_requests $$, '42501', 'permission denied for table deletion_requests', 'service_role tampoco: `delete-account` solo tiene sus dos funciones (T9.4)');
select pg_temp.act_reset();

-- data_exports -----------------------------------------------------------------------------------------------------------------
insert into public.data_exports (id, user_id) values ('e3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444');
select lives_ok(
  $$ update public.data_exports set ready_at = now(), storage_path = user_id::text || '/' || id::text || '.zip', expires_at = now() + interval '1 day' where id = 'e3000000-0000-4000-8000-000000000001' $$,
  'una exportación pedida pasa a lista con su archivo y su caducidad'
);
select throws_ok($$ insert into public.data_exports (user_id, ready_at) values ('44444444-4444-4444-8444-444444444444', now()) $$, '23514', 'new row for relation "data_exports" violates check constraint "data_exports_ready_consistent"', 'lista sin archivo ni caducidad, no');
select throws_ok($$ insert into public.data_exports (user_id, storage_path) values ('44444444-4444-4444-8444-444444444444', 'x/y.zip') $$, '23514', 'new row for relation "data_exports" violates check constraint "data_exports_ready_consistent"', 'ni con archivo sin estar lista');
select throws_ok(
  $$ insert into public.data_exports (id, user_id, ready_at, storage_path, expires_at) values ('e3000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', now(), '44444444-4444-4444-8444-444444444444/e3000000-0000-4000-8000-000000000002.zip', now()) $$,
  '23514', 'new row for relation "data_exports" violates check constraint "data_exports_ready_consistent"',
  'la caducidad es posterior a la hora en que está lista'
);
select throws_ok(
  $$ insert into public.data_exports (id, user_id, ready_at, storage_path, expires_at) values ('e3000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', now() - interval '1 day', '44444444-4444-4444-8444-444444444444/e3000000-0000-4000-8000-000000000002.zip', now() + interval '1 day') $$,
  '23514', 'new row for relation "data_exports" violates check constraint "data_exports_ready_consistent"',
  'ni está lista antes de pedirse'
);
select throws_ok(
  $$ insert into public.data_exports (id, user_id, ready_at, storage_path, expires_at) values ('e3000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', now(), '55555555-5555-4555-8555-555555555555/e3000000-0000-4000-8000-000000000002.zip', now() + interval '1 day') $$,
  '23514', 'new row for relation "data_exports" violates check constraint "data_exports_storage_path_format"',
  'la ruta del archivo no puede apuntar a la carpeta de otro usuario'
);
select throws_ok(
  $$ insert into public.data_exports (id, user_id, ready_at, storage_path, expires_at) values ('e3000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', now(), '44444444-4444-4444-8444-444444444444/e3000000-0000-4000-8000-000000000002.tar', now() + interval '1 day') $$,
  '23514', 'new row for relation "data_exports" violates check constraint "data_exports_storage_path_format"',
  'ni con otra extensión'
);
insert into public.data_exports (id, user_id) values ('e3000000-0000-4000-8000-000000000003', '55555555-5555-4555-8555-555555555555');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.data_exports), 1::bigint, 'cli-a lee su exportación');
select throws_ok($$ insert into public.data_exports (user_id) values ('44444444-4444-4444-8444-444444444444') $$, '42501', 'permission denied for table data_exports', 'pero no la crea por la API');
select throws_ok($$ update public.data_exports set expires_at = now() $$, '42501', 'permission denied for table data_exports', 'ni la edita');
select throws_ok($$ delete from public.data_exports $$, '42501', 'permission denied for table data_exports', 'ni la borra');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.data_exports), 1::bigint, 'cli-b, solo la suya');
select pg_temp.act_as('pro_b');
select is((select count(*) from public.data_exports), 0::bigint, 'pro-b, con vínculo activo con cli-a y cli-b, no lee exportaciones de sus clientes');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.data_exports $$, '42501', 'permission denied for table data_exports', 'anon no lee data_exports');
select pg_temp.act_reset();

-- app_config ----------------------------------------------------------------------------------------------------------------------
select throws_ok($$ insert into public.app_config (key, value) values ('Mayuscula', '1') $$, '23514', 'new row for relation "app_config" violates check constraint "app_config_key_valid"', 'la clave va en minúsculas');
select throws_ok($$ insert into public.app_config (key, value) values ('1numero', '1') $$, '23514', 'new row for relation "app_config" violates check constraint "app_config_key_valid"', 'no empieza por un número');
select throws_ok($$ insert into public.app_config (key, value) values ('con espacio', '1') $$, '23514', 'new row for relation "app_config" violates check constraint "app_config_key_valid"', 'ni lleva espacios');
select throws_ok($$ insert into public.app_config (key, value) values ('', '1') $$, '23514', 'new row for relation "app_config" violates check constraint "app_config_key_valid"', 'ni está vacía');
select throws_ok($$ insert into public.app_config (key, value) values (repeat('a', 65), '1') $$, '23514', 'new row for relation "app_config" violates check constraint "app_config_key_valid"', 'ni pasa de 64 caracteres');
select lives_ok($$ insert into public.app_config (key, value) values (repeat('a', 64), 'true') $$, 'pero 64 sí');
select throws_ok($$ insert into public.app_config (key, value) values ('sin_valor', null) $$, '23502', 'null value in column "value" of relation "app_config" violates not-null constraint', 'el valor es obligatorio (null de SQL; un null de JSON sí vale)');
insert into public.app_config (key, value, updated_at) values ('min_app_version', '"1.0.0"', now() - interval '1 day');
update public.app_config set value = '"1.1.0"' where key = 'min_app_version';
select is((select updated_at from public.app_config where key = 'min_app_version'), now(), 'al cambiar un valor se actualiza updated_at');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.app_config), 2::bigint, 'cli-a lee la configuración');
select throws_ok($$ insert into public.app_config (key, value) values ('otra', '1') $$, '42501', 'permission denied for table app_config', 'pero no la escribe');
select throws_ok($$ update public.app_config set value = '"0.0.0"' where key = 'min_app_version' $$, '42501', 'permission denied for table app_config', 'ni la edita');
select throws_ok($$ delete from public.app_config $$, '42501', 'permission denied for table app_config', 'ni la borra');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.app_config), 2::bigint, 'pro-a también la lee');
select pg_temp.act_as('cli_sin_rol');
select is((select count(*) from public.app_config), 2::bigint, 'y quien no ha completado el alta');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.app_config $$, '42501', 'permission denied for table app_config', 'anon no la lee');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.app_config $$, '42501', 'permission denied for table app_config', 'service_role tampoco (de momento)');
select pg_temp.act_reset();

-- Borrado de cuentas ---------------------------------------------------------------------------------------------------------------
delete from auth.users where id = '11111111-1111-4111-8111-111111111111';
select is((select count(*) from public.access_logs where subject_id = '44444444-4444-4444-8444-444444444444' and actor_id is null), 3::bigint, 'al borrar a pro-a, los accesos de cli-a se quedan sin actor');
select is((select count(*) from public.consents where user_id = '11111111-1111-4111-8111-111111111111'), 0::bigint, 'y se borran sus consentimientos');
delete from auth.users where id = '44444444-4444-4444-8444-444444444444';
select is((select count(*) from public.consents where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'al borrar a cli-a se borran sus consentimientos');
select is((select count(*) from public.access_logs where subject_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'los accesos a sus datos');
select is((select count(*) from public.deletion_requests where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'sus solicitudes de borrado');
select is((select count(*) from public.data_exports where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'y sus exportaciones');
select is((select count(*) from public.consents where user_id = '55555555-5555-4555-8555-555555555555'), 4::bigint, 'pero no los de cli-b');

select * from finish();
rollback;
