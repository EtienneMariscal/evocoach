-- T9.11: borrar una cuenta no deja ninguna fila en ninguna tabla, y la copia de los datos dice lo mismo que la base (ADR 0084, 0091 y 0093).
--
-- Se compara la base ENTERA (también `auth`, `storage`, `private`…) antes de que existan dos cuentas y después de borrarlas: tiene que quedar idéntica. Y mientras
-- queda una de las dos, se busca a la otra en cualquier columna de cualquier tabla, por su id, su correo o su nombre. Una tabla nueva entra sola: si nadie la
-- siembra en support/pair_data.psql, falla la prueba 1.
--
-- Actores y fixture común: support/harness.psql (T1.14). pro-b ↔ cli-b son el control. Todo se deshace al final.
begin;
-- Los jobs de `pg_cron` escriben en la base local mientras esto corre: así no se ven.
set transaction isolation level repeatable read;

\ir support/harness.psql
\ir support/pair_data.psql

select plan(17);

select pg_temp.setup_actors();
select set_config('storage.allow_delete_query', 'true', true);
select pg_temp.seed_pair(2, pg_temp.actor('pro_b'), pg_temp.actor('cli_b'));

create function pg_temp.all_tables() returns setof regclass language sql as $f$
  select c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname <> 'information_schema' and n.nspname !~ '^pg_'
$f$;
-- El contenido de cada tabla, resumido.
create function pg_temp.fingerprint() returns table (tab text, print text) language plpgsql as $f$
declare v_table regclass;
begin
  for v_table in select * from pg_temp.all_tables() loop
    tab := v_table::text;
    execute format('select coalesce(md5(string_agg(t::text, E''\n'' order by t::text)), ''vacía'') from %s t', v_table) into print;
    return next;
  end loop;
end
$f$;
-- En qué tablas sale alguno de esos textos, y en cuántas filas.
create function pg_temp.traces(variadic p_texts text[]) returns text language plpgsql as $f$
declare
  v_table regclass;
  v_rows bigint;
  v_found text[] := '{}';
begin
  for v_table in select * from pg_temp.all_tables() loop
    execute format('select count(*) from %s t where t::text ilike any (select ''%%'' || x || ''%%'' from unnest($1) x)', v_table) into v_rows using p_texts;
    if v_rows > 0 then
      v_found := v_found || (v_table::text || ' ' || v_rows);
    end if;
  end loop;
  return coalesce((select string_agg(x, ', ' order by x) from unnest(v_found) x), '');
end
$f$;

-- La base sin ellas, con un aviso para todos que las dos leerán.
select private.announce('Un aviso', 'Para todas las cuentas.');
select private.purge_expired_data();
create temp table before as select * from pg_temp.fingerprint();
create function pg_temp.changed() returns text language sql as $f$
  select coalesce(string_agg(tab, ', ' order by tab), '') from pg_temp.fingerprint() f join before b using (tab) where f.print <> b.print
$f$;

-- 1. Una profesional y su clienta, con datos en todas las tablas ------------------------------------------------------------------------------------------
create function pg_temp.ana() returns uuid language sql immutable as $f$ select 'e1000000-0000-4000-8000-0000000000a1'::uuid $f$;
create function pg_temp.pau() returns uuid language sql immutable as $f$ select 'e1000000-0000-4000-8000-0000000000b1'::uuid $f$;
grant execute on function pg_temp.ana(), pg_temp.pau() to public;
create function pg_temp.traces_of_ana() returns text language sql as $f$ select pg_temp.traces(pg_temp.ana()::text, replace(pg_temp.ana()::text, '-', ''), 'Ana Huella') $f$;
create function pg_temp.traces_of_pau() returns text language sql as $f$ select pg_temp.traces(pg_temp.pau()::text, replace(pg_temp.pau()::text, '-', ''), 'Pau Huella') $f$;

select pg_temp.new_user(pg_temp.ana());
select pg_temp.new_user(pg_temp.pau());
update public.profiles set role = 'client', full_name = 'Ana Huella' where id = pg_temp.ana();
update public.profiles set role = 'professional', full_name = 'Pau Huella' where id = pg_temp.pau();
insert into public.professional_profiles (user_id, specialties, business_name) values (pg_temp.pau(), array['nutrition']::public.specialty[], 'Consulta Pau Huella');
insert into public.client_profiles (user_id, goal_text) values (pg_temp.ana(), 'El objetivo de Ana Huella');
select pg_temp.give_health_consent(pg_temp.ana());
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('e2000000-0000-4000-8000-000000000001', pg_temp.pau(), 'HVEA2345', 'redeemed', pg_temp.ana(), now());
insert into public.client_links (id, professional_id, client_id, status, invitation_id, started_at)
values ('e3000000-0000-4000-8000-000000000001', pg_temp.pau(), pg_temp.ana(), 'active', 'e2000000-0000-4000-8000-000000000001', now());
select pg_temp.seed_pair(1, pg_temp.pau(), pg_temp.ana());
update public.client_links set checkin_template_id = pg_temp.id('a8', 1), checkin_weekday = 1 where client_id = pg_temp.ana();
insert into private.push_deliveries (ticket_id, notification_id, token_id)
select 'e4000000-0000-4000-8000-000000000001', n.id, t.id from public.notifications n join public.push_tokens t using (user_id) where n.user_id = pg_temp.ana();
select pg_temp.act_as(pg_temp.pau()::text);
select public.log_client_access(pg_temp.ana(), 'view_client');
select public.review_checkin(pg_temp.id('aa', 1), 'Muy bien, Ana Huella. Firmado: Pau Huella');
select pg_temp.act_as(pg_temp.ana()::text);
select id from public.request_data_export();
select pg_temp.act_reset();
-- Y lo que Auth anotó cuando entró.
insert into auth.audit_log_entries (id, payload, created_at, ip_address)
values (gen_random_uuid(), json_build_object('action', 'login', 'actor_id', pg_temp.ana(), 'actor_username', 'ana'), now(), '');
-- Sus archivos: una foto, otra que se quedó sin fila y las copias de cada una.
insert into storage.objects (bucket_id, name, owner_id) values
  ('progress-photos', pg_temp.ana() || '/' || pg_temp.id('c0', 1) || '.jpg', pg_temp.ana()), ('progress-photos', pg_temp.ana() || '/' || pg_temp.id('c0', 9) || '.jpg', pg_temp.ana()),
  ('exports', pg_temp.ana() || '/' || (select id from public.data_exports where user_id = pg_temp.ana()) || '.zip', null), ('exports', pg_temp.pau() || '/' || pg_temp.id('d0', 1) || '.zip', null);

-- Si falla: siembra la tabla nueva en support/pair_data.psql. Sin datos suyos, lo de abajo no probaría nada de ella.
select is(
  (select string_agg(c.relname, ', ' order by c.relname) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.oid::regclass::text not in (select unnest(string_to_array(pg_temp.changed(), ', ')))),
  'app_config', 'cada tabla de public tiene algo suyo, menos la configuración'
);
select is(
  (select count(*) from unnest(array['auth.users', 'storage.objects', 'private.rate_limits', 'private.push_deliveries', 'private.content_reports', 'private.announcement_reads']) x where x = any (string_to_array(pg_temp.changed(), ', '))),
  6::bigint, 'y también las internas'
);

-- 2. La copia dice lo mismo que la base ----------------------------------------------------------------------------------------------------------------------
-- Las tablas donde sale el id de la persona en un número de filas distinto del que lleva su copia. Lo que aparezca aquí tiene que tener un motivo.
create temp table copies (who text primary key, data jsonb);
grant all on copies to public;
select pg_temp.act_as(pg_temp.ana()::text);
insert into copies values ('ana', public.export_my_data());
select pg_temp.act_as(pg_temp.pau()::text);
insert into copies values ('pau', public.export_my_data());
select pg_temp.act_reset();
create function pg_temp.not_in_copy(p_who text, p_id uuid) returns text language plpgsql as $f$
declare
  v_table record;
  v_rows bigint;
  v_copied integer;
  v_found text[] := '{}';
begin
  for v_table in select c.oid::regclass as tab, c.relname::text as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 2 loop
    execute format('select count(*) from %s t where t::text like $1', v_table.tab) into v_rows using '%' || p_id || '%';
    select coalesce(jsonb_array_length(c.data -> 'tables' -> v_table.name), 0) into v_copied from copies c where c.who = p_who;
    if v_rows > 0 and v_rows <> v_copied then
      v_found := v_found || format('%s %s de %s', v_table.name, v_copied, v_rows);
    end if;
  end loop;
  return array_to_string(v_found, ', ');
end
$f$;
select is(
  pg_temp.not_in_copy('ana', pg_temp.ana()), 'invitations 0 de 1, notifications 1 de 2, plans 2 de 3',
  'a la clienta solo le falta lo que es de su profesional: la invitación, un aviso sobre ella y un borrador que no ha visto'
);
select is(
  pg_temp.not_in_copy('pau', pg_temp.pau()), 'access_logs 0 de 2, checkin_answers 0 de 1, checkins 0 de 1, plans 1 de 4',
  'a la profesional, lo que es de su clienta: lo que ha visto de ella, sus respuestas y sus planes'
);

-- 3. Se van las dos ---------------------------------------------------------------------------------------------------------------------------------------------
-- El borrado entero, como lo hace `delete-account`: la persona lo pide, vence el plazo, se vacían sus archivos y se borra su usuario.
create temp table listed (bucket_id text, name text);
grant all on listed to public;
create function pg_temp.leave(p_user uuid) returns text language plpgsql as $f$
declare
  v_claimed uuid;
  v_objects integer;
begin
  truncate listed;
  perform pg_temp.act_as(p_user::text);
  perform public.request_account_deletion();
  perform pg_temp.act_reset();
  update public.deletion_requests set requested_at = now() - interval '15 days', execute_after = now() - interval '1 day' where user_id = p_user and cancelled_at is null;
  perform pg_temp.act_as('service_role');
  select user_id into v_claimed from public.claim_due_deletions();
  insert into listed select * from public.account_storage_objects(v_claimed);
  perform pg_temp.act_reset();
  delete from storage.objects o using listed l where o.bucket_id = l.bucket_id and o.name = l.name;
  get diagnostics v_objects = row_count;
  delete from auth.users where id = v_claimed;
  -- Lo que Auth anota al borrarlo.
  insert into auth.audit_log_entries (id, payload, created_at, ip_address)
  values (gen_random_uuid(), json_build_object('action', 'user_deleted', 'actor_id', '00000000-0000-0000-0000-000000000000', 'traits', json_build_object('user_id', v_claimed)), now(), '');
  return (v_claimed = p_user) || ' ' || v_objects;
end
$f$;
savepoint both_here;

select is(pg_temp.leave(pg_temp.ana()), 'true 3', 'se va la clienta, con sus tres archivos');
select is(pg_temp.traces_of_ana(), 'auth.audit_log_entries 2, notifications 1', 'de ella solo quedan el registro de Auth y el aviso que habla de ella en la cuenta de su profesional');
select private.purge_expired_data();
select is(pg_temp.traces_of_ana(), '', 'que se borran en la pasada diaria: ya no sale en ninguna columna de ninguna tabla');
select is(pg_temp.leave(pg_temp.pau()), 'true 1', 'se va la profesional');
select private.purge_expired_data();
select is(pg_temp.changed(), '', 'y la base queda idéntica a como estaba antes de las dos');

rollback to savepoint both_here;
select is(pg_temp.leave(pg_temp.pau()), 'true 1', 'al revés: se va antes la profesional');
select is(
  pg_temp.traces(pg_temp.pau()::text, replace(pg_temp.pau()::text, '-', '')), 'auth.audit_log_entries 1, checkin_answers 1, checkins 1', 'su id, ya sin nadie detrás, queda además en el check-in que revisó'
);
select is(pg_temp.leave(pg_temp.ana()), 'true 3', 'y después la clienta');
select private.purge_expired_data();
select is(pg_temp.changed(), '', 'y la base queda igual de idéntica');

-- 4. Con un profesional anterior, que se queda ----------------------------------------------------------------------------------------------------------------
rollback to savepoint both_here;
insert into public.invitations (id, professional_id, code, status, redeemed_by, redeemed_at)
values ('e2000000-0000-4000-8000-000000000002', pg_temp.actor('pro_b'), 'HVEA6789', 'redeemed', pg_temp.ana(), now() - interval '1 year');
insert into public.client_links (id, professional_id, client_id, status, invitation_id, started_at, ended_at, ended_by)
values ('e3000000-0000-4000-8000-000000000002', pg_temp.actor('pro_b'), pg_temp.ana(), 'ended', 'e2000000-0000-4000-8000-000000000002', now() - interval '1 year', now() - interval '6 months', pg_temp.ana());
insert into public.access_logs (actor_id, subject_id, action, at) values (pg_temp.actor('pro_b'), pg_temp.ana(), 'view_client', now() - interval '7 months');
insert into public.notifications (user_id, kind, payload, dedupe_key)
values (pg_temp.actor('pro_b'), 'client_inactive', jsonb_build_object('client_id', pg_temp.ana()), 'client_inactive:' || pg_temp.ana() || ':2026-06-01');
select is(pg_temp.leave(pg_temp.ana()), 'true 3', 'una clienta que tuvo otro profesional');
select private.purge_expired_data();
select is(pg_temp.traces_of_ana(), '', 'tampoco deja rastro en la cuenta del anterior');
select is(pg_temp.leave(pg_temp.pau()), 'true 1', 'se va también la suya');
select private.purge_expired_data();
select is(pg_temp.changed(), 'invitations', 'y al anterior solo le queda su invitación gastada, sin decir de quién');

select * from finish();
rollback;
