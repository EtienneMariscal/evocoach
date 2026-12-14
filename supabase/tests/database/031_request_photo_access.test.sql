-- Migración 023 (T7.3): `request_photo_access`, la autorización, el límite y el registro del acceso a una foto de progreso.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta
-- prueba se monta aquí (como postgres). Todo se deshace al final de la transacción.
--   fotos de progreso (82…N): 01 y 02 de cli-a y 03 de cli-b
begin;

\ir support/harness.psql

select plan(53);

select pg_temp.setup_actors();

create function pg_temp.today() returns date language sql stable as $f$ select (now() at time zone 'utc')::date $f$;
grant execute on function pg_temp.today() to public;

-- Pide la foto como el actor y la lee bajo la RLS de progress_photos: «YY» si puede pedirla y la lee, «NN» si ni lo uno ni lo otro,
-- «YN» o «NY» si la función y la política se separan. Solo `forbidden` cuenta como «no puede»; cualquier otro error se deja salir.
create function pg_temp.probe(p_actor text, p_photo uuid) returns text
language plpgsql
as $f$
declare
  v_request text;
  v_read text;
begin
  perform pg_temp.act_as(p_actor);
  begin
    perform public.request_photo_access(p_photo);
    v_request := 'Y';
  exception
    when sqlstate '42501' then
      if sqlerrm <> 'forbidden' then
        raise;
      end if;
      v_request := 'N';
  end;
  v_read := case when exists (select 1 from public.progress_photos where id = p_photo) then 'Y' else 'N' end;
  perform pg_temp.act_reset();
  return v_request || v_read;
end;
$f$;

insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
select p.id, p.client_id, pg_temp.today(), p.pose::public.photo_pose, p.client_id::text || '/' || p.id::text || '.jpg', 1200, 1600, 400000
from (values
  ('82000000-0000-4000-8000-000000000001'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'front'),
  ('82000000-0000-4000-8000-000000000002'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'side'),
  ('82000000-0000-4000-8000-000000000003'::uuid, '55555555-5555-4555-8555-555555555555'::uuid, 'front')
) as p(id, client_id, pose);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'request_photo_access', array['uuid'], 'existe public.request_photo_access(uuid)');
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
    where p.proname = 'request_photo_access' and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'request_photo_access', false, true, false, true, 'search_path=""'),
      ('public', 'request_photo_access', false, true, false, false, 'search_path=""')
  $$,
  'EXECUTE y SECURITY DEFINER: la lógica en private (definer), la envoltura en public (invoker); solo authenticated; search_path vacío'
);
select is((select count(*) from public.access_logs), 0::bigint, 'el registro de accesos parte vacío');
select is(
  (select count(*) from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'access_logs' and grantee in ('service_role', 'anon', 'authenticated') and privilege_type <> 'SELECT'),
  0::bigint,
  'nadie recibe permisos de escritura sobre access_logs: el registro lo escribe la función definer, no quien firma'
);

-- El dueño ----------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(
  public.request_photo_access('82000000-0000-4000-8000-000000000001'),
  '44444444-4444-4444-8444-444444444444/82000000-0000-4000-8000-000000000001.jpg',
  'cli-a pide su foto, aunque no haya dado el consentimiento de fotos (el consentimiento gobierna lo que lee el profesional)'
);
select is(
  public.request_photo_access('82000000-0000-4000-8000-000000000002'),
  '44444444-4444-4444-8444-444444444444/82000000-0000-4000-8000-000000000002.jpg',
  'y la otra: devuelve la ruta que tiene guardada la fila'
);
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000003') $$,
  '42501', 'forbidden', 'pero no la de cli-b'
);
select is((select count(*) from public.access_logs), 0::bigint, 'ver las propias fotos no deja registro: el registro es de los accesos de otros');
select pg_temp.act_reset();
select is((select count(*) from public.access_logs), 0::bigint, 'ni siquiera visto con privilegios');

-- El profesional sin consentimiento ------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'pro-a no pide la foto de cli-a mientras cli-a no ha dado el consentimiento de fotos'
);
select pg_temp.act_reset();
select is((select count(*) from public.access_logs), 0::bigint, 'un acceso denegado no deja registro');

-- Con el consentimiento -----------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.record_consent('progress_photos', true, '1.0') $$, 'cli-a concede el consentimiento de fotos');
select pg_temp.act_as('pro_a');
select is(
  public.request_photo_access('82000000-0000-4000-8000-000000000001'),
  '44444444-4444-4444-8444-444444444444/82000000-0000-4000-8000-000000000001.jpg',
  'pro-a pide la foto de su cliente y recibe la ruta de la fila'
);
select pg_temp.act_reset();
select results_eq(
  $$ select actor_id, subject_id, action::text collate "default", resource_type::text collate "default", resource_id, via::text collate "default"
     from public.access_logs $$,
  $$ values ('11111111-1111-4111-8111-111111111111'::uuid, '44444444-4444-4444-8444-444444444444'::uuid, 'view_photo'::text,
             'progress_photo'::text, '82000000-0000-4000-8000-000000000001'::uuid, 'photo-access'::text) $$,
  'queda una fila: quién (pro-a), de quién (cli-a), qué (view_photo, la foto) y por dónde (photo-access)'
);
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$, 'pro-a vuelve a pedir la misma foto');
select lives_ok($$ select public.request_photo_access('82000000-0000-4000-8000-000000000002') $$, 'y la otra');
select pg_temp.act_reset();
select is((select count(*) from public.access_logs), 3::bigint, 'cada firma deja su fila: tres accesos, tres filas');
select is(
  (select count(*) from public.access_logs where resource_id = '82000000-0000-4000-8000-000000000001'), 2::bigint,
  'dos de ellas, de la misma foto'
);

-- Quién lee el registro ---------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is((select count(*) from public.access_logs), 3::bigint, 'cli-a lee los accesos a sus fotos');
select pg_temp.act_as('pro_a');
select is((select count(*) from public.access_logs), 0::bigint, 'pro-a, que accedió, no lee el registro');
select pg_temp.act_as('cli_b');
select is((select count(*) from public.access_logs), 0::bigint, 'cli-b no ve los accesos a los datos de cli-a');

-- Aislamiento entre inquilinos --------------------------------------------------------------------------------
select lives_ok($$ select public.record_consent('progress_photos', true, '1.0') $$, 'cli-b concede el suyo');
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000003') $$,
  '42501', 'forbidden', 'pro-a no pide la foto de cli-b, que sí consintió: no es su cliente'
);
select pg_temp.act_as('pro_b');
select is(
  public.request_photo_access('82000000-0000-4000-8000-000000000003'),
  '55555555-5555-4555-8555-555555555555/82000000-0000-4000-8000-000000000003.jpg',
  'pro-b pide la foto de su cliente'
);
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'pero no la de cli-a, que sí consintió: no es su cliente'
);
select pg_temp.act_as('cli_b');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'cli-b no pide la foto de cli-a'
);
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'un profesional sin vínculo, nada'
);
select pg_temp.act_as('cli_sin_rol');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'quien no ha completado el alta, nada'
);
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-0000000000ff') $$,
  '42501', 'forbidden', 'una foto que no existe da lo mismo que una ajena: no se distingue'
);
select throws_ok(
  $$ select public.request_photo_access(null) $$,
  '42501', 'forbidden', 'un id nulo, también'
);
select pg_temp.act_reset();
select is(
  (select count(*) from public.access_logs), 4::bigint,
  'todo lo denegado no dejó registro: solo hay los cuatro accesos buenos (tres de pro-a y uno de pro-b)'
);
select is(
  (select count(*) from public.access_logs where subject_id = '55555555-5555-4555-8555-555555555555' and actor_id = '22222222-2222-4222-8222-222222222222'),
  1::bigint,
  'el de pro-b, sobre los datos de cli-b'
);

-- Quien no es nadie -------------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'permission denied for function request_photo_access', 'anon no pide nada'
);
select pg_temp.act_as('service_role');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'permission denied for function request_photo_access', 'service_role tampoco: lo llama el usuario, con su sesión'
);
select pg_temp.act_reset();
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'un JWT sin usuario tampoco'
);
reset role;
select pg_temp.act_reset();

-- El consentimiento se comprueba en cada petición -------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.record_consent('progress_photos', false, '1.0') $$, 'cli-a retira el consentimiento de fotos');
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'pro-a ya no puede pedir la foto, al instante'
);
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$, 'cli-a sigue pidiendo las suyas');
select lives_ok($$ select public.record_consent('progress_photos', true, '1.1') $$, 'cli-a lo concede de nuevo (otra versión del texto)');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$, 'pro-a vuelve a poder');

-- El vínculo también -------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.end_link('cccccccc-cccc-4ccc-8ccc-ccccccccccc1') $$, 'cli-a termina su vínculo con pro-a');
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'con el vínculo terminado, pro-a no pide fotos aunque el consentimiento siga concedido'
);
select pg_temp.act_reset();
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '22222222-2222-4222-8222-222222222222', 'NWV00235', 'redeemed', '44444444-4444-4444-8444-444444444444', now());
insert into public.client_links (professional_id, client_id, status, invitation_id, started_at)
values ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', 'active', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', now());
select pg_temp.act_as('pro_b');
select lives_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  'pro-b, con vínculo nuevo con cli-a, sí (el consentimiento vale para el profesional vinculado)'
);
select pg_temp.act_reset();

-- Lo que pide la función es lo que deja ver la RLS --------------------------------------------------------------
-- Cada actor con cada foto: pedirla y leerla bajo la RLS de progress_photos coinciden (la función y la política no pueden
-- separarse sin que esto falle). Estado: cli-a y cli-b consienten; pro-b está vinculado con los dos; pro-a ya no con ninguno.
select results_eq(
  $$
    select a.actor::text collate "default", p.n, pg_temp.probe(a.actor, p.photo) collate "default"
    from (values ('cli_a'), ('cli_b'), ('cli_sin_rol'), ('pro_a'), ('pro_b'), ('pro_sin_vinculo')) as a(actor),
         (values (1, '82000000-0000-4000-8000-000000000001'::uuid), (2, '82000000-0000-4000-8000-000000000002'::uuid),
                 (3, '82000000-0000-4000-8000-000000000003'::uuid)) as p(n, photo)
    order by 1, 2
  $$,
  $$
    values
      ('cli_a'::text, 1, 'YY'::text), ('cli_a', 2, 'YY'), ('cli_a', 3, 'NN'),
      ('cli_b', 1, 'NN'), ('cli_b', 2, 'NN'), ('cli_b', 3, 'YY'),
      ('cli_sin_rol', 1, 'NN'), ('cli_sin_rol', 2, 'NN'), ('cli_sin_rol', 3, 'NN'),
      ('pro_a', 1, 'NN'), ('pro_a', 2, 'NN'), ('pro_a', 3, 'NN'),
      ('pro_b', 1, 'YY'), ('pro_b', 2, 'YY'), ('pro_b', 3, 'YY'),
      ('pro_sin_vinculo', 1, 'NN'), ('pro_sin_vinculo', 2, 'NN'), ('pro_sin_vinculo', 3, 'NN')
  $$,
  'seis cuentas por tres fotos: pedir la foto y verla bajo la RLS coinciden en las 18 combinaciones'
);

-- El límite: 120 firmas cada 10 minutos por usuario --------------------------------------------------------------
-- `now()` es fijo dentro de la transacción, así que la ventana no cambia a mitad de la prueba.
select count(*) as pro_b_logs from public.access_logs where actor_id = '22222222-2222-4222-8222-222222222222' \gset
insert into private.rate_limits (user_id, action, window_start, hits)
values
  ('22222222-2222-4222-8222-222222222222', 'photo_access', date_bin(interval '10 minutes', now(), timestamptz '2000-01-01 00:00:00+00'), 119),
  ('44444444-4444-4444-8444-444444444444', 'photo_access', date_bin(interval '10 minutes', now(), timestamptz '2000-01-01 00:00:00+00') - interval '10 minutes', 120)
on conflict (user_id, action, window_start) do update set hits = excluded.hits;
select pg_temp.act_as('pro_b');
select lives_ok($$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$, 'con 119 en la ventana, la firma 120 pasa');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  'P0001', 'rate_limited', 'la 121.ª da rate_limited'
);
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000003') $$,
  'P0001', 'rate_limited', 'también con otra foto: el límite es por usuario, no por foto'
);
select pg_temp.act_reset();
select is(
  (select hits from private.rate_limits
   where user_id = '22222222-2222-4222-8222-222222222222' and action = 'photo_access'
     and window_start = date_bin(interval '10 minutes', now(), timestamptz '2000-01-01 00:00:00+00')),
  120,
  'lo que se rechaza no suma al contador'
);
select is(
  (select count(*) from public.access_logs where actor_id = '22222222-2222-4222-8222-222222222222'),
  (:pro_b_logs + 1)::bigint,
  'y no deja registro: solo la firma 120 añadió una fila'
);
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  'con 120 en la ventana ANTERIOR, cli-a vuelve a poder en esta'
);
select pg_temp.act_as('cli_b');
select lives_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000003') $$,
  'y el límite de pro-b no afecta a otro usuario'
);
select pg_temp.act_reset();
-- Lo que se deniega no gasta cupo
select pg_temp.act_as('pro_sin_vinculo');
select throws_ok(
  $$ select public.request_photo_access('82000000-0000-4000-8000-000000000001') $$,
  '42501', 'forbidden', 'pro-sin-vínculo es denegado'
);
select pg_temp.act_reset();
select is(
  (select count(*) from private.rate_limits where user_id = '33333333-3333-4333-8333-333333333333' and action = 'photo_access'),
  0::bigint,
  'una petición denegada no cuenta en el límite'
);

select * from finish();
rollback;
