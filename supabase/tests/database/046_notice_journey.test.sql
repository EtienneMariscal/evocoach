-- T8.12 (ADR 0081): el recorrido completo de los avisos, de lo que ocurre a lo que le llega a cada móvil, con el panel del profesional al lado.
--
-- Cada pieza tiene su prueba (022 publicar, 034 el job de check-ins, 039 el panel, 042 los dispositivos, 043 la cola, 044 el job de
-- inactividad, 045 las preferencias); esta las encadena como en la vida real, para que un cambio en una no rompa en silencio lo que otra da
-- por hecho: quien encola escribe lo que la cola reclama, la preferencia que guarda la persona es la que mira el envío, el aviso de
-- inactividad y el panel hablan del mismo cliente, y a un móvil solo le llega lo de quien tiene la sesión abierta en él.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b (pro-b y cli-b son el control).
-- El calendario va RESPECTO A HOY, porque publicar, responder y registrar un dispositivo usan el reloj de verdad (`now()`):
--   hace 4 días empieza el vínculo · hace 3 toca el check-in · hace 1 cli-a lleva 3 días sin registrar nada · hoy responde y recibe un plan.
begin;

\ir support/harness.psql

select plan(53);

select pg_temp.setup_actors();
delete from public.notifications;
delete from public.push_tokens;
delete from public.notification_preferences;
delete from net.http_request_queue;
-- El par dado de alta en la semilla (pro-e ↔ cli-e) no interviene.
update public.client_links set status = 'ended', ended_at = now()
where status = 'active' and client_id not in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'));

update public.profiles set timezone = 'Europe/Madrid'
where id in (pg_temp.actor('pro_a'), pg_temp.actor('pro_b'), pg_temp.actor('cli_a'), pg_temp.actor('cli_b'));

-- Una hora de Madrid de dentro de `p_days` días (negativos: hace).
create function pg_temp.at(p_days integer, p_time time) returns timestamptz language sql stable as $f$
  select ((now() at time zone 'Europe/Madrid')::date + p_days + p_time) at time zone 'Europe/Madrid'
$f$;

-- El inicio de un vínculo no se puede cambiar: el trigger se apaga solo para situarlo en el calendario.
alter table public.client_links disable trigger client_links_protect;
update public.client_links set started_at = pg_temp.at(-4, '12:00') where status = 'active';
alter table public.client_links enable trigger client_links_protect;

insert into public.checkin_templates (id, professional_id, name)
values ('c8000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), 'Semanal');
insert into public.checkin_questions (id, template_id, position, type, label, required, config)
values ('c9000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000001', 0, 'scale', '¿Cómo te sientes?', true, '{}');

insert into public.exercises (id, owner_id, name, source, source_ref)
values ('e0000000-0000-4000-8000-000000000001', null, 'Sentadilla de prueba', 'seed', 'T812');
insert into public.plans (id, professional_id, client_id, kind, name)
values ('10000000-0000-4000-8000-000000000001', pg_temp.actor('pro_a'), pg_temp.actor('cli_a'), 'routine', 'Rutina de cli-a');
insert into public.plan_days (id, plan_id, position, name)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 0, 'A');
insert into public.routine_exercises (id, plan_day_id, position, exercise_id, sets, reps_min, reps_max)
values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 0, 'e0000000-0000-4000-8000-000000000001', 3, 8, 10);

-- Los secretos que lee el job para llamar a la función.
select vault.create_secret('http://kong:8000', 'project_url');
select vault.create_secret('secreto-de-prueba', 'send_push_secret');

-- El token de cada móvil, por su nombre.
create function pg_temp.token(p_device text) returns text language sql immutable as $f$
  select 'ExponentPushToken[' || p_device || ']'
$f$;

-- Los envíos hechos: qué aviso fue a qué móvil y con qué ticket.
create table pg_temp.deliveries (ticket_id uuid, notification_id uuid, device text);
grant select, insert on table pg_temp.deliveries to public;

-- Una pasada de `send-push` en ese instante, como la hace la función (service_role): reclama, «envía» y anota. `p_gone` es un móvil que Expo ya no
-- conoce. Devuelve lo que ha salido, «tipo>móvil», o '' si nada.
create function pg_temp.send_pass(p_now timestamptz, p_gone text default null) returns text language plpgsql as $f$
declare
  r record;
  v_device text;
  v_ticket uuid;
  v_results jsonb := '[]';
  v_out text[] := '{}';
begin
  perform pg_temp.act_as('service_role');
  for r in select * from private.claim_push_messages(50, p_now) loop
    v_device := substring(r.expo_token from '\[(.*)\]');
    v_ticket := case when v_device is distinct from p_gone then gen_random_uuid() end;
    insert into pg_temp.deliveries values (v_ticket, r.notification_id, v_device);
    v_results := v_results || jsonb_build_object(
      'notification_id', r.notification_id, 'token_id', r.token_id, 'ok', v_ticket is not null, 'ticket_id', v_ticket,
      'error', case when v_ticket is null then 'DeviceNotRegistered' end
    );
    v_out := v_out || (r.kind::text || '>' || v_device);
  end loop;
  perform private.record_push_results(v_results, p_now);
  perform pg_temp.act_reset();
  return (select coalesce(string_agg(x, ', ' order by x), '') from unnest(v_out) x);
end $f$;

-- Los recibos que toca pedir en ese instante; `p_gone` responde que ya no está. Devuelve los móviles comprobados.
create function pg_temp.receipt_pass(p_now timestamptz, p_gone text default null) returns text language plpgsql as $f$
declare
  v_receipts jsonb;
  v_out text;
begin
  perform pg_temp.act_as('service_role');
  select
    coalesce(jsonb_agg(jsonb_build_object('ticket_id', d.ticket_id, 'error', case when d.device = p_gone then 'DeviceNotRegistered' end)), '[]'),
    coalesce(string_agg(d.device, ', ' order by d.device), '')
  into v_receipts, v_out
  from private.claim_push_receipts(1000, p_now) c join pg_temp.deliveries d using (ticket_id);
  perform private.record_push_receipts(v_receipts, p_now);
  perform pg_temp.act_reset();
  return v_out;
end $f$;

-- Lo que enseña el panel de un profesional sobre sus clientes en ese instante: «nombre:días sin actividad:banderas».
create function pg_temp.panel(p_pro text, p_now timestamptz) returns text language plpgsql as $f$
declare v_out text;
begin
  perform pg_temp.act_as(p_pro);
  select string_agg(full_name || ':' || days_inactive || ':' || array_to_string(flags, '+'), ', ' order by full_name) into v_out
  from private.get_dashboard(null, p_now);
  perform pg_temp.act_reset();
  return v_out;
end $f$;

-- Los avisos de una persona, «tipo:estado», del más antiguo al más nuevo.
create function pg_temp.notices(p_actor text) returns text language sql stable as $f$
  select coalesce(string_agg(kind::text || ':' || status::text, ', ' order by scheduled_for, dedupe_key), '')
  from public.notifications where user_id = pg_temp.actor(p_actor)
$f$;

grant execute on function
  pg_temp.at(integer, time), pg_temp.token(text), pg_temp.send_pass(timestamptz, text), pg_temp.receipt_pass(timestamptz, text),
  pg_temp.panel(text, timestamptz), pg_temp.notices(text)
to public;

-- 1. Cada uno activa los avisos en su móvil y elige sus preferencias ------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.register_push_token(pg_temp.token('movil-de-cli-a'), 'android') $$, 'cli-a activa los avisos en su móvil');
select lives_ok($$ select public.register_push_token(pg_temp.token('tableta-de-cli-a'), 'android') $$, 'y en su tableta');
select lives_ok(
  $$ insert into public.notification_preferences (user_id, kind, enabled, quiet_start, quiet_end)
     values (pg_temp.actor('cli_a'), 'checkin_due', true, '22:00', '09:00') $$,
  'cli-a no quiere avisos de check-in antes de las 09:00'
);
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.register_push_token(pg_temp.token('movil-de-pro-a'), 'android') $$, 'pro-a activa los avisos');
select pg_temp.act_as('pro_b');
select lives_ok($$ select public.register_push_token(pg_temp.token('movil-de-pro-b'), 'android') $$, 'pro-b también');
select lives_ok(
  $$ insert into public.notification_preferences (user_id, kind, enabled) values (pg_temp.actor('pro_b'), 'client_inactive', false) $$,
  'pero no quiere saber de los clientes inactivos'
);

-- 2. Hace tres días: toca el check-in ----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.assign_checkin_template(
       pg_temp.actor('cli_a'), 'c8000000-0000-4000-8000-000000000001', extract(isodow from pg_temp.at(-3, '12:00') at time zone 'Europe/Madrid')::smallint
     ) $$,
  'pro-a asigna el cuestionario a cli-a para ese día de la semana'
);
select pg_temp.act_reset();
select is((select created from private.create_due_checkins(pg_temp.at(-3, '08:00'))), 1, 'a las 08:00 el job crea el check-in');
select is(pg_temp.notices('cli_a'), 'checkin_due:queued', 'y deja su aviso en la cola');
select is(private.invoke_send_push(pg_temp.at(-3, '08:59')), false, 'en las horas silenciosas de cli-a el job del envío ni llama a la función');
select is(pg_temp.send_pass(pg_temp.at(-3, '08:59')), '', 'y, si la llamara, no saldría nada');
select is(private.invoke_send_push(pg_temp.at(-3, '09:00')), true, 'a las 09:00 sí la llama');
select is(
  pg_temp.send_pass(pg_temp.at(-3, '09:00')), 'checkin_due>movil-de-cli-a, checkin_due>tableta-de-cli-a', 'y el aviso llega a los dos dispositivos de cli-a'
);
select is(pg_temp.notices('cli_a'), 'checkin_due:sent', 'el aviso queda enviado');
select is(pg_temp.send_pass(pg_temp.at(-3, '09:01')), '', 'y no se repite');
select is(private.invoke_send_push(pg_temp.at(-3, '09:14')), false, 'hasta los 15 minutos no hay nada más que hacer');
select is(private.invoke_send_push(pg_temp.at(-3, '09:15')), true, 'a los 15 minutos el job vuelve a llamar, por los recibos');
select is(pg_temp.receipt_pass(pg_temp.at(-3, '09:15')), 'movil-de-cli-a, tableta-de-cli-a', 'que son los de esos dos envíos');
select is(private.invoke_send_push(pg_temp.at(-3, '09:16')), false, 'y con ellos anotados, se acabó');

-- 3. cli-a no hace nada: el panel y el aviso de inactividad cuentan lo mismo ---------------------------------------------------------------------
select is(pg_temp.panel('pro_a', pg_temp.at(-2, '09:00')), 'Cli A:2:checkin_overdue', 'a los dos días el panel enseña el check-in sin contestar');
select is(private.enqueue_inactivity_alerts(pg_temp.at(-2, '09:00')), 0, 'y todavía no se avisa a nadie por inactividad');
select is(pg_temp.panel('pro_a', pg_temp.at(-1, '09:00')), 'Cli A:3:inactive+checkin_overdue', 'a los tres días el panel lo da por inactivo');
select is(private.enqueue_inactivity_alerts(pg_temp.at(-1, '09:00')), 2, 'y el job encola un aviso para cada profesional');
select is(pg_temp.send_pass(pg_temp.at(-1, '09:00')), 'client_inactive>movil-de-pro-a', 'solo sale el de pro-a, y solo a su móvil');
select is(pg_temp.notices('pro_b'), 'client_inactive:cancelled', 'el de pro-b se cancela: lo tiene desactivado');
select is(pg_temp.receipt_pass(pg_temp.at(-1, '09:15')), 'movil-de-pro-a', 'y a los 15 minutos se mira el recibo del que salió');
select is(pg_temp.panel('pro_b', pg_temp.at(-1, '09:00')), 'Cli B:3:inactive', 'aunque su panel sí se lo enseña');

-- Al pulsarlo, la app lee el aviso por su id (lo único que viaja en el push) y abre la ficha de ese cliente.
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select n.kind::text, (n.payload ->> 'client_id')::uuid
     from pg_temp.deliveries d join public.notifications n on n.id = d.notification_id where d.device = 'movil-de-pro-a' $$,
  $$ select 'client_inactive', client_id from public.client_links $$,
  'pro-a lee su aviso y es de su único cliente'
);
select pg_temp.act_as('pro_b');
select is(
  (select count(*) from pg_temp.deliveries d join public.notifications n on n.id = d.notification_id), 0::bigint,
  'pro-b no puede leer ninguno de los avisos enviados, aunque sepa su id'
);

-- 4. Hoy: cli-a responde y pro-a lo revisa -----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ select public.submit_checkin(
       (select (n.payload ->> 'checkin_id')::uuid from public.notifications n where n.kind = 'checkin_due'),
       '[{"question_id": "c9000000-0000-4000-8000-000000000001", "value": 7}]'
     ) $$,
  'cli-a responde el check-in de su aviso'
);
select is(pg_temp.panel('pro_a', now()), 'Cli A:0:checkin_to_review', 'en el panel deja de estar inactivo y tiene un check-in por revisar');
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ select public.review_checkin((select id from public.checkins where status = 'submitted'), 'Bien') $$, 'pro-a lo revisa'
);
select is(pg_temp.panel('pro_a', now()), 'Cli A:0:', 'y el panel se queda sin nada pendiente');
select is(private.enqueue_inactivity_alerts(pg_temp.at(1, '10:00')), 1, 'mañana el job solo encola un aviso');
select is(pg_temp.notices('pro_a'), 'client_inactive:sent', 'que no es de cli-a: pro-a no recibe más');

-- 5. pro-a publica un plan; uno de los dispositivos ya no existe ---------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000001') $$, 'pro-a publica la rutina');
select is(
  pg_temp.send_pass(now(), p_gone => 'tableta-de-cli-a'), 'plan_published>movil-de-cli-a, plan_published>tableta-de-cli-a',
  'el aviso va a los dos dispositivos de cli-a'
);
select is(pg_temp.notices('cli_a'), 'checkin_due:sent, plan_published:sent', 'queda enviado aunque Expo ya no conozca la tableta');
select pg_temp.act_as('cli_a');
select is(
  (select p.name from pg_temp.deliveries d join public.notifications n on n.id = d.notification_id
   join public.plans p on p.id = (n.payload ->> 'plan_id')::uuid where d.device = 'movil-de-cli-a'),
  'Rutina de cli-a', 'al pulsarlo, cli-a llega a un plan que puede leer'
);
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000001') $$, 'pro-a publica los cambios');
select pg_temp.act_reset();
select is(pg_temp.send_pass(now()), 'plan_published>movil-de-cli-a', 'la versión nueva solo va al móvil: a la tableta no se le vuelve a enviar');

-- 6. cli-a cierra la sesión y presta el móvil a cli-b ------------------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select lives_ok(
  $$ update public.push_tokens set revoked_at = now() where expo_token = pg_temp.token('movil-de-cli-a') $$, 'cli-a cierra la sesión: se revoca el token'
);
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.publish_plan('10000000-0000-4000-8000-000000000001') $$, 'pro-a publica otra vez');
select pg_temp.act_reset();
select is(private.invoke_send_push(), false, 'sin ningún dispositivo de cli-a el job no llama a la función');
select is(pg_temp.send_pass(now()), '', 'y no sale nada');
select pg_temp.act_as('cli_b');
select lives_ok($$ select public.register_push_token(pg_temp.token('movil-de-cli-a'), 'android') $$, 'cli-b entra en ese mismo móvil y activa los avisos');
select pg_temp.act_reset();
select is(pg_temp.send_pass(now()), '', 'el aviso pendiente de cli-a no le llega a cli-b');
select pg_temp.act_as('cli_a');
select lives_ok($$ select public.register_push_token(pg_temp.token('movil-nuevo-de-cli-a'), 'android') $$, 'cli-a entra en un móvil nuevo');
select pg_temp.act_reset();
select is(pg_temp.send_pass(now()), 'plan_published>movil-nuevo-de-cli-a', 'y el aviso que esperaba le llega ahí');
-- `now()` no avanza dentro de la transacción: el recibo se pide como si hubieran pasado 20 minutos.
select is(
  pg_temp.receipt_pass(now() + interval '20 minutes', p_gone => 'movil-nuevo-de-cli-a'), 'movil-nuevo-de-cli-a',
  'el recibo dice que ese móvil tampoco está ya (los del móvil prestado se fueron con su registro)'
);
select is(
  (select string_agg(substring(expo_token from '\[(.*)\]'), ', ' order by expo_token) from public.push_tokens
   where user_id = pg_temp.actor('cli_a') and revoked_at is null and invalidated_at is null),
  null, 'y cli-a se queda sin dispositivos hasta que vuelva a registrarse'
);

-- 7. Lo que nunca puede pasar --------------------------------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(distinct k, ', ' order by k), '') from public.notifications n, jsonb_object_keys(n.payload) k),
  'checkin_id, client_id, plan_id', 'ningún aviso lleva más que identificadores'
);
select is(
  (select count(*) from pg_temp.deliveries d join public.notifications n on n.id = d.notification_id
   where d.device not like '%de-' || case n.user_id when pg_temp.actor('cli_a') then 'cli-a' when pg_temp.actor('pro_a') then 'pro-a' else 'nadie' end),
  0::bigint, 'y ningún envío ha ido a un móvil de otra persona'
);

select * from finish();
rollback;
