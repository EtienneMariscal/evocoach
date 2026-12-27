-- Migración 029 (T8.2): get_dashboard, el panel del profesional.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Lo propio de esta prueba se monta
-- aquí (como postgres) y todo se deshace al final de la transacción. La hora se fija con el segundo argumento de `private.get_dashboard`
-- (la API solo expone `public`, que usa `now()`): jueves 2027-06-10 12:30 UTC = 14:30 en Madrid (CEST) y 00:30 del día 11 en Auckland (NZST).
--
-- Clientes de pro-a (el umbral de inactividad de pro-a es el de fábrica, 3 días):
--   Ana     Madrid    activa hoy, 80 %; un check-in enviado de pro-b (de cuando era su cliente) y uno revisado de pro-a → sin banderas
--   Bea     Madrid    última actividad hace 3 días (justo el umbral), 90 %
--   Carla   Madrid    hace 2 días, 49,40 % (se redondea a 49: un techo la dejaría en 50)
--   Dani    Madrid    hoy, 49,60 % (se redondea a 50), dos check-ins enviados y uno revisado
--   Eva     Madrid    hoy, sin adherencia, tres check-ins pendientes: dos de días pasados y uno de hoy
--   Fran    Madrid    sin fila de actividad: cuenta desde que empezó el vínculo (hace 5 días)
--   Gus     Madrid    con fila de actividad pero sin última actividad: cuenta desde el vínculo (hace 1 día)
--   Hugo    Auckland  misma hora de actividad que Iván, 40 %, un check-in pendiente de «hoy en Madrid» (ya pasado en Auckland) y uno enviado:
--                     las cuatro banderas a la vez
--   Iván    Madrid    la misma actividad que Hugo (tres días en Madrid, cuatro en Auckland) y el mismo check-in pendiente
--   (sin nombre)      hoy y con la actividad anotada en el FUTURO (nunca días negativos), 60 %
--   Pau / pau Madrid  empate total con el anterior en todo menos el nombre y el id: se ordenan sin distinguir mayúsculas y luego por id
--   Exiliado          vínculo terminado: no sale · Invitado: vínculo pendiente: no sale
--   Cli A             el cliente del arnés, activo hoy, 100 %
--   Nuria   Madrid    activa hoy y sin adherencia: va la última de las del mismo día (los sin dato, al final)
--   Lola    Madrid    última actividad a las 23:30 UTC del día 7 = 01:30 del día 8 en Madrid: dos días, no tres (cuenta el día del cliente)
--   Abel    Madrid    como Pau, pero con un nombre que va antes: el orden por nombre es ascendente
begin;

\ir support/harness.psql

select plan(61);

select pg_temp.setup_actors();

insert into public.checkin_templates (id, professional_id, name)
values
  ('d9000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Semanal de pro-a'),
  ('d9000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'Semanal de pro-b');

create function pg_temp.cid(p_n integer) returns uuid
language sql immutable as $f$
  select ('d8000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid
$f$;
grant execute on function pg_temp.cid(integer) to public;

create function pg_temp.new_client(p_n integer, p_name text, p_tz text default 'Europe/Madrid') returns void
language plpgsql as $f$
begin
  perform pg_temp.new_user(pg_temp.cid(p_n));
  update public.profiles set role = 'client', full_name = p_name, timezone = p_tz where id = pg_temp.cid(p_n);
  perform pg_temp.give_health_consent(pg_temp.cid(p_n));
end;
$f$;

create function pg_temp.link(p_n integer, p_pro text, p_since timestamptz, p_status text default 'active') returns void
language plpgsql as $f$
begin
  insert into public.client_links (professional_id, client_id, status, started_at, ended_at)
  values (
    pg_temp.actor(p_pro), pg_temp.cid(p_n), p_status::public.link_status,
    case when p_status <> 'pending' then p_since end,
    case when p_status = 'ended' then p_since + interval '1 day' end
  );
end;
$f$;

-- Un check-in del cliente, en el estado que se pida (nace pendiente y se avanza como en la vida real)
create function pg_temp.checkin(p_n integer, p_due date, p_state text default 'pending', p_pro text default 'pro_a') returns void
language plpgsql as $f$
begin
  insert into public.checkins (client_id, professional_id, template_id, due_on)
  values (
    pg_temp.cid(p_n), pg_temp.actor(p_pro),
    case p_pro when 'pro_a' then 'd9000000-0000-4000-8000-000000000001' else 'd9000000-0000-4000-8000-000000000002' end::uuid,
    p_due
  );
  if p_state in ('submitted', 'reviewed') then
    update public.checkins set status = 'submitted', submitted_at = now() - interval '1 hour'
    where client_id = pg_temp.cid(p_n) and due_on = p_due;
  end if;
  if p_state = 'reviewed' then
    update public.checkins set status = 'reviewed', reviewed_at = now()
    where client_id = pg_temp.cid(p_n) and due_on = p_due;
  end if;
end;
$f$;

-- La fila de `client_activity` tal como se pide (los check-ins enviados ya la habrán tocado: se reescribe entera)
create function pg_temp.activity(p_client uuid, p_last timestamptz, p_adherence numeric, p_last_checkin timestamptz default null) returns void
language plpgsql as $f$
begin
  insert into public.client_activity (client_id, last_activity_at, adherence_7d, adherence_computed_at, last_checkin_at)
  values (p_client, p_last, p_adherence, timestamptz '2027-06-10 12:00+00', p_last_checkin)
  on conflict (client_id) do update
  set last_activity_at = excluded.last_activity_at, adherence_7d = excluded.adherence_7d,
      adherence_computed_at = excluded.adherence_computed_at, last_checkin_at = excluded.last_checkin_at;
end;
$f$;

-- Ana: fue de pro-b (con un check-in enviado que no es de pro-a) y ahora es de pro-a
select pg_temp.new_client(1, 'Ana');
select pg_temp.link(1, 'pro_b', timestamptz '2027-03-01 10:00+00');
select pg_temp.checkin(1, date '2027-05-31', 'submitted', 'pro_b');
update public.client_links set status = 'ended', ended_at = timestamptz '2027-04-01 10:00+00'
where client_id = pg_temp.cid(1) and professional_id = pg_temp.actor('pro_b');
select pg_temp.link(1, 'pro_a', timestamptz '2027-04-02 10:00+00');
select pg_temp.checkin(1, date '2027-06-03', 'reviewed');
select pg_temp.activity(pg_temp.cid(1), timestamptz '2027-06-10 08:00+00', 80);

select pg_temp.new_client(2, 'Bea');
select pg_temp.link(2, 'pro_a', timestamptz '2027-04-01 10:00+00');
select pg_temp.activity(pg_temp.cid(2), timestamptz '2027-06-07 12:00+00', 90);

select pg_temp.new_client(3, 'Carla');
select pg_temp.link(3, 'pro_a', timestamptz '2027-04-01 10:00+00');
select pg_temp.activity(pg_temp.cid(3), timestamptz '2027-06-08 12:00+00', 49.40);

select pg_temp.new_client(4, 'Dani');
select pg_temp.link(4, 'pro_a', timestamptz '2027-04-01 10:00+00');
select pg_temp.checkin(4, date '2027-05-25', 'reviewed');
select pg_temp.checkin(4, date '2027-06-01', 'submitted');
select pg_temp.checkin(4, date '2027-06-08', 'submitted');
select pg_temp.activity(pg_temp.cid(4), timestamptz '2027-06-10 09:00+00', 49.60, timestamptz '2027-06-09 10:00+00');

select pg_temp.new_client(5, 'Eva');
select pg_temp.link(5, 'pro_a', timestamptz '2027-04-01 10:00+00');
select pg_temp.checkin(5, date '2027-06-03');
select pg_temp.checkin(5, date '2027-06-09');
select pg_temp.checkin(5, date '2027-06-10');
select pg_temp.activity(pg_temp.cid(5), timestamptz '2027-06-10 07:00+00', null);

select pg_temp.new_client(6, 'Fran');
select pg_temp.link(6, 'pro_a', timestamptz '2027-06-05 12:00+00');

select pg_temp.new_client(7, 'Gus');
select pg_temp.link(7, 'pro_a', timestamptz '2027-06-09 12:00+00');
select pg_temp.activity(pg_temp.cid(7), null, null);

select pg_temp.new_client(8, 'Hugo', 'Pacific/Auckland');
select pg_temp.link(8, 'pro_a', timestamptz '2027-05-01 10:00+00');
select pg_temp.checkin(8, date '2027-06-10');
select pg_temp.checkin(8, date '2027-06-01', 'submitted');
select pg_temp.activity(pg_temp.cid(8), timestamptz '2027-06-07 10:30+00', 40);

select pg_temp.new_client(9, 'Iván');
select pg_temp.link(9, 'pro_a', timestamptz '2027-05-01 10:00+00');
select pg_temp.checkin(9, date '2027-06-10');
select pg_temp.activity(pg_temp.cid(9), timestamptz '2027-06-07 10:30+00', 70);

select pg_temp.new_client(10, null);
select pg_temp.link(10, 'pro_a', timestamptz '2027-05-01 10:00+00');
select pg_temp.activity(pg_temp.cid(10), timestamptz '2027-06-12 12:00+00', 60);

select pg_temp.new_client(11, 'Pau');
select pg_temp.link(11, 'pro_a', timestamptz '2027-05-01 10:00+00');
select pg_temp.activity(pg_temp.cid(11), timestamptz '2027-06-10 06:00+00', 60);
select pg_temp.new_client(12, 'pau');
select pg_temp.link(12, 'pro_a', timestamptz '2027-05-01 10:00+00');
select pg_temp.activity(pg_temp.cid(12), timestamptz '2027-06-10 06:00+00', 60);

select pg_temp.new_client(13, 'Exiliado');
select pg_temp.link(13, 'pro_a', timestamptz '2027-04-01 10:00+00', 'ended');
select pg_temp.new_client(14, 'Invitado');
select pg_temp.link(14, 'pro_a', null, 'pending');

select pg_temp.activity('44444444-4444-4444-8444-444444444444', timestamptz '2027-06-10 10:00+00', 100);

select pg_temp.new_client(16, 'Lola');
select pg_temp.link(16, 'pro_a', timestamptz '2027-05-01 10:00+00');
select pg_temp.activity(pg_temp.cid(16), timestamptz '2027-06-07 23:30+00', 75);

select pg_temp.new_client(17, 'Abel');
select pg_temp.link(17, 'pro_a', timestamptz '2027-05-01 10:00+00');
select pg_temp.activity(pg_temp.cid(17), timestamptz '2027-06-10 06:00+00', 60);

select pg_temp.new_client(15, 'Nuria');
select pg_temp.link(15, 'pro_a', timestamptz '2027-05-01 10:00+00');
select pg_temp.activity(pg_temp.cid(15), timestamptz '2027-06-10 09:30+00', null);

-- Un cliente de pro-b con la última actividad hace diez días (a la hora de verdad), para probar la función pública
select pg_temp.activity('55555555-5555-4555-8555-555555555555', now() - interval '10 days', 70);

-- Estructura y permisos ---------------------------------------------------------------------------------------
select has_function('public', 'get_dashboard', array['integer'], 'existe public.get_dashboard(integer): la API no recibe la hora');
select has_function('private', 'get_dashboard', array['integer', 'timestamp with time zone'], 'existe private.get_dashboard(integer, timestamptz)');

select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'get_dashboard' and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'get_dashboard', false, true, false),
      ('public', 'get_dashboard', false, true, false)
  $$,
  'EXECUTE de get_dashboard: solo authenticated'
);
select results_eq(
  $$
    select n.nspname::text collate "default", p.proname::text collate "default", p.prosecdef, p.provolatile::text collate "default",
           array_to_string(p.proconfig, ',')::text collate "default"
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'get_dashboard' and n.nspname in ('public', 'private')
    order by 1, 2
  $$,
  $$
    values
      ('private', 'get_dashboard', true, 's', 'search_path=""'),
      ('public', 'get_dashboard', false, 's', 'search_path=""')
  $$,
  'la pública es SECURITY INVOKER y la lógica, SECURITY DEFINER; las dos STABLE y con search_path vacío'
);
select is(
  pg_get_function_result('private.get_dashboard(integer, timestamp with time zone)'::regprocedure),
  pg_get_function_result('public.get_dashboard(integer)'::regprocedure),
  'las dos funciones devuelven las mismas columnas, con los mismos tipos y en el mismo orden'
);
select is(
  pg_get_function_result('public.get_dashboard(integer)'::regprocedure),
  'TABLE(client_id uuid, full_name text, link_started_at timestamp with time zone, last_activity_at timestamp with time zone, '
    || 'days_inactive integer, adherence_7d integer, adherence_computed_at timestamp with time zone, last_checkin_at timestamp with time zone, '
    || 'checkins_to_review integer, checkins_overdue integer, flags text[])',
  'el contrato de columnas del panel'
);

-- Quién puede llamarla ----------------------------------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok($$ select * from public.get_dashboard() $$, '42501', 'permission denied for function get_dashboard', 'anon no puede');
select pg_temp.act_as('service_role');
select throws_ok($$ select * from public.get_dashboard() $$, '42501', 'permission denied for function get_dashboard', 'service_role no puede');
select pg_temp.act_as('cli_a');
select throws_ok($$ select * from public.get_dashboard() $$, '42501', 'forbidden', 'un cliente recibe forbidden');
select pg_temp.act_as('cli_sin_rol');
select throws_ok($$ select * from public.get_dashboard() $$, '42501', 'forbidden', 'quien no ha completado el alta recibe forbidden');
select pg_temp.act_as('pro_sin_vinculo');
select is_empty($$ select * from public.get_dashboard() $$, 'un profesional sin clientes recibe una lista vacía');
select pg_temp.act_as('pro_b');
select results_eq(
  $$ select full_name from public.get_dashboard() $$,
  $$ values ('Cli B') $$,
  'pro-b ve solo a su cliente: ninguno de pro-a (y Ana, que fue suya, ya no sale)'
);

-- El argumento: umbral de inactividad de 1 a 30 -----------------------------------------------------------------
select pg_temp.act_as('pro_a');
select throws_ok($$ select * from public.get_dashboard(0) $$, '22023', 'validation', '0 días no vale');
select throws_ok($$ select * from public.get_dashboard(31) $$, '22023', 'validation', '31 días no vale');
select throws_ok($$ select * from public.get_dashboard(-1) $$, '22023', 'validation', 'un umbral negativo no vale');
select lives_ok($$ select * from public.get_dashboard(1) $$, '1 día vale');
select lives_ok($$ select * from public.get_dashboard(30) $$, '30 días valen');
select is((select count(*) from public.get_dashboard(p_inactive_days => 7)), 16::bigint, 'el argumento se pasa por nombre');
select is((select count(*) from public.get_dashboard()), 16::bigint, 'sin argumento sale lo mismo: 16 clientes activos (no el terminado, ni el pendiente, ni el de pro-b)');

-- El contenido y el orden, con la hora fijada ---------------------------------------------------------------------
select results_eq(
  $$
    select coalesce(full_name, '(sin nombre)')::text, days_inactive, adherence_7d, checkins_to_review, checkins_overdue, flags
    from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00')
  $$,
  $$
    values
      ('Hugo', 4, 40, 1, 1, '{inactive,low_adherence,checkin_overdue,checkin_to_review}'::text[]),
      ('Fran', 5, null, 0, 0, '{inactive}'::text[]),
      ('Iván', 3, 70, 0, 0, '{inactive}'::text[]),
      ('Bea', 3, 90, 0, 0, '{inactive}'::text[]),
      ('Carla', 2, 49, 0, 0, '{low_adherence}'::text[]),
      ('Eva', 0, null, 0, 2, '{checkin_overdue}'::text[]),
      ('Lola', 2, 75, 0, 0, '{}'::text[]),
      ('Gus', 1, null, 0, 0, '{}'::text[]),
      ('Dani', 0, 50, 2, 0, '{checkin_to_review}'::text[]),
      ('Abel', 0, 60, 0, 0, '{}'::text[]),
      ('Pau', 0, 60, 0, 0, '{}'::text[]),
      ('pau', 0, 60, 0, 0, '{}'::text[]),
      ('(sin nombre)', 0, 60, 0, 0, '{}'::text[]),
      ('Ana', 0, 80, 0, 0, '{}'::text[]),
      ('Cli A', 0, 100, 0, 0, '{}'::text[]),
      ('Nuria', 0, null, 0, 0, '{}'::text[])
  $$,
  'el panel, por riesgo: inactivos (los de adherencia baja y con check-in sin contestar delante), adherencia baja, check-in sin contestar y el resto, con sus cuentas y sus banderas en su orden'
);

-- Cada columna es la que dice ser
select results_eq(
  $$
    select client_id, full_name, link_started_at, last_activity_at, adherence_computed_at, last_checkin_at
    from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Dani'
  $$,
  $$
    values (
      pg_temp.cid(4), 'Dani', timestamptz '2027-04-01 10:00+00', timestamptz '2027-06-10 09:00+00',
      timestamptz '2027-06-10 12:00+00', timestamptz '2027-06-09 10:00+00'
    )
  $$,
  'el id, el nombre, el inicio del vínculo y las tres fechas de client_activity salen tal cual'
);
select results_eq(
  $$
    select last_activity_at, adherence_computed_at, last_checkin_at, adherence_7d
    from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Fran'
  $$,
  $$ values (null::timestamptz, null::timestamptz, null::timestamptz, null::integer) $$,
  'sin fila de actividad todo sale nulo (no «0 %»)'
);
select results_eq(
  $$
    select link_started_at from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Fran'
  $$,
  $$ values (timestamptz '2027-06-05 12:00+00') $$,
  'y el inicio del vínculo explica los días sin actividad'
);

-- Los límites de cada cuenta
select is(
  (select days_inactive from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Bea'), 3,
  'Bea: la última actividad fue el día 7 y hoy es 10: tres días'
);
select is(
  (select days_inactive from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name is null), 0,
  'una actividad anotada en el futuro no da días negativos'
);
select is(
  (select adherence_7d from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Dani'), 50,
  '49,60 % se redondea a 50 (no se trunca a 49)'
);
select is(
  (select array_to_string(flags, ',') from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Carla'), 'low_adherence',
  '49 % es adherencia baja'
);
select is(
  (select array_to_string(flags, ',') from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Dani'), 'checkin_to_review',
  '50 % no es adherencia baja (el corte es «menor que 50»)'
);

-- Sin hora se usa la de ahora (el cliente de pro-b lleva diez días sin actividad a la hora de verdad)
select pg_temp.act_as('pro_b');
select ok(
  (select days_inactive between 9 and 11 from private.get_dashboard(null, null)),
  'sin hora (nula) se toma la de ahora: diez días sin actividad (no cero ni nulo)'
);
select pg_temp.act_as('pro_a');

-- La zona horaria del cliente decide qué día es «hoy»
select is(
  (select days_inactive from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Iván'), 3,
  'Iván (Madrid, día 10): tres días'
);
select is(
  (select days_inactive from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Hugo'), 4,
  'Hugo (Auckland, ya día 11) con la misma actividad: cuatro días'
);
select is(
  (select days_inactive from private.get_dashboard(null, timestamptz '2027-06-10 21:30+00') where full_name = 'Iván'), 3,
  'a las 23:30 en Madrid sigue siendo el mismo día'
);
select is(
  (select days_inactive from private.get_dashboard(null, timestamptz '2027-06-10 22:30+00') where full_name = 'Iván'), 4,
  'a las 00:30 en Madrid ya es otro día: un día más sin actividad (no el de UTC, que sigue siendo el 10)'
);
select is(
  (select checkins_overdue from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Iván'), 0,
  'un check-in de «hoy» no está sin contestar (Madrid, día 10)'
);
select is(
  (select checkins_overdue from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Hugo'), 1,
  'el mismo check-in, en Auckland, donde ya es el día 11, sí'
);
select is(
  (select checkins_overdue from private.get_dashboard(null, timestamptz '2027-06-11 03:00+00') where full_name = 'Iván'), 1,
  'y en Madrid lo está al día siguiente'
);

-- Los check-ins: solo los abiertos y solo los de este profesional
select is(
  (select checkins_to_review from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Dani'), 2,
  'Dani: dos enviados por revisar (el revisado no cuenta)'
);
select is(
  (select checkins_overdue from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Eva'), 2,
  'Eva: dos pendientes de días pasados (el de hoy no cuenta)'
);
select is(
  (select checkins_to_review + checkins_overdue from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Ana'), 0,
  'Ana: el check-in enviado que era de pro-b no cuenta, ni el revisado de pro-a'
);

-- El umbral: el de quien llama o el que se pida
select results_eq(
  $$
    select coalesce(full_name, '(sin nombre)')::text from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00')
    where 'inactive' = any(flags)
  $$,
  $$ values ('Hugo'), ('Fran'), ('Iván'), ('Bea') $$,
  'umbral de fábrica (3): inactivo es «3 o más días» (Bea, con 3 justos, lo es)'
);
select results_eq(
  $$
    select coalesce(full_name, '(sin nombre)')::text from private.get_dashboard(4, timestamptz '2027-06-10 12:30+00')
    where 'inactive' = any(flags)
  $$,
  $$ values ('Hugo'), ('Fran') $$,
  'con 4 días solo Hugo (4) y Fran (5)'
);
select results_eq(
  $$
    select coalesce(full_name, '(sin nombre)')::text from private.get_dashboard(1, timestamptz '2027-06-10 12:30+00')
    where 'inactive' = any(flags)
  $$,
  $$ values ('Hugo'), ('Carla'), ('Fran'), ('Iván'), ('Bea'), ('Lola'), ('Gus') $$,
  'con 1 día, todos los que no han hecho nada hoy (con Hugo y Carla, de adherencia baja, delante)'
);
select is(
  (select count(*) from private.get_dashboard(30, timestamptz '2027-06-10 12:30+00') where 'inactive' = any(flags)), 0::bigint,
  'con 30 días, ninguno'
);
select pg_temp.act_reset();
update public.professional_profiles set inactivity_threshold_days = 5 where user_id = '11111111-1111-4111-8111-111111111111';
select pg_temp.act_as('pro_a');
select results_eq(
  $$
    select coalesce(full_name, '(sin nombre)')::text from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00')
    where 'inactive' = any(flags)
  $$,
  $$ values ('Fran') $$,
  'sin argumento se usa el umbral guardado del profesional (5): solo Fran'
);
select results_eq(
  $$
    select coalesce(full_name, '(sin nombre)')::text from private.get_dashboard(3, timestamptz '2027-06-10 12:30+00')
    where 'inactive' = any(flags)
  $$,
  $$ values ('Hugo'), ('Fran'), ('Iván'), ('Bea') $$,
  'y el argumento manda sobre el guardado'
);
select pg_temp.act_reset();
update public.professional_profiles set inactivity_threshold_days = 3 where user_id = '11111111-1111-4111-8111-111111111111';

-- La función pública pasa el argumento (con la hora de verdad): el cliente de pro-b lleva diez días sin actividad
select pg_temp.act_as('pro_b');
select is((select array_to_string(flags, ',') from public.get_dashboard()), 'inactive', 'con el umbral de fábrica (3), diez días son inactividad');
select is((select array_to_string(flags, ',') from public.get_dashboard(15)), '', 'con 15 días, no');
select is((select array_to_string(flags, ',') from public.get_dashboard(p_inactive_days => 5)), 'inactive', 'con 5, sí');
select pg_temp.act_reset();
update public.professional_profiles set inactivity_threshold_days = 12 where user_id = '22222222-2222-4222-8222-222222222222';
select pg_temp.act_as('pro_b');
select is((select array_to_string(flags, ',') from public.get_dashboard()), '', 'con el umbral guardado de 12, sin argumento, no');
select is((select array_to_string(flags, ',') from public.get_dashboard(5)), 'inactive', 'y el argumento manda sobre el guardado');

-- Quién sale
select pg_temp.act_reset();
update public.client_links set status = 'ended', ended_at = timestamptz '2027-06-10 10:00+00'
where client_id = pg_temp.cid(2) and professional_id = pg_temp.actor('pro_a');
select pg_temp.act_as('pro_a');
select is(
  (select count(*) from private.get_dashboard(null, timestamptz '2027-06-10 12:30+00') where full_name = 'Bea'), 0::bigint,
  'al terminar el vínculo el cliente sale del panel al instante'
);
select is((select count(*) from public.get_dashboard()), 15::bigint, 'y quedan quince');

-- T8.4: el profesional cambia SU umbral desde la API (columna con GRANT de UPDATE y política de la fila propia) y el panel, que se lee
-- sin argumento, cambia de criterio; el de otro profesional no se toca. Al empezar, pro-b tiene 12 (arriba) y su cliente lleva diez días.
select pg_temp.act_as('pro_b');
select is((select array_to_string(flags, ',') from public.get_dashboard()), '', 'con 12 de umbral, el cliente de diez días no está inactivo');
select lives_ok(
  $$ update public.professional_profiles set inactivity_threshold_days = 5 where user_id = '22222222-2222-4222-8222-222222222222' $$,
  'pro-b cambia su propio umbral a 5'
);
select is(
  (select inactivity_threshold_days from public.professional_profiles where user_id = '22222222-2222-4222-8222-222222222222'),
  5::smallint,
  'queda guardado'
);
select is((select array_to_string(flags, ',') from public.get_dashboard()), 'inactive', 'y el mismo panel, sin argumento, ya lo marca inactivo');
select lives_ok(
  $$ update public.professional_profiles set inactivity_threshold_days = 20 where user_id = '22222222-2222-4222-8222-222222222222' $$,
  'lo sube a 20'
);
select is((select array_to_string(flags, ',') from public.get_dashboard()), '', 'y deja de marcarlo');
select lives_ok(
  $$ update public.professional_profiles set inactivity_threshold_days = 1 where user_id = '11111111-1111-4111-8111-111111111111' $$,
  'pro-b intenta cambiar el umbral de pro-a: la política filtra la fila, sin error'
);
select pg_temp.act_reset();
select is(
  (select inactivity_threshold_days from public.professional_profiles where user_id = '11111111-1111-4111-8111-111111111111'),
  3::smallint,
  'y el de pro-a sigue en 3'
);
select is(
  (select inactivity_threshold_days from public.professional_profiles where user_id = '22222222-2222-4222-8222-222222222222'),
  20::smallint,
  'y el de pro-b, en 20'
);

select * from finish();
rollback;
