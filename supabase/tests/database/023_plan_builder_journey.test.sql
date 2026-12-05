-- T4.18: el recorrido completo de un profesional que monta y publica una dieta y una rutina, con las mismas escrituras que hace la
-- app (inserciones bajo RLS y RPC), mirando en cada paso lo que ve cada parte.
--
-- Las pruebas 005, 006, 018, 019, 021 y 022 comprueban cada tabla, trigger y RPC por separado. Esta las encadena como las usa el
-- profesional: un alimento propio, una dieta con su día, su comida y su alimento (el trigger copia el nombre y los macros), una rutina
-- con un ejercicio del catálogo, lo que el cliente NO ve mientras todo es borrador, la publicación (que el cliente ve con los
-- datos copiados, sin leer `foods` ni `exercises`), el aviso en cola, editar un plan vigente y republicarlo, una dieta nueva que
-- archiva la anterior (el histórico se queda visible para el cliente pero el profesional ya no lo toca), el recorrido de la
-- plantilla (guardar, asignar, publicar) y lo que no ven los demás actores en ningún paso.
--
-- Actores y fixture común: support/harness.psql (T1.14). Vínculos activos pro-a ↔ cli-a y pro-b ↔ cli-b. Todo lo demás lo crea la
-- prueba (como la app) y se deshace al final de la transacción. Usa el ejercicio «Dominadas» del catálogo de la migración 016.
begin;

\ir support/harness.psql

select plan(68);

select pg_temp.setup_actors();

-- Los ids de lo que crea el recorrido (los genera la base: la app no los fija)
create temp table ids (k text primary key, id uuid);
grant select, insert on table pg_temp.ids to public;
create function pg_temp.id_of(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.ids where k = p_k $f$;
grant execute on function pg_temp.id_of(text) to public;

-- Lo que ve quien llama de todo lo que cuelga de un plan, bajo RLS: planes/días/comidas/alimentos/ejercicios
create function pg_temp.seen() returns text
language sql
stable
as $f$
  select (select count(*) from public.plans) || '/' || (select count(*) from public.plan_days) || '/'
      || (select count(*) from public.diet_meals) || '/' || (select count(*) from public.diet_meal_items) || '/'
      || (select count(*) from public.routine_exercises)
$f$;
grant execute on function pg_temp.seen() to public;

-- 1. El profesional monta la dieta -------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$
    insert into public.foods (owner_id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g)
    values ('11111111-1111-4111-8111-111111111111', 'Avena integral', 380, 13, 60, 7, 10)
  $$,
  'pro-a crea un alimento propio'
);
insert into pg_temp.ids select 'food', id from public.foods where name = 'Avena integral';

select lives_ok(
  $$
    insert into public.plans (professional_id, client_id, kind, name)
    values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta de definición')
  $$,
  'pro-a crea un plan de dieta vacío para cli-a'
);
insert into pg_temp.ids select 'diet1', id from public.plans where name = 'Dieta de definición';
select results_eq(
  $$ select status::text, version, published_at is not null, source_template_id is null from public.plans where id = pg_temp.id_of('diet1') $$,
  $$ values ('draft', 1, false, true) $$,
  'el plan nace en borrador, en la versión 1 y sin publicar'
);

select lives_ok(
  $$ insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('diet1'), 0, 'Lunes') $$,
  'añade un día'
);
insert into pg_temp.ids select 'day1', id from public.plan_days where plan_id = pg_temp.id_of('diet1');
select lives_ok(
  $$ insert into public.diet_meals (plan_day_id, position, meal_type, label) values (pg_temp.id_of('day1'), 0, 'breakfast', null) $$,
  'añade una comida (el plan de la comida lo rellena el trigger)'
);
insert into pg_temp.ids select 'meal1', id from public.diet_meals where plan_day_id = pg_temp.id_of('day1');
select lives_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (pg_temp.id_of('meal1'), 0, pg_temp.id_of('food'), 50) $$,
  'añade un alimento con su cantidad'
);
select results_eq(
  $$
    select food_name, quantity_g::numeric, kcal::numeric, protein_g::numeric, carbs_g::numeric, fat_g::numeric, fiber_g::numeric
    from public.diet_meal_items where meal_id = pg_temp.id_of('meal1')
  $$,
  $$ values ('Avena integral'::text, 50::numeric, 190::numeric, 6.5::numeric, 30::numeric, 3.5::numeric, 5::numeric) $$,
  'el trigger copia el nombre y calcula los macros: 50 g de un alimento de 380 kcal por 100 g son 190 kcal'
);
select lives_ok(
  $$ update public.diet_meal_items set quantity_g = 100 where meal_id = pg_temp.id_of('meal1') $$,
  'cambia la cantidad a 100 g'
);
select results_eq(
  $$ select quantity_g::numeric, kcal::numeric, protein_g::numeric, fiber_g::numeric from public.diet_meal_items where meal_id = pg_temp.id_of('meal1') $$,
  $$ values (100::numeric, 380::numeric, 13::numeric, 10::numeric) $$,
  'y el trigger recalcula los macros'
);
select lives_ok(
  $$ update public.plans set kcal_target = 2000, protein_target_g = 150 where id = pg_temp.id_of('diet1') $$,
  'fija los objetivos diarios del plan'
);
select results_eq(
  $$ select kcal_target::numeric, protein_target_g::numeric, carbs_target_g::numeric from public.plans where id = pg_temp.id_of('diet1') $$,
  $$ values (2000::numeric, 150::numeric, null::numeric) $$,
  'los objetivos quedan fijados (los que no se escriben, vacíos)'
);

-- 2. Y la rutina -------------------------------------------------------------------------------------------------------------
select lives_ok(
  $$
    insert into public.plans (professional_id, client_id, kind, name)
    values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'routine', 'Rutina de fuerza')
  $$,
  'pro-a crea una rutina vacía para cli-a'
);
insert into pg_temp.ids select 'routine1', id from public.plans where name = 'Rutina de fuerza';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('routine1'), 0, 'Tirón');
insert into pg_temp.ids select 'day2', id from public.plan_days where plan_id = pg_temp.id_of('routine1');
select lives_ok(
  $$
    insert into public.routine_exercises (plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds, target_rpe, notes)
    values (pg_temp.id_of('day2'), 0, (select id from public.exercises where source = 'seed' and name = 'Dominadas'), 3, 8, 10, 90, 8, 'Sin balanceo')
  $$,
  'añade un ejercicio del catálogo con sus series, repeticiones, descanso y RPE'
);
select results_eq(
  $$ select exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe::numeric, notes from public.routine_exercises where plan_day_id = pg_temp.id_of('day2') $$,
  $$ values ('Dominadas'::text, 3, 8, 10, 90, 8::numeric, 'Sin balanceo'::text) $$,
  'el trigger copia el nombre del ejercicio'
);

-- Un plan sin contenido no se publica
select lives_ok(
  $$
    insert into public.plans (professional_id, client_id, kind, name)
    values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta vacía')
  $$,
  'pro-a crea otro plan de dieta y lo deja vacío'
);
insert into pg_temp.ids select 'empty', id from public.plans where name = 'Dieta vacía';
select throws_ok(
  $$ select public.publish_plan(pg_temp.id_of('empty')) $$,
  'P0001', 'plan_empty', 'un plan sin contenido no se publica'
);
select is(pg_temp.seen(), '3/2/1/1/1', 'pro-a ve todo lo que ha montado: tres planes, dos días, una comida, un alimento y un ejercicio');

-- 3. Mientras todo es borrador, el cliente no ve nada ---------------------------------------------------------------------------
select pg_temp.act_as('cli_a');
select is(pg_temp.seen(), '0/0/0/0/0', 'cli-a no ve nada de lo que cuelga de los borradores');
select is((select count(*) from public.foods where name = 'Avena integral'), 0::bigint, 'ni el alimento propio de pro-a: no lo necesita, el plan lleva su nombre y sus macros copiados');

-- 4. Publicar la dieta y la rutina -------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text, version, published_at is not null from public.publish_plan(pg_temp.id_of('diet1')) $$,
  $$ values ('active', 1, true) $$,
  'pro-a publica la dieta: pasa a activa en la versión 1'
);
select pg_temp.act_as('cli_a');
select is(pg_temp.seen(), '1/1/1/1/0', 'cli-a ve ahora la dieta con su día, su comida y su alimento, y todavía no la rutina');
select results_eq(
  $$
    select p.name, p.kcal_target::numeric, i.food_name, i.quantity_g::numeric, i.kcal::numeric, i.protein_g::numeric
    from public.plans p join public.diet_meal_items i on i.plan_id = p.id
  $$,
  $$ values ('Dieta de definición'::text, 2000::numeric, 'Avena integral'::text, 100::numeric, 380::numeric, 13::numeric) $$,
  'cli-a lee el objetivo, el alimento y los macros copiados, sin leer foods'
);
select is((select count(*) from public.foods where name = 'Avena integral'), 0::bigint, 'y sigue sin ver el alimento propio de su profesional');

select pg_temp.act_as('pro_a');
select lives_ok($$ select public.publish_plan(pg_temp.id_of('routine1')) $$, 'pro-a publica la rutina');
select pg_temp.act_as('cli_a');
select is(pg_temp.seen(), '2/2/1/1/1', 'cli-a ve la dieta y la rutina');
select results_eq(
  $$ select exercise_name, sets, reps_min, reps_max, rest_seconds from public.routine_exercises $$,
  $$ values ('Dominadas'::text, 3, 8, 10, 90) $$,
  'cli-a lee el ejercicio con el nombre copiado'
);
select results_eq(
  $$ select name, status::text from public.plans where id = pg_temp.id_of('empty') $$,
  $$ select name, status::text from public.plans where false $$,
  'y el borrador vacío no aparece'
);

-- 5. Editar un plan vigente y publicar los cambios ----------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$ update public.diet_meal_items set quantity_g = 200 where meal_id = pg_temp.id_of('meal1') $$,
  'pro-a sube la cantidad del alimento en el plan vigente'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select i.kcal::numeric, p.version from public.plans p join public.diet_meal_items i on i.plan_id = p.id where p.id = pg_temp.id_of('diet1') $$,
  $$ values (760::numeric, 1) $$,
  'cli-a ve el cambio al momento, en la misma versión: el plan vigente se lee tal como está'
);
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text, version from public.publish_plan(pg_temp.id_of('diet1')) $$,
  $$ values ('active', 2) $$,
  'publicar los cambios sube la versión'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$
    select dedupe_key, payload, status::text from public.notifications
    where kind = 'plan_published' and payload ->> 'plan_id' = pg_temp.id_of('diet1')::text order by dedupe_key
  $$,
  $$
    select 'plan_published:' || pg_temp.id_of('diet1')::text || ':' || v, jsonb_build_object('plan_id', pg_temp.id_of('diet1')), 'queued'
    from (values ('1'), ('2')) as t(v) order by 1
  $$,
  'cli-a tiene un aviso por versión publicada de la dieta, con solo el id del plan'
);
select is(
  (select count(*) from public.notifications where kind = 'plan_published'), 3::bigint,
  'y en total tres avisos: dos de la dieta y uno de la rutina'
);

-- 6. Una dieta nueva archiva la vigente ------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select lives_ok(
  $$
    insert into public.plans (professional_id, client_id, kind, name)
    values ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'diet', 'Dieta de mantenimiento')
  $$,
  'pro-a crea otra dieta para cli-a'
);
insert into pg_temp.ids select 'diet2', id from public.plans where name = 'Dieta de mantenimiento';
insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('diet2'), 0, 'Lunes');
insert into pg_temp.ids select 'day3', id from public.plan_days where plan_id = pg_temp.id_of('diet2');
insert into public.diet_meals (plan_day_id, position, meal_type) values (pg_temp.id_of('day3'), 0, 'lunch');
insert into pg_temp.ids select 'meal2', id from public.diet_meals where plan_day_id = pg_temp.id_of('day3');
select lives_ok(
  $$ insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (pg_temp.id_of('meal2'), 0, pg_temp.id_of('food'), 120) $$,
  'le monta un día con una comida y un alimento'
);
select pg_temp.act_as('cli_a');
select is(pg_temp.seen(), '2/2/1/1/1', 'mientras es borrador, cli-a sigue viendo lo mismo');
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text, version from public.publish_plan(pg_temp.id_of('diet2')) $$,
  $$ values ('active', 1) $$,
  'pro-a la publica'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select name, status::text from public.plans where kind = 'diet' order by name $$,
  $$ values ('Dieta de definición'::text, 'archived'::text), ('Dieta de mantenimiento'::text, 'active'::text) $$,
  'la anterior pasa a archivada y la nueva es la vigente: una sola dieta activa'
);
select is(pg_temp.seen(), '3/3/2/2/1', 'cli-a conserva el histórico con su contenido: las dos dietas y la rutina');
select results_eq(
  $$ select status::text from public.plans where kind = 'routine' $$,
  $$ values ('active') $$,
  'la rutina vigente no se toca: es de otro tipo'
);

-- El histórico ya no lo edita el profesional
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('diet1'), 5, 'Martes') $$,
  '42501', 'new row violates row-level security policy for table "plan_days"', 'pro-a no añade días a un plan archivado'
);
select lives_ok(
  $$ update public.plans set name = 'Cambiado' where id = pg_temp.id_of('diet1') $$,
  'pro-a no recibe un error al renombrar un plan archivado...'
);
select is((select name from public.plans where id = pg_temp.id_of('diet1')), 'Dieta de definición', '...pero el nombre no cambia');
select throws_ok(
  $$ select public.publish_plan(pg_temp.id_of('diet1')) $$,
  'P0001', 'invalid_plan_state', 'ni lo vuelve a publicar'
);

-- 7. La plantilla: guardar, asignar y publicar --------------------------------------------------------------------------------
select lives_ok(
  $$ insert into pg_temp.ids select 'tpl', public.save_as_template(pg_temp.id_of('diet2'), 'Plantilla de mantenimiento') $$,
  'pro-a guarda la dieta vigente como plantilla'
);
select results_eq(
  $$
    select client_id is null, status::text, version,
           (select count(*) from public.plan_days where plan_id = pg_temp.id_of('tpl')),
           (select count(*) from public.diet_meal_items where plan_id = pg_temp.id_of('tpl'))
    from public.plans where id = pg_temp.id_of('tpl')
  $$,
  $$ values (true, 'draft', 1, 1::bigint, 1::bigint) $$,
  'la plantilla no es de ningún cliente, nace en borrador y trae el día y el alimento'
);
select pg_temp.act_as('cli_a');
select is(pg_temp.seen(), '3/3/2/2/1', 'cli-a no ve la plantilla');
select pg_temp.act_as('pro_a');
select throws_ok(
  $$ select public.assign_template(pg_temp.id_of('tpl'), '55555555-5555-4555-8555-555555555555', null) $$,
  '42501', 'not_linked', 'pro-a no asigna la plantilla a un cliente que es de otro profesional'
);
select lives_ok(
  $$ insert into pg_temp.ids select 'diet3', public.assign_template(pg_temp.id_of('tpl'), '44444444-4444-4444-8444-444444444444', date '2027-01-11') $$,
  'pro-a asigna la plantilla a cli-a con fecha de inicio'
);
select results_eq(
  $$
    select client_id, kind::text, status::text, starts_on, source_template_id = pg_temp.id_of('tpl'),
           (select count(*) from public.diet_meal_items where plan_id = pg_temp.id_of('diet3'))
    from public.plans where id = pg_temp.id_of('diet3')
  $$,
  $$ values ('44444444-4444-4444-8444-444444444444'::uuid, 'diet', 'draft', date '2027-01-11', true, 1::bigint) $$,
  'la copia es un borrador de cli-a con su fecha, apunta a la plantilla y trae el alimento'
);
select pg_temp.act_as('cli_a');
select is(pg_temp.seen(), '3/3/2/2/1', 'la copia, mientras es borrador, no la ve cli-a');
select pg_temp.act_as('pro_a');
select lives_ok($$ select public.publish_plan(pg_temp.id_of('diet3')) $$, 'pro-a publica la copia');
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select status::text, count(*) from public.plans where kind = 'diet' group by status order by status $$,
  $$ values ('active'::text, 1::bigint), ('archived'::text, 2::bigint) $$,
  'la copia es la dieta vigente y las otras dos están en el histórico'
);
select is(pg_temp.seen(), '4/4/3/3/1', 'cli-a ve ya cuatro planes con todo su contenido');

-- 8. Archivar la rutina ---------------------------------------------------------------------------------------------------------
select pg_temp.act_as('pro_a');
select results_eq(
  $$ select status::text from public.archive_plan(pg_temp.id_of('routine1')) $$,
  $$ values ('archived') $$,
  'pro-a archiva la rutina vigente'
);
select pg_temp.act_as('cli_a');
select results_eq(
  $$ select status::text, count(*) from public.plans where kind = 'routine' group by status $$,
  $$ values ('archived'::text, 1::bigint) $$,
  'cli-a conserva la rutina en el histórico y se queda sin rutina vigente'
);

-- 9. Lo que no ve ni toca nadie más ---------------------------------------------------------------------------------------------
select pg_temp.act_as('cli_b');
select is(pg_temp.seen(), '0/0/0/0/0', 'cli-b, de otro profesional, no ve ningún plan');
select is((select count(*) from public.notifications), 0::bigint, 'ni ningún aviso');
select pg_temp.act_as('pro_b');
select is(pg_temp.seen(), '0/0/0/0/0', 'pro-b no ve ningún plan de pro-a');
select is((select count(*) from public.foods where name = 'Avena integral'), 0::bigint, 'ni su alimento propio');
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('diet3'), 5, 'Martes') $$,
  '42501', 'new row violates row-level security policy for table "plan_days"', 'pro-b no añade días al plan de pro-a'
);
select throws_ok($$ select public.publish_plan(pg_temp.id_of('diet3')) $$, '42501', 'forbidden', 'pro-b no publica planes de pro-a');
select throws_ok($$ select public.archive_plan(pg_temp.id_of('diet3')) $$, '42501', 'forbidden', 'ni los archiva');
select pg_temp.act_as('pro_sin_vinculo');
select is(pg_temp.seen(), '0/0/0/0/0', 'un profesional sin clientes no ve nada');
select pg_temp.act_as('cli_sin_rol');
select is(pg_temp.seen(), '0/0/0/0/0', 'quien no ha completado el alta, tampoco');
select pg_temp.act_as('cli_a');
select throws_ok(
  $$ insert into public.plan_days (plan_id, position, name) values (pg_temp.id_of('diet3'), 5, 'Martes') $$,
  '42501', 'new row violates row-level security policy for table "plan_days"', 'cli-a no edita ni los planes que ve'
);
select throws_ok($$ select public.publish_plan(pg_temp.id_of('diet3')) $$, '42501', 'forbidden', 'cli-a no publica planes');
select throws_ok($$ select public.archive_plan(pg_temp.id_of('diet3')) $$, '42501', 'forbidden', 'ni los archiva');
select pg_temp.act_as('anon');
select throws_ok($$ select public.publish_plan(pg_temp.id_of('diet3')) $$, '42501', 'permission denied for function publish_plan', 'anon no publica');

select * from finish();
rollback;
