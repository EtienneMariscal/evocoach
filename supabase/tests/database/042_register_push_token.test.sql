-- Migración 031 (T8.5, ADR 0074): register_push_token, el registro del token push de un dispositivo.
--
-- Qué se comprueba:
--   * estructura y permisos: la pública es INVOKER y la privada DEFINER, solo `authenticated` ejecuta, `anon` no;
--   * un token nuevo queda del que llama, activo y visto ahora; repetirlo (el inicio de sesión siguiente) lo reactiva, borra la marca de
--     «muerto» que deja `send-push` y devuelve la MISMA fila;
--   * el mismo dispositivo con el otro prefijo (`ExpoPushToken[x]` y `ExponentPushToken[x]` son el mismo para Expo) o con otra plataforma
--     reemplaza la fila, no crea una segunda;
--   * otra cuenta reclama el token (el móvil compartido, la cuenta anterior no pudo revocarlo): la fila pasa a la nueva y la anterior no
--     conserva nada; los otros dispositivos del mismo usuario no se tocan;
--   * valida antes de borrar: un token mal formado que comparte lo de dentro de los corchetes con uno ajeno NO borra el ajeno, y un fallo de
--     la tabla (etiqueta) tampoco (la sentencia es atómica);
--   * cualquier usuario con sesión, con o sin rol, puede registrar el suyo.
--
-- Actores y fixture común: support/harness.psql (T1.14). Todo se deshace al final.
begin;

\ir support/harness.psql

select plan(61);

select pg_temp.setup_actors();

create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Estructura y permisos -------------------------------------------------------------------------------------------------------------
select has_function('public', 'register_push_token', array['text', 'text', 'text'], 'existe public.register_push_token');
select has_function('private', 'register_push_token', array['text', 'text', 'text'], 'existe private.register_push_token');
select is(
  (select prosecdef from pg_proc where oid = 'public.register_push_token(text, text, text)'::regprocedure), false,
  'la pública es SECURITY INVOKER'
);
select is(
  (select prosecdef from pg_proc where oid = 'private.register_push_token(text, text, text)'::regprocedure), true,
  'la privada es SECURITY DEFINER'
);
select function_privs_are('public', 'register_push_token', array['text', 'text', 'text'], 'authenticated', array['EXECUTE'], 'authenticated ejecuta la pública');
select function_privs_are('public', 'register_push_token', array['text', 'text', 'text'], 'anon', array[]::text[], 'anon no ejecuta la pública');
select function_privs_are('private', 'register_push_token', array['text', 'text', 'text'], 'anon', array[]::text[], 'anon no ejecuta la privada');

select pg_temp.act_as('anon');
select throws_ok(
  $$ select public.register_push_token('ExponentPushToken[abcdefghijklmnop]', 'android') $$,
  '42501', 'permission denied for function register_push_token',
  'sin sesión no se puede registrar nada'
);

select pg_temp.act_reset();
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok(
  $$ select public.register_push_token('ExponentPushToken[abcdefghijklmnop]', 'android') $$,
  '42501', 'forbidden',
  'un JWT sin sub tampoco registra nada'
);
select pg_temp.act_reset();

-- cli-a registra su dispositivo -------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ with i as (select public.register_push_token('ExponentPushToken[abcdefghijklmnop]', 'android', 'POCO X4 Pro') as id)
     insert into pg_temp.ids select 'tok_a', id from i $$,
  'cli-a registra un token nuevo'
);
select results_eq(
  $$ select user_id, platform::text collate "default", device_label::text collate "default", revoked_at is null, invalidated_at is null,
            last_seen_at = now()
     from public.push_tokens where id = pg_temp.id_of('tok_a') $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid, 'android'::text, 'POCO X4 Pro'::text, true, true, true) $$,
  'queda suyo, activo y visto ahora'
);
select is((select count(*) from public.push_tokens), 1::bigint, 'y es el único dispositivo de cli-a');

-- Iniciar sesión otra vez: el mismo token se reactiva -----------------------------------------------------------------------------------
select lives_ok(
  $$ update public.push_tokens set revoked_at = now() where id = pg_temp.id_of('tok_a') $$,
  'cerrar sesión lo revoca (UPDATE bajo RLS, como antes de la 031)'
);
select is((select revoked_at is not null from public.push_tokens where id = pg_temp.id_of('tok_a')), true, 'queda revocado');
select pg_temp.act_reset();
update public.push_tokens set invalidated_at = now() where id = pg_temp.id_of('tok_a');
select pg_temp.act_as('cli_a');
select is(
  (select public.register_push_token('ExponentPushToken[abcdefghijklmnop]', 'android') = pg_temp.id_of('tok_a')), true,
  'registrarlo otra vez devuelve la MISMA fila'
);
select results_eq(
  $$ select revoked_at is null, invalidated_at is null, device_label is null, last_seen_at = now()
     from public.push_tokens where id = pg_temp.id_of('tok_a') $$,
  $$ values (true, true, true, true) $$,
  'la reactiva, borra la marca de «muerto», refresca la etiqueta (sin etiqueta) y la vuelve a ver'
);
select is((select count(*) from public.push_tokens), 1::bigint, 'sigue habiendo una sola fila');

-- Otro dispositivo del mismo usuario: no se toca el anterior ------------------------------------------------------------------------------
select lives_ok(
  $$ with i as (select public.register_push_token('ExponentPushToken[qrstuvwxyz0123456]', 'ios', 'iPhone') as id)
     insert into pg_temp.ids select 'tok_a_ios', id from i $$,
  'cli-a registra un segundo dispositivo'
);
select is((select count(*) from public.push_tokens), 2::bigint, 'cli-a tiene dos dispositivos');
select is(
  (select revoked_at is null from public.push_tokens where id = pg_temp.id_of('tok_a')), true,
  'y el primero sigue activo'
);

-- Reactivar un dispositivo no toca los demás del mismo usuario ------------------------------------------------------------------------
select lives_ok(
  $$ update public.push_tokens set revoked_at = now() where id = pg_temp.id_of('tok_a_ios') $$,
  'cli-a revoca el iPhone'
);
select lives_ok(
  $$ select public.register_push_token('ExponentPushToken[abcdefghijklmnop]', 'android') $$,
  'y vuelve a registrar el otro dispositivo'
);
select is(
  (select revoked_at is not null from public.push_tokens where id = pg_temp.id_of('tok_a_ios')), true,
  'el iPhone sigue revocado: solo se reactiva el dispositivo que se registra'
);

-- El mismo dispositivo con el otro prefijo --------------------------------------------------------------------------------------------
select lives_ok(
  $$ with i as (select public.register_push_token('ExpoPushToken[abcdefghijklmnop]', 'android', 'POCO X4 Pro') as id)
     insert into pg_temp.ids select 'tok_a2', id from i $$,
  'el mismo dispositivo con el prefijo ExpoPushToken'
);
select isnt(pg_temp.id_of('tok_a2'), pg_temp.id_of('tok_a'), 'es una fila nueva');
select is(
  (select count(*) from public.push_tokens where substring(expo_token from '\[(.*)\]$') = 'abcdefghijklmnop'), 1::bigint,
  'pero sigue habiendo UNA sola fila de ese dispositivo'
);
select is(
  (select expo_token from public.push_tokens where id = pg_temp.id_of('tok_a2')), 'ExpoPushToken[abcdefghijklmnop]',
  'con el texto que mandó la app'
);
select is_empty($$ select 1 from public.push_tokens where id = pg_temp.id_of('tok_a') $$, 'y la anterior ya no existe');

-- El mismo token con otra plataforma --------------------------------------------------------------------------------------------------
select lives_ok(
  $$ select public.register_push_token('ExpoPushToken[abcdefghijklmnop]', 'ios') $$,
  'el mismo token desde otra plataforma'
);
select results_eq(
  $$ select platform::text collate "default" from public.push_tokens where substring(expo_token from '\[(.*)\]$') = 'abcdefghijklmnop' $$,
  $$ values ('ios'::text) $$,
  'reemplaza la fila (la plataforma no se cambia en una existente) y queda una sola'
);

-- Otra cuenta reclama el token (el móvil compartido) ----------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select lives_ok(
  $$ with i as (select public.register_push_token('ExpoPushToken[abcdefghijklmnop]', 'ios', 'Móvil compartido') as id)
     insert into pg_temp.ids select 'tok_b', id from i $$,
  'cli-b registra el token que tenía cli-a'
);
select results_eq(
  $$ select user_id, device_label::text collate "default", revoked_at is null from public.push_tokens where id = pg_temp.id_of('tok_b') $$,
  $$ values ('55555555-5555-4555-8555-555555555555'::uuid, 'Móvil compartido'::text, true) $$,
  'ahora es de cli-b, activo y con su etiqueta'
);
select pg_temp.act_as('cli_a');
select is_empty(
  $$ select 1 from public.push_tokens where substring(expo_token from '\[(.*)\]$') = 'abcdefghijklmnop' $$,
  'cli-a ya no tiene ese dispositivo'
);
select is(
  (select count(*) from public.push_tokens), 1::bigint,
  'y conserva el otro (el iPhone)'
);
select pg_temp.act_reset();
select results_eq(
  $$ select user_id from public.push_tokens where substring(expo_token from '\[(.*)\]$') = 'abcdefghijklmnop' $$,
  $$ values ('55555555-5555-4555-8555-555555555555'::uuid) $$,
  'en la tabla hay una sola fila de ese token y es de cli-b'
);

-- Validar antes de borrar -------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select throws_ok($$ select public.register_push_token('abc', 'android') $$, '22023', 'validation', 'un token sin la forma de Expo no vale');
select throws_ok($$ select public.register_push_token('FooToken[abcdefghijklmnop]', 'android') $$, '22023', 'validation', 'ni con otro prefijo');
select throws_ok($$ select public.register_push_token('ExponentPushToken[corto]', 'android') $$, '22023', 'validation', 'ni demasiado corto');
select throws_ok(
  $$ select public.register_push_token('ExponentPushToken[' || repeat('a', 101) || ']', 'android') $$,
  '22023', 'validation', 'ni demasiado largo'
);
select throws_ok($$ select public.register_push_token('ExponentPushToken[abcdefghij!klm]', 'android') $$, '22023', 'validation', 'ni con un carácter que no sea del conjunto');
select throws_ok($$ select public.register_push_token(null, 'android') $$, '22023', 'validation', 'ni sin token');
select throws_ok(
  $$ select public.register_push_token('xExponentPushToken[abcdefghijklmnop]', 'android') $$,
  '22023', 'validation', 'ni con algo delante del prefijo'
);
select throws_ok(
  $$ select public.register_push_token('ExponentPushToken[abcdefghijklmnop]x', 'android') $$,
  '22023', 'validation', 'ni con algo detrás del corchete'
);
select throws_ok(
  $$ select public.register_push_token('ExponentPushToken[abcdefghi]', 'android') $$,
  '22023', 'validation', 'ni con nueve caracteres dentro (el mínimo es diez)'
);
select throws_ok($$ select public.register_push_token('ExponentPushToken[abcdefghijklmnoq]', 'web') $$, '22023', 'validation', 'la plataforma solo es android o ios');
select throws_ok($$ select public.register_push_token('ExponentPushToken[abcdefghijklmnoq]', null) $$, '22023', 'validation', 'ni vacía');
select throws_ok(
  $$ select public.register_push_token('Evil[abcdefghijklmnop]', 'android') $$,
  '22023', 'validation', 'un token mal formado con lo de dentro de los corchetes de otro...'
);
select pg_temp.act_reset();
select results_eq(
  $$ select user_id from public.push_tokens where substring(expo_token from '\[(.*)\]$') = 'abcdefghijklmnop' $$,
  $$ values ('55555555-5555-4555-8555-555555555555'::uuid) $$,
  '...no le quita el dispositivo a su dueño'
);
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ select public.register_push_token('ExpoPushToken[abcdefghijklmnop]', 'ios', repeat('x', 81)) $$,
  '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_device_label_valid"',
  'una etiqueta que la tabla rechaza falla...'
);
select throws_ok(
  $$ select public.register_push_token('ExpoPushToken[abcdefghijklmnop]', 'ios', E'Móvil\nde Juan') $$,
  '23514', 'new row for relation "push_tokens" violates check constraint "push_tokens_device_label_valid"',
  'también con un salto de línea'
);
select pg_temp.act_reset();
select results_eq(
  $$ select user_id from public.push_tokens where substring(expo_token from '\[(.*)\]$') = 'abcdefghijklmnop' $$,
  $$ values ('55555555-5555-4555-8555-555555555555'::uuid) $$,
  '...y, al ser una sola sentencia, tampoco deja a cli-b sin su fila'
);

-- cli-b: iniciar sesión otra vez reactiva su token ------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select lives_ok(
  $$ update public.push_tokens set revoked_at = now() where id = pg_temp.id_of('tok_b') $$,
  'cli-b cierra sesión: revoca el token'
);
select lives_ok(
  $$ select public.register_push_token('ExpoPushToken[abcdefghijklmnop]', 'ios', 'Móvil compartido') $$,
  'y al volver a entrar lo registra otra vez'
);
select is(
  (select revoked_at is null from public.push_tokens where id = pg_temp.id_of('tok_b')), true,
  'queda activo y es la misma fila'
);

-- Con o sin rol ----------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.register_push_token('ExponentPushToken[profesionalAAAA1]', 'android') $$,
  'un profesional registra el suyo'
);
select pg_temp.act_as('cli_sin_rol');
select lives_ok(
  $$ select public.register_push_token('ExponentPushToken[sinRolBBBBBBB2]', 'android') $$,
  'también quien aún no ha elegido rol'
);
select is((select count(*) from public.push_tokens), 1::bigint, 'y solo ve el suyo');
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.register_push_token('ExponentPushToken[abcdefghij]', 'android') $$,
  'diez caracteres dentro: el mínimo, vale'
);
select lives_ok(
  $$ select public.register_push_token('ExponentPushToken[' || repeat('b', 100) || ']', 'android') $$,
  'cien caracteres dentro: el máximo, vale'
);
select lives_ok(
  $$ select public.register_push_token('ExpoPushToken[abc_def-ghijkl]', 'ios') $$,
  'con guion bajo y guion medio dentro, vale'
);
select is((select count(*) from public.push_tokens), 4::bigint, 'y el profesional ve sus cuatro dispositivos');

select * from finish();
rollback;
