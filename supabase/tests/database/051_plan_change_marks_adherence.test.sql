-- Migración 039: publicar o archivar un plan deja pendiente de recalcular la adherencia del cliente (hallazgo del 2026-12-25).
--
-- Actores: support/harness.psql. Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Las publicaciones y los archivados van por las RPC, como en la app.
begin;

\ir support/harness.psql

select plan(24);

select pg_temp.setup_actors();

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated;
create function pg_temp.fx(p_key text) returns uuid language sql as $f$ select v from fx where k = p_key $f$;

-- Los planes que ya trajera la semilla no pintan nada aquí.
delete from public.plans where client_id in (pg_temp.actor('cli_a'), pg_temp.actor('cli_b'));

insert into public.foods (id, owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g)
values ('f0000000-0000-4000-8000-000000000051', pg_temp.actor('pro_a'), 'Alimento de prueba', 100, 10, 10, 1);

-- Una dieta en borrador de pro-a con un día y las comidas que se pidan, la primera con un alimento (para poder publicarla).
create function pg_temp.draft_diet(p_key text, p_client uuid, p_meals integer) returns void
language plpgsql as $f$
declare
  v_plan uuid := gen_random_uuid();
  v_day uuid := gen_random_uuid();
  v_meal uuid;
begin
  insert into public.plans (id, professional_id, client_id, kind, name) values (v_plan, pg_temp.actor('pro_a'), p_client, 'diet', p_key);
  insert into public.plan_days (id, plan_id, position) values (v_day, v_plan, 0);
  for i in 1..p_meals loop
    v_meal := gen_random_uuid();
    insert into public.diet_meals (id, plan_day_id, position, meal_type) values (v_meal, v_day, i, 'lunch');
    insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (v_meal, 0, 'f0000000-0000-4000-8000-000000000051', 100);
  end loop;
  insert into fx values (p_key, v_plan);
end;
$f$;

-- Deja las filas de los dos clientes calculadas y con una actividad conocida: lo que se mira es si vuelven a quedar pendientes.
create function pg_temp.settle() returns void
language sql as $f$
  insert into public.client_activity (client_id, last_activity_at, adherence_7d, adherence_computed_at)
  select c, timestamptz '2026-03-01 08:00+00', 50, timestamptz '2026-03-09 10:00+00'
  from unnest(array[pg_temp.actor('cli_a'), pg_temp.actor('cli_b')]) c
  on conflict (client_id) do update
  set last_activity_at = excluded.last_activity_at, adherence_7d = excluded.adherence_7d, adherence_computed_at = excluded.adherence_computed_at
$f$;
create function pg_temp.pending(p_client text) returns boolean
language sql as $f$ select adherence_computed_at is null from public.client_activity where client_id = pg_temp.actor(p_client) $f$;

-- 1. Estructura --------------------------------------------------------------------------------------------------------------------
select has_trigger('public', 'plans', 'plans_mark_adherence_stale', 'plans tiene el trigger');
select is(
  (select prosecdef from pg_proc where oid = 'private.mark_adherence_stale()'::regprocedure), true,
  'es SECURITY DEFINER: el profesional no puede escribir client_activity'
);
select is(
  (select proconfig from pg_proc where oid = 'private.mark_adherence_stale()'::regprocedure), array['search_path=""'],
  'con search_path vacío'
);
select is(
  (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, 'private.mark_adherence_stale()', 'execute')),
  0::bigint, 'ningún rol de la API la ejecuta'
);

-- 2. Lo que deja pendiente ---------------------------------------------------------------------------------------------------------
select pg_temp.draft_diet('una', pg_temp.actor('cli_a'), 1);
select pg_temp.draft_diet('dos', pg_temp.actor('cli_a'), 2);

select pg_temp.settle();
select pg_temp.act_as('pro_a');
select lives_ok($$select public.publish_plan((select v from fx where k = 'una'))$$, 'pro-a publica un borrador');
select pg_temp.act_reset();
select ok(pg_temp.pending('cli_a'), 'publicar deja pendiente la adherencia de su cliente');
select ok(not pg_temp.pending('cli_b'), 'y no la de otro cliente');
select is(
  (select last_activity_at from public.client_activity where client_id = pg_temp.actor('cli_a')),
  timestamptz '2026-03-01 08:00+00', 'publicar no cuenta como actividad del cliente'
);

select pg_temp.settle();
select pg_temp.act_as('pro_a');
select lives_ok($$select public.publish_plan((select v from fx where k = 'una'))$$, 'pro-a publica los cambios del plan activo');
select pg_temp.act_reset();
select ok(pg_temp.pending('cli_a'), 'publicar los cambios (otra versión) también la deja pendiente');

select pg_temp.settle();
select pg_temp.act_as('pro_a');
select lives_ok(
  $$update public.plans set starts_on = date '2026-03-05' where id = (select v from fx where k = 'una')$$, 'pro-a cambia la fecha de inicio'
);
select pg_temp.act_reset();
select ok(pg_temp.pending('cli_a'), 'cambiar la fecha de inicio la deja pendiente');

select pg_temp.settle();
select pg_temp.act_as('pro_a');
select lives_ok($$select public.archive_plan((select v from fx where k = 'una'))$$, 'pro-a archiva el plan activo');
select pg_temp.act_reset();
select ok(pg_temp.pending('cli_a'), 'archivar la deja pendiente');

-- 3. Lo que no la toca -------------------------------------------------------------------------------------------------------------
select pg_temp.settle();
select pg_temp.act_as('pro_a');
update public.plans set name = 'Otro nombre', kcal_target = 2000 where id = (select v from fx where k = 'dos');
select pg_temp.act_reset();
select is((select name from public.plans where id = pg_temp.fx('dos')), 'Otro nombre', 'pro-a cambia el nombre y el objetivo');
select ok(not pg_temp.pending('cli_a'), 'el nombre y los objetivos no cuentan para la adherencia');

select pg_temp.draft_diet('plantilla', null, 1);
update public.plans set starts_on = null, version = version + 1 where id = pg_temp.fx('plantilla');
select ok(not pg_temp.pending('cli_a') and not pg_temp.pending('cli_b'), 'una plantilla no es de nadie: no deja pendiente a ningún cliente');

-- Sin fila no se crea: el job ya trata la que falta como pendiente.
delete from public.client_activity where client_id = pg_temp.actor('cli_a');
select pg_temp.act_as('pro_a');
select lives_ok($$select public.publish_plan((select v from fx where k = 'dos'))$$, 'se publica a un cliente que aún no tiene fila');
select pg_temp.act_reset();
select is(
  (select count(*) from public.client_activity where client_id = pg_temp.actor('cli_a')), 0::bigint, 'y no se crea ninguna'
);

-- 4. El recorrido del hallazgo: el Panel se pone al día en la pasada siguiente del job, sin esperar a la medianoche del cliente -----
delete from public.plans where client_id = pg_temp.actor('cli_a');
delete from public.client_activity;
update public.client_links
set status = 'ended', ended_at = now(), ended_by = professional_id
where status = 'active' and client_id <> pg_temp.actor('cli_a');
update public.profiles set timezone = 'UTC' where id = pg_temp.actor('cli_a');
select pg_temp.draft_diet('corta', pg_temp.actor('cli_a'), 1);
update public.plans set status = 'active', published_at = timestamptz '2026-02-01 12:00+00' where id = pg_temp.fx('corta');
insert into public.meal_completions (id, client_id, meal_id, plan_id, local_date, status, client_updated_at)
select gen_random_uuid(), pg_temp.actor('cli_a'), m.id, m.plan_id, date '2026-03-02', 'done', timestamptz '2026-03-02 13:00+00'
from public.diet_meals m where m.plan_id = pg_temp.fx('corta');

select is(
  (select r.refreshed || '/' || r.failed from private.refresh_stale_client_activity(timestamptz '2026-03-09 10:00+00') r), '1/0', 'el job calcula la fila'
);
select is(
  (select adherence_7d from public.client_activity where client_id = pg_temp.actor('cli_a')), 14::numeric, '1 comida de 7: 14 %'
);
select is(
  (select r.refreshed from private.refresh_stale_client_activity(timestamptz '2026-03-09 10:15+00') r), 0, 'sin cambios, la pasada siguiente no hace nada'
);
-- El profesional añade otra comida al plan y publica los cambios.
insert into public.diet_meals (plan_day_id, position, meal_type)
select d.id, 9, 'dinner' from public.plan_days d where d.plan_id = pg_temp.fx('corta');
select pg_temp.act_as('pro_a');
select public.publish_plan((select v from fx where k = 'corta'));
select pg_temp.act_reset();
select is(
  (select r.refreshed || '/' || r.failed from private.refresh_stale_client_activity(timestamptz '2026-03-09 10:30+00') r), '1/0',
  'tras publicar los cambios, la pasada siguiente recalcula el mismo día'
);
select is(
  (select adherence_7d from public.client_activity where client_id = pg_temp.actor('cli_a')), 7::numeric, '1 comida de 14: 7 %, lo mismo que ve el cliente'
);

select * from finish();
rollback;
