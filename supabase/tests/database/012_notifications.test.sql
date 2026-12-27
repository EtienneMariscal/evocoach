-- Migración 012 (T1.9): dispositivos, preferencias de aviso, recordatorios y notificaciones.
--
-- Actores y fixture común: support/harness.psql (T1.14). Lo propio de esta prueba se monta aquí (como postgres). Todo se deshace
-- al final de la transacción.
begin;

\ir support/harness.psql

select plan(228);

select pg_temp.setup_actors();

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
create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_table('public', 'push_tokens', 'existe push_tokens');
select has_table('public', 'notification_preferences', 'existe notification_preferences');
select has_table('public', 'reminders', 'existe reminders');
select has_table('public', 'notifications', 'existe notifications');
select is(
  (select count(*) from pg_class where oid in (
    'public.push_tokens'::regclass, 'public.notification_preferences'::regclass, 'public.reminders'::regclass, 'public.notifications'::regclass
  ) and relrowsecurity),
  4::bigint,
  'RLS activado en las cuatro tablas'
);
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default", privilege_type::text collate "default"
    from information_schema.table_privileges
    where table_schema = 'public'
      and table_name in ('push_tokens', 'notification_preferences', 'reminders', 'notifications')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3
  $$,
  $$
    values
      ('authenticated', 'notification_preferences', 'DELETE'), ('authenticated', 'notification_preferences', 'SELECT'),
      ('authenticated', 'notifications', 'SELECT'),
      ('authenticated', 'push_tokens', 'DELETE'), ('authenticated', 'push_tokens', 'SELECT'),
      ('authenticated', 'reminders', 'DELETE'), ('authenticated', 'reminders', 'SELECT'),
      ('service_role', 'notifications', 'INSERT'), ('service_role', 'notifications', 'SELECT')
  $$,
  'permisos de tabla: lista cerrada (anon nada; service_role solo lee e inserta notificaciones)'
);
select results_eq(
  $$
    select grantee::text collate "default", table_name::text collate "default", column_name::text collate "default", privilege_type::text collate "default"
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name in ('push_tokens', 'notification_preferences', 'reminders', 'notifications')
      and grantee not in ('postgres', 'supabase_admin')
    order by 1, 2, 3, 4
  $$,
  $$
    select g::text collate "default", t::text collate "default", c::text collate "default", p::text collate "default"
    from (
      select 'authenticated' as g, col.table_name::text as t, col.column_name::text as c, 'SELECT' as p
      from information_schema.columns col
      where col.table_schema = 'public' and col.table_name in ('push_tokens', 'notification_preferences', 'reminders', 'notifications')
      union all
      select 'service_role', col.table_name::text, col.column_name::text, x.p
      from information_schema.columns col, (values ('SELECT'), ('INSERT')) as x(p)
      where col.table_schema = 'public' and col.table_name = 'notifications'
      union all
      select 'authenticated', v.t, c, 'INSERT'
      from (values
        ('push_tokens', array['user_id', 'expo_token', 'platform', 'device_label']),
        ('notification_preferences', array['user_id', 'kind', 'enabled', 'quiet_start', 'quiet_end']),
        ('reminders', array['user_id', 'kind', 'local_time', 'weekdays', 'enabled'])
      ) as v(t, cols), unnest(v.cols) as c
      union all
      select 'authenticated', v.t, c, 'UPDATE'
      from (values
        ('push_tokens', array['user_id', 'expo_token', 'platform', 'device_label', 'revoked_at']),
        ('notification_preferences', array['user_id', 'kind', 'enabled', 'quiet_start', 'quiet_end']),
        ('reminders', array['kind', 'local_time', 'weekdays', 'enabled']),
        ('notifications', array['read_at'])
      ) as v(t, cols), unnest(v.cols) as c
    ) as x
    order by 1, 2, 3, 4
  $$,
  'permisos por columna: lista cerrada (last_seen_at lo pone el servidor; de una notificación el usuario solo marca read_at)'
);
select policies_are('public', 'push_tokens', array['push_tokens_select_own', 'push_tokens_insert_own', 'push_tokens_update_own', 'push_tokens_delete_own'], 'políticas de push_tokens');
select policies_are('public', 'notification_preferences', array['notification_preferences_select_own', 'notification_preferences_insert_own', 'notification_preferences_update_own', 'notification_preferences_delete_own'], 'políticas de notification_preferences');
select policies_are('public', 'reminders', array['reminders_select_own', 'reminders_insert_own', 'reminders_update_own', 'reminders_delete_own'], 'políticas de reminders');
select policies_are('public', 'notifications', array['notifications_select_own', 'notifications_update_own'], 'políticas de notifications (el usuario no inserta ni borra)');
select results_eq(
  $$
    select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute'),
           p.prosecdef,
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in (
      'is_valid_notification_payload', 'protect_push_token', 'protect_notification_preference', 'protect_reminder', 'protect_notification'
    )
    order by 1
  $$,
  $$
    values
      ('is_valid_notification_payload', false, true, true, false, 'search_path=""'),
      ('protect_notification', false, false, false, false, 'search_path=""'),
      ('protect_notification_preference', false, false, false, false, 'search_path=""'),
      ('protect_push_token', false, false, false, false, 'search_path=""'),
      ('protect_reminder', false, false, false, false, 'search_path=""')
  $$,
  'EXECUTE de las funciones de notificaciones: lista cerrada, todas con search_path vacío'
);
select results_eq(
  $$
    select c.relname::text collate "default", t.tgname::text collate "default",
           (t.tgtype & 2) <> 0 as before_row, (t.tgtype & 4) <> 0 as on_insert, (t.tgtype & 16) <> 0 as on_update
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
      and c.relname in ('push_tokens', 'notification_preferences', 'reminders', 'notifications')
    order by 1, 2
  $$,
  $$
    values
      ('notification_preferences', 'notification_preferences_protect', true, false, true),
      ('notifications', 'notifications_protect', true, false, true),
      ('push_tokens', 'push_tokens_keep_latest', false, true, false),
      ('push_tokens', 'push_tokens_protect', true, true, true),
      ('reminders', 'reminders_limit', false, true, false),
      ('reminders', 'reminders_protect', true, false, true)
  $$,
  'triggers de notificaciones: lista cerrada'
);

-- El payload de una notificación -----------------------------------------------------------------------------------------------
select results_eq(
  $$ select n, private.is_valid_notification_payload(p) from (values
       (1, '{}'::jsonb),
       (2, '{"plan_id": "a0000000-0000-4000-8000-000000000001"}'),
       (3, '{"client_id": "a0000000-0000-4000-8000-000000000001", "plan_id": "a0000000-0000-4000-8000-000000000002", "checkin_id": "a0000000-0000-4000-8000-000000000003", "invitation_id": "a0000000-0000-4000-8000-000000000004", "link_id": "a0000000-0000-4000-8000-000000000005"}'),
       (4, '{"plan_id": "A0000000-0000-4000-8000-000000000001"}'),
       (5, '{"plan_id": "no-es-un-uuid"}'),
       (6, '{"plan_id": "a0000000-0000-4000-8000-00000000000"}'),
       (7, '{"plan_id": "{a0000000-0000-4000-8000-000000000001}"}'),
       (8, '{"peso": "a0000000-0000-4000-8000-000000000001"}'),
       (9, '{"plan_id": 5}'),
       (10, '{"plan_id": null}'),
       (11, '{"plan_id": {"id": "a0000000-0000-4000-8000-000000000001"}}'),
       (12, '{"plan_id": ["a0000000-0000-4000-8000-000000000001"]}'),
       (13, '[]'),
       (14, '"texto"'),
       (15, '5'),
       (16, '{"plan_id": "a0000000-0000-4000-8000-000000000001 "}'),
       (17, '{"weight_kg": "70"}')
     ) as x(n, p) order by n $$,
  $$ values
       (1, true), (2, true), (3, true), (4, false), (5, false), (6, false), (7, false), (8, false), (9, false),
       (10, false), (11, false), (12, false), (13, false), (14, false), (15, false), (16, false), (17, false)
  $$,
  'payload válido: solo claves de identificadores de una lista cerrada, cada una con un UUID en minúsculas'
);

-- push_tokens --------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ with i as (insert into public.push_tokens (user_id, expo_token, platform, device_label) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnop]', 'android', 'POCO X4 Pro') returning id)
     insert into pg_temp.ids select 'tok_a', id from i $$,
  'cli-a registra su dispositivo (con returning)'
);
select results_eq(
  $$ select user_id, platform::text collate "default", device_label::text collate "default", last_seen_at = now(), revoked_at is null from public.push_tokens where id = pg_temp.id_of('tok_a') $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid, 'android'::text, 'POCO X4 Pro'::text, true, true) $$,
  'queda suyo, activo y visto ahora'
);
select lives_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExpoPushToken[zyxwvutsrqponm]', 'ios') $$, 'también el formato ExpoPushToken');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'abc', 'android') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_expo_token_format"', 'un token que no es de Expo, no');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[corto]', 'android') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_expo_token_format"', 'ni uno demasiado corto');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[' || repeat('a', 101) || ']', 'android') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_expo_token_format"', 'ni demasiado largo');
select lives_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[' || repeat('a', 100) || ']', 'android') $$, 'pero de 100 caracteres sí');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghij!klm]', 'android') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_expo_token_format"', 'ni con caracteres raros');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnoq]', 'web') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_platform_valid"', 'la plataforma es android o ios');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform, device_label) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnoq]', 'ios', '') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_device_label_valid"', 'el nombre del dispositivo no puede estar vacío');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform, device_label) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnoq]', 'ios', '   ') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_device_label_valid"', 'ni en blanco');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform, device_label) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnoq]', 'ios', repeat('x', 81)) $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_device_label_valid"', 'ni de más de 80 caracteres');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform, device_label) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnoq]', 'ios', E'Móvil\nde Juan') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_device_label_valid"', 'ni con un salto de línea');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform, device_label) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnoq]', 'ios', E'Móvil\tde Juan') $$, '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_device_label_valid"', 'ni con un tabulador');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnop]', 'android') $$, '23505', 'duplicate key value violates unique constraint "push_tokens_expo_token_key"', 'el mismo token dos veces: clave única');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform, last_seen_at) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnoq]', 'ios', now()) $$, '42501', 'permission denied for table push_tokens', 'last_seen_at lo pone el servidor: la API no lo escribe');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('55555555-5555-4555-8555-555555555555', 'ExponentPushToken[abcdefghijklmnoq]', 'ios') $$, '42501', 'new row violates row-level security policy for table "push_tokens"', 'cli-a no registra dispositivos a nombre de cli-b');
select lives_ok($$ update public.push_tokens set device_label = 'Móvil de cli-a' where id = pg_temp.id_of('tok_a') $$, 'edita el nombre del dispositivo');
select lives_ok($$ update public.push_tokens set revoked_at = now() where id = pg_temp.id_of('tok_a') $$, 'revoca el dispositivo');
select is((select revoked_at is not null from public.push_tokens where id = pg_temp.id_of('tok_a')), true, 'queda revocado');
select lives_ok($$ update public.push_tokens set revoked_at = now() + interval '3 days' where id = pg_temp.id_of('tok_a') $$, 'una revocación con una hora adelantada');
select is((select revoked_at from public.push_tokens where id = pg_temp.id_of('tok_a')), now(), 'se acota a la hora del servidor');
select lives_ok($$ update public.push_tokens set revoked_at = '-infinity' where id = pg_temp.id_of('tok_a') $$, 'una revocación con la hora en menos infinito');
select is((select revoked_at from public.push_tokens where id = pg_temp.id_of('tok_a')), timestamptz '2000-01-01 00:00+00', 'se acota por abajo');
select lives_ok($$ update public.push_tokens set revoked_at = 'infinity' where id = pg_temp.id_of('tok_a') $$, 'y con la hora en más infinito');
select is((select revoked_at from public.push_tokens where id = pg_temp.id_of('tok_a')), now(), 'se acota por arriba');
select lives_ok($$ update public.push_tokens set device_label = repeat('x', 80) where id = pg_temp.id_of('tok_a') $$, 'un nombre de 80 caracteres sirve');
select lives_ok($$ update public.push_tokens set device_label = 'x' where id = pg_temp.id_of('tok_a') $$, 'y uno de un solo carácter');
select lives_ok($$ update public.push_tokens set revoked_at = null where id = pg_temp.id_of('tok_a') $$, 'se reactiva al volver a iniciar sesión');
select throws_ok($$ update public.push_tokens set platform = 'ios' where id = pg_temp.id_of('tok_a') $$, '42501', 'push token owner, token and platform are immutable', 'el dispositivo no cambia de plataforma');
select throws_ok($$ update public.push_tokens set expo_token = 'ExponentPushToken[otrotokenvalido1]' where id = pg_temp.id_of('tok_a') $$, '42501', 'push token owner, token and platform are immutable', 'ni de token');
select throws_ok($$ update public.push_tokens set user_id = '55555555-5555-4555-8555-555555555555' where id = pg_temp.id_of('tok_a') $$, '42501', 'push token owner, token and platform are immutable', 'ni de dueño');
select lives_ok(
  $$ insert into public.push_tokens (user_id, expo_token, platform, device_label)
     values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnop]', 'android', 'Otro nombre')
     on conflict (expo_token) do update
     set user_id = excluded.user_id, expo_token = excluded.expo_token, platform = excluded.platform, device_label = excluded.device_label, revoked_at = null $$,
  'un upsert por token (el de PostgREST) reactiva el suyo y cambia el nombre'
);
select is((select device_label from public.push_tokens where id = pg_temp.id_of('tok_a')), 'Otro nombre', 'con el nombre nuevo');
select is((select count(*) from public.push_tokens), 3::bigint, 'cli-a tiene tres dispositivos y el upsert no duplica');
select pg_temp.act_as('cli_b');
select throws_ok(
  $$ insert into public.push_tokens (user_id, expo_token, platform) values ('55555555-5555-4555-8555-555555555555', 'ExponentPushToken[abcdefghijklmnop]', 'android')
     on conflict (expo_token) do update set user_id = excluded.user_id, expo_token = excluded.expo_token, platform = excluded.platform $$,
  '42501', 'new row violates row-level security policy (USING expression) for table "push_tokens"',
  'cli-b no se apropia del token de cli-a con un upsert'
);
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('55555555-5555-4555-8555-555555555555', 'ExponentPushToken[abcdefghijklmnop]', 'android') $$, '23505', 'duplicate key value violates unique constraint "push_tokens_expo_token_key"', 'ni lo registra a su nombre (hará falta una RPC para reasignar, T8.5)');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('55555555-5555-4555-8555-555555555555', 'ExpoPushToken[abcdefghijklmnop]', 'android') $$, '23505', 'duplicate key value violates unique constraint "push_tokens_token_body_key"', 'ni con el otro prefijo: el token es el mismo dispositivo');
select is((select count(*) from public.push_tokens), 0::bigint, 'cli-b no ve los dispositivos de cli-a');
select is(pg_temp.affected($$ update public.push_tokens set device_label = 'x' where user_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los edita');
select is(pg_temp.affected($$ delete from public.push_tokens where user_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los borra');
select lives_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('55555555-5555-4555-8555-555555555555', 'ExponentPushToken[bbbbbbbbbbbbbbbb]', 'android') $$, 'cli-b registra el suyo');
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('11111111-1111-4111-8111-111111111111', 'ExponentPushToken[pppppppppppppppp]', 'android') $$, 'un profesional también registra su dispositivo');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[qqqqqqqqqqqqqqqq]', 'android') $$, '42501', 'new row violates row-level security policy for table "push_tokens"', 'pero no a nombre de su cliente');
select is((select count(*) from public.push_tokens), 1::bigint, 'pro-a solo ve el suyo, aunque cli-a sea su cliente');
select pg_temp.act_as('cli_sin_rol');
select lives_ok($$ insert into public.push_tokens (user_id, expo_token, platform) values ('66666666-6666-4666-8666-666666666666', 'ExponentPushToken[ssssssssssssssss]', 'ios') $$, 'quien no ha completado el alta también');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.push_tokens $$, '42501', 'permission denied for table push_tokens', 'anon no lee push_tokens');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.push_tokens $$, '42501', 'permission denied for table push_tokens', 'service_role tampoco (de momento: lo concederá T8.7)');
select pg_temp.act_reset();
insert into public.push_tokens (user_id, expo_token, platform, last_seen_at) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[viejoviejoviejo1]', 'ios', timestamptz '2020-01-01 00:00+00');
select is((select last_seen_at from public.push_tokens where expo_token = 'ExponentPushToken[viejoviejoviejo1]'), now(), 'last_seen_at siempre lo fija el servidor, incluso a quien escribe con privilegios');
update public.push_tokens set last_seen_at = timestamptz '2020-01-01 00:00+00' where expo_token = 'ExponentPushToken[viejoviejoviejo1]';
select is((select last_seen_at from public.push_tokens where expo_token = 'ExponentPushToken[viejoviejoviejo1]'), now(), 'y también al editarlo');
select throws_ok($$ update public.push_tokens set id = gen_random_uuid() where expo_token = 'ExponentPushToken[viejoviejoviejo1]' $$, '42501', 'push token owner, token and platform are immutable', 'el id no cambia, ni para quien escribe con privilegios');
select throws_ok($$ update public.push_tokens set created_at = now() - interval '1 year' where expo_token = 'ExponentPushToken[viejoviejoviejo1]' $$, '42501', 'push token owner, token and platform are immutable', 'ni la fecha de creación');
insert into public.push_tokens (user_id, expo_token, platform, revoked_at) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[nacidorevocado001]', 'android', now() - interval '1 hour');
select is((select revoked_at from public.push_tokens where expo_token = 'ExponentPushToken[nacidorevocado001]'), now() - interval '1 hour', 'un token puede nacer revocado (con privilegios) y conserva la hora');
select is((select last_seen_at from public.push_tokens where expo_token = 'ExponentPushToken[nacidorevocado001]'), now(), 'y se ve al crearlo');
alter table public.push_tokens disable trigger push_tokens_protect;
update public.push_tokens set last_seen_at = timestamptz '2020-01-01 00:00+00' where expo_token = 'ExponentPushToken[viejoviejoviejo1]';
alter table public.push_tokens enable trigger push_tokens_protect;
update public.push_tokens set revoked_at = now() where expo_token = 'ExponentPushToken[viejoviejoviejo1]';
select is((select last_seen_at from public.push_tokens where expo_token = 'ExponentPushToken[viejoviejoviejo1]'), timestamptz '2020-01-01 00:00+00', 'revocar el token no refresca last_seen_at');
update public.push_tokens set revoked_at = null where expo_token = 'ExponentPushToken[viejoviejoviejo1]';
select is((select last_seen_at from public.push_tokens where expo_token = 'ExponentPushToken[viejoviejoviejo1]'), now(), 'reactivarlo sí');
update public.push_tokens set invalidated_at = '-infinity' where expo_token = 'ExponentPushToken[viejoviejoviejo1]';
select is((select invalidated_at from public.push_tokens where expo_token = 'ExponentPushToken[viejoviejoviejo1]'), timestamptz '2000-01-01 00:00+00', 'invalidated_at se acota por abajo');
update public.push_tokens set invalidated_at = 'infinity' where expo_token = 'ExponentPushToken[viejoviejoviejo1]';
select is((select invalidated_at from public.push_tokens where expo_token = 'ExponentPushToken[viejoviejoviejo1]'), now(), 'y por arriba');
select pg_temp.act_as('cli_a');
select lives_ok($$ update public.push_tokens set revoked_at = null where expo_token = 'ExponentPushToken[viejoviejoviejo1]' $$, 'cli-a reactiva el token invalidado');
select is((select invalidated_at is not null from public.push_tokens where expo_token = 'ExponentPushToken[viejoviejoviejo1]'), true, 'pero sigue invalidado');
select throws_ok($$ update public.push_tokens set invalidated_at = null where expo_token = 'ExponentPushToken[viejoviejoviejo1]' $$, '42501', 'permission denied for table push_tokens', 'no puede borrar la invalidación');
select throws_ok($$ insert into public.push_tokens (user_id, expo_token, platform, invalidated_at) values ('44444444-4444-4444-8444-444444444444', 'ExponentPushToken[abcdefghijklmnoq]', 'ios', null) $$, '42501', 'permission denied for table push_tokens', 'ni escribirla al registrar');
select is(pg_temp.affected($$ delete from public.push_tokens where expo_token = 'ExponentPushToken[viejoviejoviejo1]' $$), 1::bigint, 'cli-a borra un dispositivo suyo');
select pg_temp.act_reset();

-- notification_preferences -----------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ insert into public.notification_preferences (user_id, kind, enabled, quiet_start, quiet_end) values ('44444444-4444-4444-8444-444444444444', 'checkin_due', false, '22:00', '07:00') $$, 'cli-a desactiva los avisos de check-in y fija horas silenciosas');
select results_eq(
  $$ select enabled, quiet_start::text collate "default", quiet_end::text collate "default" from public.notification_preferences where kind = 'checkin_due' $$,
  $$ values (false, '22:00:00'::text, '07:00:00'::text) $$,
  'quedan guardadas (cruzan la medianoche)'
);
select throws_ok($$ insert into public.notification_preferences (user_id, kind) values ('44444444-4444-4444-8444-444444444444', 'checkin_due') $$, '23505', 'duplicate key value violates unique constraint "notification_preferences_pkey"', 'una preferencia por tipo');
select throws_ok($$ insert into public.notification_preferences (user_id, kind, quiet_start) values ('44444444-4444-4444-8444-444444444444', 'reminder', '22:00') $$, '23514', 'new row for relation "notification_preferences" violates check constraint "notification_preferences_quiet_pair"', 'las horas silenciosas van las dos o ninguna');
select throws_ok($$ insert into public.notification_preferences (user_id, kind, quiet_end) values ('44444444-4444-4444-8444-444444444444', 'reminder', '07:00') $$, '23514', 'new row for relation "notification_preferences" violates check constraint "notification_preferences_quiet_pair"', 'también al revés');
select throws_ok($$ insert into public.notification_preferences (user_id, kind, quiet_start, quiet_end) values ('44444444-4444-4444-8444-444444444444', 'reminder', '22:00', '22:00') $$, '23514', 'new row for relation "notification_preferences" violates check constraint "notification_preferences_quiet_distinct"', 'el inicio y el fin no pueden coincidir');
select throws_ok($$ insert into public.notification_preferences (user_id, kind, quiet_start, quiet_end) values ('44444444-4444-4444-8444-444444444444', 'reminder', '00:00', '24:00') $$, '23514', 'new row for relation "notification_preferences" violates check constraint "notification_preferences_quiet_range"', 'las 24:00 no valen como fin: sería un silencio de 24 horas');
select throws_ok($$ insert into public.notification_preferences (user_id, kind, quiet_start, quiet_end) values ('44444444-4444-4444-8444-444444444444', 'reminder', '24:00', '07:00') $$, '23514', 'new row for relation "notification_preferences" violates check constraint "notification_preferences_quiet_range"', 'ni como inicio');
select throws_ok($$ insert into public.notification_preferences (user_id, kind, quiet_start, quiet_end) values ('44444444-4444-4444-8444-444444444444', 'reminder', '22:00', '23:59:60') $$, '23514', 'new row for relation "notification_preferences" violates check constraint "notification_preferences_quiet_range"', 'ni un segundo 60, que se normaliza a las 24:00');
select lives_ok(
  $$ insert into public.notification_preferences (user_id, kind, enabled) values ('44444444-4444-4444-8444-444444444444', 'checkin_due', true)
     on conflict (user_id, kind) do update set user_id = excluded.user_id, kind = excluded.kind, enabled = excluded.enabled, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end $$,
  'un upsert por la clave (el de PostgREST) los cambia'
);
select results_eq(
  $$ select enabled, quiet_start is null, quiet_end is null from public.notification_preferences where kind = 'checkin_due' $$,
  $$ values (true, true, true) $$,
  'activado y sin horas silenciosas'
);
select throws_ok($$ update public.notification_preferences set kind = 'reminder' where kind = 'checkin_due' $$, '42501', 'notification preference key is immutable', 'el tipo de una preferencia no cambia');
select throws_ok($$ update public.notification_preferences set user_id = '55555555-5555-4555-8555-555555555555' where kind = 'checkin_due' $$, '42501', 'notification preference key is immutable', 'ni su dueño');
select throws_ok($$ insert into public.notification_preferences (user_id, kind) values ('55555555-5555-4555-8555-555555555555', 'reminder') $$, '42501', 'new row violates row-level security policy for table "notification_preferences"', 'cli-a no escribe preferencias de cli-b');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.notification_preferences), 0::bigint, 'cli-b no ve las de cli-a');
select is(pg_temp.affected($$ update public.notification_preferences set enabled = false where user_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las edita');
select is(pg_temp.affected($$ delete from public.notification_preferences where user_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni las borra');
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into public.notification_preferences (user_id, kind, enabled) values ('11111111-1111-4111-8111-111111111111', 'client_inactive', false) $$, 'un profesional también tiene las suyas');
select throws_ok($$ insert into public.notification_preferences (user_id, kind) values ('44444444-4444-4444-8444-444444444444', 'reminder') $$, '42501', 'new row violates row-level security policy for table "notification_preferences"', 'pero no a nombre de su cliente');
select is((select count(*) from public.notification_preferences), 1::bigint, 'y solo ve las suyas');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.notification_preferences $$, '42501', 'permission denied for table notification_preferences', 'anon no lee notification_preferences');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.notification_preferences $$, '42501', 'permission denied for table notification_preferences', 'service_role tampoco (de momento)');
select pg_temp.act_reset();
select throws_ok($$ update public.notification_preferences set created_at = now() - interval '1 year' where user_id = '44444444-4444-4444-8444-444444444444' and kind = 'checkin_due' $$, '42501', 'notification preference key is immutable', 'la fecha de creación no cambia, ni para quien escribe con privilegios');
select pg_temp.act_as('cli_a');
select is(pg_temp.affected($$ delete from public.notification_preferences where kind = 'checkin_due' $$), 1::bigint, 'cli-a borra una preferencia suya');
select pg_temp.act_reset();

-- reminders --------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ with i as (insert into public.reminders (user_id, kind, local_time, weekdays) values ('44444444-4444-4444-8444-444444444444', 'meal', '08:30', array[1, 2, 3]::smallint[]) returning id)
     insert into pg_temp.ids select 'rem_a', id from i $$,
  'cli-a crea un recordatorio de comida (con returning)'
);
select results_eq(
  $$ select kind::text collate "default", local_time::text collate "default", weekdays, enabled from public.reminders where id = pg_temp.id_of('rem_a') $$,
  $$ values ('meal'::text, '08:30:00'::text, array[1, 2, 3]::smallint[], true) $$,
  'con su hora y sus días, activado'
);
select lives_ok($$ insert into public.reminders (user_id, kind, local_time) values ('44444444-4444-4444-8444-444444444444', 'weight', '07:00') $$, 'uno sin días: todos los días');
select lives_ok($$ insert into public.reminders (user_id, kind, local_time, weekdays) values ('44444444-4444-4444-8444-444444444444', 'workout', '18:00', array[1, 3, 5, 7]::smallint[]) $$, 'otro de entreno');
select lives_ok($$ insert into public.reminders (user_id, kind, local_time, weekdays) values ('44444444-4444-4444-8444-444444444444', 'checkin', '10:00', array[7]::smallint[]) $$, 'y uno de check-in');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time) values ('44444444-4444-4444-8444-444444444444', 'otro', '08:00') $$, '23514', 'new row for relation "reminders" violates check constraint "reminders_kind_valid"', 'el tipo es uno de los cuatro');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time, weekdays) values ('44444444-4444-4444-8444-444444444444', 'meal', '08:00', array[0]::smallint[]) $$, '23514', 'new row for relation "reminders" violates check constraint "reminders_weekdays_valid"', 'el día 0 no existe');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time, weekdays) values ('44444444-4444-4444-8444-444444444444', 'meal', '08:00', array[8]::smallint[]) $$, '23514', 'new row for relation "reminders" violates check constraint "reminders_weekdays_valid"', 'ni el 8');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time, weekdays) values ('44444444-4444-4444-8444-444444444444', 'meal', '08:00', array[1, 1]::smallint[]) $$, '23514', 'new row for relation "reminders" violates check constraint "reminders_weekdays_valid"', 'ni un día repetido');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time, weekdays) values ('44444444-4444-4444-8444-444444444444', 'meal', '08:00', array[]::smallint[]) $$, '23514', 'new row for relation "reminders" violates check constraint "reminders_weekdays_valid"', 'ni una lista vacía');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time) values ('44444444-4444-4444-8444-444444444444', 'meal', null) $$, '23502', 'null value in column "local_time" of relation "reminders" violates not-null constraint', 'la hora es obligatoria');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time) values ('44444444-4444-4444-8444-444444444444', 'meal', '24:00') $$, '23514', 'new row for relation "reminders" violates check constraint "reminders_local_time_valid"', 'las 24:00 no son una hora del día');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time) values ('44444444-4444-4444-8444-444444444444', 'meal', '23:59:60') $$, '23514', 'new row for relation "reminders" violates check constraint "reminders_local_time_valid"', 'ni un segundo 60');
select lives_ok($$ insert into public.reminders (user_id, kind, local_time) values ('44444444-4444-4444-8444-444444444444', 'weight', '23:59') $$, 'pero las 23:59 sí');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time) values ('55555555-5555-4555-8555-555555555555', 'meal', '08:00') $$, '42501', 'new row violates row-level security policy for table "reminders"', 'cli-a no crea recordatorios a nombre de cli-b');
select lives_ok($$ update public.reminders set local_time = '09:15', enabled = false, kind = 'workout', weekdays = null where id = pg_temp.id_of('rem_a') $$, 'edita hora, tipo, días y si está activo');
select results_eq(
  $$ select kind::text collate "default", local_time::text collate "default", weekdays is null, enabled from public.reminders where id = pg_temp.id_of('rem_a') $$,
  $$ values ('workout'::text, '09:15:00'::text, true, false) $$,
  'y quedan los cambios'
);
select throws_ok($$ update public.reminders set user_id = '55555555-5555-4555-8555-555555555555' where id = pg_temp.id_of('rem_a') $$, '42501', 'permission denied for table reminders', 'el dueño no se cambia por la API');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.reminders), 0::bigint, 'cli-b no ve los recordatorios de cli-a');
select is(pg_temp.affected($$ update public.reminders set enabled = false where user_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los edita');
select is(pg_temp.affected($$ delete from public.reminders where user_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'ni los borra');
select pg_temp.act_as('pro_a');
select lives_ok($$ insert into public.reminders (user_id, kind, local_time) values ('11111111-1111-4111-8111-111111111111', 'checkin', '09:00') $$, 'un profesional también tiene los suyos');
select throws_ok($$ insert into public.reminders (user_id, kind, local_time) values ('44444444-4444-4444-8444-444444444444', 'checkin', '09:00') $$, '42501', 'new row violates row-level security policy for table "reminders"', 'pero no a nombre de su cliente');
select is((select count(*) from public.reminders), 1::bigint, 'y solo ve los suyos');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.reminders $$, '42501', 'permission denied for table reminders', 'anon no lee reminders');
select pg_temp.act_as('service_role');
select throws_ok($$ select 1 from public.reminders $$, '42501', 'permission denied for table reminders', 'service_role tampoco');
select pg_temp.act_as('cli_a');
select is(pg_temp.affected($$ delete from public.reminders where id = pg_temp.id_of('rem_a') $$), 1::bigint, 'cli-a borra un recordatorio suyo');
select pg_temp.act_reset();
select throws_ok($$ update public.reminders set user_id = '55555555-5555-4555-8555-555555555555' where user_id = '44444444-4444-4444-8444-444444444444' and kind = 'weight' $$, '42501', 'reminder owner is immutable', 'ni quien escribe con privilegios cambia el dueño');
select throws_ok($$ update public.reminders set created_at = now() - interval '1 year' where user_id = '44444444-4444-4444-8444-444444444444' and kind = 'weight' $$, '42501', 'reminder owner is immutable', 'ni la fecha de creación');
select throws_ok($$ update public.reminders set id = gen_random_uuid() where user_id = '44444444-4444-4444-8444-444444444444' and kind = 'weight' $$, '42501', 'reminder owner is immutable', 'ni el id');

-- notifications ----------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('service_role');
select lives_ok(
  $$ insert into public.notifications (user_id, kind, payload, dedupe_key) values ('44444444-4444-4444-8444-444444444444', 'plan_published', '{"plan_id": "a0000000-0000-4000-8000-000000000001"}', 'plan:a0000000-0000-4000-8000-000000000001') $$,
  'service_role encola una notificación'
);
select lives_ok($$ insert into public.notifications (user_id, kind) values ('44444444-4444-4444-8444-444444444444', 'reminder') $$, 'otra sin payload ni clave de deduplicación');
select lives_ok($$ insert into public.notifications (user_id, kind) values ('44444444-4444-4444-8444-444444444444', 'reminder') $$, 'y se pueden repetir las que no la llevan');
select throws_ok(
  $$ insert into public.notifications (user_id, kind, payload, dedupe_key) values ('44444444-4444-4444-8444-444444444444', 'plan_published', '{}', 'plan:a0000000-0000-4000-8000-000000000001') $$,
  '23505', 'duplicate key value violates unique constraint "notifications_dedupe_key"',
  'la misma clave de deduplicación para el mismo usuario, no'
);
select lives_ok(
  $$ insert into public.notifications (user_id, kind, dedupe_key) values ('55555555-5555-4555-8555-555555555555', 'plan_published', 'plan:a0000000-0000-4000-8000-000000000001') $$,
  'pero otro usuario puede tener la misma'
);
select throws_ok($$ insert into public.notifications (user_id, kind, payload) values ('44444444-4444-4444-8444-444444444444', 'plan_published', '{"peso": "a0000000-0000-4000-8000-000000000001"}') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_payload_valid"', 'un payload con una clave que no es de la lista, no');
select throws_ok($$ insert into public.notifications (user_id, kind, payload) values ('44444444-4444-4444-8444-444444444444', 'plan_published', '{"plan_id": "70 kg"}') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_payload_valid"', 'ni uno con un valor que no es un UUID: nada de datos de salud');
select throws_ok($$ insert into public.notifications (user_id, kind, payload) values ('44444444-4444-4444-8444-444444444444', 'plan_published', '[]') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_payload_valid"', 'ni uno que no es un objeto');
select throws_ok($$ insert into public.notifications (user_id, kind, dedupe_key) values ('44444444-4444-4444-8444-444444444444', 'reminder', '') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_dedupe_key_valid"', 'la clave de deduplicación no puede estar vacía');
select throws_ok($$ insert into public.notifications (user_id, kind, dedupe_key) values ('44444444-4444-4444-8444-444444444444', 'reminder', repeat('x', 121)) $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_dedupe_key_valid"', 'ni de más de 120 caracteres');
select throws_ok($$ insert into public.notifications (user_id, kind, status) values ('44444444-4444-4444-8444-444444444444', 'reminder', 'sent') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_status_fields"', 'una enviada necesita su hora de envío');
select throws_ok($$ insert into public.notifications (user_id, kind, status) values ('44444444-4444-4444-8444-444444444444', 'reminder', 'failed') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_status_fields"', 'una fallida necesita su código de error');
select throws_ok($$ insert into public.notifications (user_id, kind, error) values ('44444444-4444-4444-8444-444444444444', 'reminder', 'DeviceNotRegistered') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_status_fields"', 'una en cola no lleva error');
select throws_ok($$ insert into public.notifications (user_id, kind, status, sent_at) values ('44444444-4444-4444-8444-444444444444', 'reminder', 'cancelled', now()) $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_status_fields"', 'ni una cancelada lleva hora de envío');
select throws_ok($$ insert into public.notifications (user_id, kind, status, sent_at, error) values ('44444444-4444-4444-8444-444444444444', 'reminder', 'sent', now(), 'X') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_status_fields"', 'ni una enviada, error');
select throws_ok($$ insert into public.notifications (user_id, kind, status, error, expo_ticket_id) values ('44444444-4444-4444-8444-444444444444', 'reminder', 'failed', 'X', 'b0000000-0000-4000-8000-000000000001') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_status_fields"', 'ni una fallida, ticket');
select throws_ok($$ insert into public.notifications (user_id, kind, status, error) values ('44444444-4444-4444-8444-444444444444', 'reminder', 'failed', repeat('x', 65)) $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_error_valid"', 'el código de error no pasa de 64 caracteres');
select throws_ok($$ insert into public.notifications (user_id, kind, status, sent_at, expo_ticket_id) values ('44444444-4444-4444-8444-444444444444', 'reminder', 'sent', now(), '') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_expo_ticket_valid"', 'ni el ticket vacío');
select lives_ok($$ insert into public.notifications (user_id, kind, status, sent_at, expo_ticket_id) values ('44444444-4444-4444-8444-444444444444', 'checkin_due', 'sent', now(), 'b0000000-0000-4000-8000-000000000002') $$, 'una enviada, con su hora y su ticket');
select lives_ok($$ insert into public.notifications (user_id, kind, status, error) values ('44444444-4444-4444-8444-444444444444', 'checkin_due', 'failed', 'DeviceNotRegistered') $$, 'una fallida, con su código');
select lives_ok($$ insert into public.notifications (user_id, kind, status) values ('44444444-4444-4444-8444-444444444444', 'client_inactive', 'cancelled') $$, 'una cancelada');
select throws_ok($$ insert into public.notifications (user_id, kind) values ('77777777-7777-4777-8777-777777777777', 'reminder') $$, '23503', 'insert or update on table "notifications" violates foreign key constraint "notifications_user_id_fkey"', 'para un usuario que no existe, no');
select is((select count(*) from public.notifications), 7::bigint, 'service_role lee todas las que hay');
select throws_ok($$ update public.notifications set status = 'sent', sent_at = now() $$, '42501', 'permission denied for table notifications', 'service_role aún no actualiza (lo concederá T8.7)');
select throws_ok($$ delete from public.notifications $$, '42501', 'permission denied for table notifications', 'ni borra');
select pg_temp.act_as('cli_a');
select is((select count(*) from public.notifications), 6::bigint, 'cli-a lee sus seis notificaciones');
select is((select count(*) from public.notifications where user_id <> '44444444-4444-4444-8444-444444444444'), 0::bigint, 'y ninguna ajena');
select throws_ok($$ insert into public.notifications (user_id, kind) values ('44444444-4444-4444-8444-444444444444', 'reminder') $$, '42501', 'permission denied for table notifications', 'cli-a no se crea notificaciones');
select throws_ok($$ delete from public.notifications $$, '42501', 'permission denied for table notifications', 'ni las borra');
select throws_ok($$ update public.notifications set status = 'cancelled' $$, '42501', 'permission denied for table notifications', 'ni cambia su estado');
select throws_ok($$ update public.notifications set payload = '{}' $$, '42501', 'permission denied for table notifications', 'ni su contenido');
select lives_ok($$ update public.notifications set read_at = now() where kind = 'plan_published' $$, 'marca una como leída');
select is((select read_at from public.notifications where kind = 'plan_published'), now(), 'con la hora actual');
select throws_ok($$ update public.notifications set read_at = null where kind = 'plan_published' $$, '42501', 'notification read time is immutable', 'una leída no vuelve a no leída');
select throws_ok($$ update public.notifications set read_at = now() - interval '1 hour' where kind = 'plan_published' $$, '42501', 'notification read time is immutable', 'ni cambia de hora de lectura');
select lives_ok($$ update public.notifications set read_at = now() + interval '3 days' where id = (select id from public.notifications where kind = 'client_inactive') $$, 'otra, con una hora de lectura adelantada');
select is((select read_at from public.notifications where kind = 'client_inactive'), now(), 'se acota a la hora del servidor');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.notifications), 1::bigint, 'cli-b solo ve la suya');
select is(pg_temp.affected($$ update public.notifications set read_at = now() where user_id = '44444444-4444-4444-8444-444444444444' $$), 0::bigint, 'y no marca como leídas las de cli-a');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.notifications), 0::bigint, 'pro-a no ve las notificaciones de su cliente');
select pg_temp.act_as('anon');
select throws_ok($$ select 1 from public.notifications $$, '42501', 'permission denied for table notifications', 'anon no lee notifications');
select pg_temp.act_reset();
-- La hora de lectura, con notificaciones creadas ayer
insert into public.notifications (user_id, kind, created_at) values
  ('55555555-5555-4555-8555-555555555555', 'reminder', now() - interval '1 day'),
  ('55555555-5555-4555-8555-555555555555', 'checkin_due', now() - interval '1 day');
select pg_temp.act_as('cli_b');
select lives_ok($$ update public.notifications set read_at = now() - interval '1 hour' where kind = 'reminder' $$, 'cli-b marca como leída una de ayer con la hora de hace una hora');
select is((select read_at from public.notifications where kind = 'reminder'), now() - interval '1 hour', 'y se respeta una hora de lectura pasada');
select throws_ok($$ update public.notifications set read_at = now() - interval '2 days' where kind = 'checkin_due' $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_read_after_creation"', 'pero no una anterior a la creación');
select pg_temp.act_reset();
-- La forma de los textos y las fechas, escribiendo con privilegios (como lo haría service_role)
select lives_ok($$ insert into public.notifications (user_id, kind, status, error) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'failed', repeat('x', 64)) $$, 'un código de error de 64 caracteres sirve');
select lives_ok($$ insert into public.notifications (user_id, kind, status, error) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'failed', 'Error_42') $$, 'un código con guion bajo y cifras');
select throws_ok($$ insert into public.notifications (user_id, kind, status, error) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'failed', repeat('x', 65)) $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_error_valid"', 'pero no uno de 65');
select throws_ok($$ insert into public.notifications (user_id, kind, status, error) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'failed', '') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_error_valid"', 'ni uno vacío');
select throws_ok($$ insert into public.notifications (user_id, kind, status, error) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'failed', '1abc') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_error_valid"', 'ni uno que no empieza por letra');
select throws_ok($$ insert into public.notifications (user_id, kind, status, error) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'failed', 'El cliente pesa 92 kg') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_error_valid"', 'ni un texto libre: no es un código');
select throws_ok($$ insert into public.notifications (user_id, kind, status, sent_at, expo_ticket_id) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'sent', now(), 'peso 92 kg') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_expo_ticket_valid"', 'el ticket tiene que ser un UUID');
select lives_ok($$ insert into public.notifications (user_id, kind, status, sent_at, expo_ticket_id) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'sent', now(), 'B0000000-0000-4000-8000-00000000000A') $$, 'también en mayúsculas');
select throws_ok($$ insert into public.notifications (user_id, kind, status, sent_at, expo_ticket_id) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'sent', now(), 'xb0000000-0000-4000-8000-00000000000a') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_expo_ticket_valid"', 'pero no con algo delante');
select throws_ok($$ insert into public.notifications (user_id, kind, status, sent_at, expo_ticket_id) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'sent', now(), 'b0000000-0000-4000-8000-00000000000ax') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_expo_ticket_valid"', 'ni detrás');
select throws_ok($$ insert into public.notifications (user_id, kind, status, sent_at, expo_ticket_id) values ('55555555-5555-4555-8555-555555555555', 'checkin_due', 'sent', now(), replace('b0000000-0000-4000-8000-00000000000a', '-', '')) $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_expo_ticket_valid"', 'ni sin guiones');
select lives_ok($$ insert into public.notifications (user_id, kind, dedupe_key) values ('55555555-5555-4555-8555-555555555555', 'client_inactive', 'client_inactive:a0000000-0000-4000-8000-000000000001:2026-12-01.v2') $$, 'una clave de deduplicación con dos puntos, guiones y cifras sirve');
select lives_ok($$ insert into public.notifications (user_id, kind, dedupe_key) values ('55555555-5555-4555-8555-555555555555', 'client_inactive', 'a') $$, 'ni de un solo carácter');
select throws_ok($$ insert into public.notifications (user_id, kind, dedupe_key) values ('55555555-5555-4555-8555-555555555555', 'client_inactive', 'ABC') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_dedupe_key_valid"', 'ni con mayúsculas');
select throws_ok($$ insert into public.notifications (user_id, kind, dedupe_key) values ('55555555-5555-4555-8555-555555555555', 'client_inactive', 'a b') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_dedupe_key_valid"', 'ni con espacios');
select throws_ok($$ insert into public.notifications (user_id, kind, dedupe_key) values ('55555555-5555-4555-8555-555555555555', 'client_inactive', 'Juan Perez diabetes') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_dedupe_key_valid"', 'pero no un texto libre');
select lives_ok($$ insert into public.notifications (user_id, kind, dedupe_key) values ('55555555-5555-4555-8555-555555555555', 'client_inactive', repeat('a', 120)) $$, 'ni de 120 caracteres');
select throws_ok($$ insert into public.notifications (user_id, kind, scheduled_for) values ('55555555-5555-4555-8555-555555555555', 'reminder', 'infinity') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_times_finite"', 'cuándo toca no puede ser infinito');
select throws_ok($$ insert into public.notifications (user_id, kind, scheduled_for) values ('55555555-5555-4555-8555-555555555555', 'reminder', '-infinity') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_times_finite"', 'ni menos infinito');
select throws_ok($$ insert into public.notifications (user_id, kind, read_at) values ('55555555-5555-4555-8555-555555555555', 'reminder', 'infinity') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_times_finite"', 'ni la hora de lectura');
select throws_ok($$ insert into public.notifications (user_id, kind, status, sent_at) values ('55555555-5555-4555-8555-555555555555', 'reminder', 'sent', 'infinity') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_times_finite"', 'ni la de envío');
select lives_ok($$ insert into public.notifications (user_id, kind, read_at) values ('55555555-5555-4555-8555-555555555555', 'client_inactive', now() + interval '1 day') $$, 'una hora de lectura futura, fijada con privilegios, se guarda');
select lives_ok($$ update public.notifications set status = 'cancelled' where kind = 'client_inactive' and read_at is not null and user_id = '55555555-5555-4555-8555-555555555555' $$, 'otra edición de esa notificación');
select is((select read_at from public.notifications where kind = 'client_inactive' and status = 'cancelled' and user_id = '55555555-5555-4555-8555-555555555555'), now() + interval '1 day', 'no reescribe la hora de lectura ya fijada');
-- Lo que no cambia y el ciclo de vida, también para quien escribe con privilegios
select throws_ok($$ update public.notifications set user_id = '55555555-5555-4555-8555-555555555555' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification content is immutable', 'el destinatario no cambia');
select throws_ok($$ update public.notifications set kind = 'reminder' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification content is immutable', 'ni el tipo');
select throws_ok($$ update public.notifications set payload = '{}' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification content is immutable', 'ni el contenido');
select throws_ok($$ update public.notifications set dedupe_key = 'otra' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification content is immutable', 'ni la clave de deduplicación');
select throws_ok($$ update public.notifications set scheduled_for = now() + interval '1 day' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification content is immutable', 'ni cuándo toca');
select throws_ok($$ update public.notifications set created_at = now() - interval '1 year' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification content is immutable', 'ni su fecha de creación');
select throws_ok($$ update public.notifications set id = gen_random_uuid() where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification content is immutable', 'ni su id');
select lives_ok($$ update public.notifications set status = 'sent', sent_at = now(), expo_ticket_id = 'b0000000-0000-4000-8000-000000000003' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, 'una en cola pasa a enviada');
select throws_ok($$ update public.notifications set status = 'failed', error = 'X' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification status is final', 'una enviada no cambia de estado');
select throws_ok($$ update public.notifications set expo_ticket_id = 'b0000000-0000-4000-8000-000000000001' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification delivery data is final', 'ni de ticket');
select throws_ok($$ update public.notifications set sent_at = now() - interval '1 hour' where kind = 'plan_published' and user_id = '44444444-4444-4444-8444-444444444444' $$, '42501', 'notification delivery data is final', 'ni de hora de envío');
select lives_ok($$ update public.notifications set status = 'failed', error = 'MessageRateExceeded' where id = (select id from public.notifications where kind = 'reminder' and user_id = '44444444-4444-4444-8444-444444444444' order by id limit 1) $$, 'otra en cola pasa a fallida');
select throws_ok($$ update public.notifications set status = 'queued', error = null where error = 'MessageRateExceeded' $$, '42501', 'notification status is final', 'una fallida no vuelve a la cola');
select throws_ok($$ update public.notifications set error = 'Otro' where error = 'MessageRateExceeded' $$, '42501', 'notification delivery data is final', 'ni cambia de código de error');
select lives_ok($$ update public.notifications set status = 'cancelled' where id = (select id from public.notifications where kind = 'reminder' and status = 'queued' and user_id = '44444444-4444-4444-8444-444444444444' limit 1) $$, 'una en cola se cancela');
select throws_ok($$ update public.notifications set status = 'queued' where status = 'cancelled' $$, '42501', 'notification status is final', 'una cancelada no vuelve a la cola');
select throws_ok($$ insert into public.notifications (user_id, kind, read_at) values ('44444444-4444-4444-8444-444444444444', 'reminder', now() - interval '1 day') $$, '23514', 'new row for relation "notifications" violates check constraint "notifications_read_after_creation"', 'no se lee antes de crearse');

-- Sentencias SIN condición: sin WHERE no entra en juego la política de SELECT, así que solo la de UPDATE o DELETE decide qué filas se tocan
insert into public.notification_preferences (user_id, kind) values ('44444444-4444-4444-8444-444444444444', 'reminder');
insert into public.notifications (user_id, kind) values ('11111111-1111-4111-8111-111111111111', 'client_inactive');
select pg_temp.act_as('pro_a');
select is(pg_temp.affected($$ update public.push_tokens set device_label = 'x' $$), 1::bigint, 'pro-a, sin condición, solo edita su dispositivo (no los de su cliente)');
select is(pg_temp.affected($$ update public.notification_preferences set enabled = false $$), 1::bigint, 'ni más de una preferencia');
select is(pg_temp.affected($$ update public.reminders set enabled = false $$), 1::bigint, 'ni más de un recordatorio');
select is(pg_temp.affected($$ update public.notifications set read_at = now() $$), 1::bigint, 'ni más de una notificación (no las de su cliente)');
select is(pg_temp.affected($$ delete from public.push_tokens $$), 1::bigint, 'pro-a, sin condición, solo borra su dispositivo');
select is(pg_temp.affected($$ delete from public.notification_preferences $$), 1::bigint, 'ni más de una preferencia');
select is(pg_temp.affected($$ delete from public.reminders $$), 1::bigint, 'ni más de un recordatorio');
select pg_temp.act_reset();

-- Borrado de cuentas ---------------------------------------------------------------------------------------------------------------
delete from auth.users where id = '44444444-4444-4444-8444-444444444444';
select is((select count(*) from public.push_tokens where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'al borrar a cli-a se borran sus dispositivos');
select is((select count(*) from public.notification_preferences where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'sus preferencias');
select is((select count(*) from public.reminders where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'sus recordatorios');
select is((select count(*) from public.notifications where user_id = '44444444-4444-4444-8444-444444444444'), 0::bigint, 'sus notificaciones');
select is((select count(*) from public.push_tokens where user_id = '55555555-5555-4555-8555-555555555555'), 1::bigint, 'pero no los de cli-b');

select * from finish();
rollback;
