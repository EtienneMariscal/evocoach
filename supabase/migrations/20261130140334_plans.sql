-- T1.6 · Migración 005: planes de dieta y de rutina (plans, plan_days, diet_meals, diet_meal_items, routine_exercises),
-- con RLS, triggers de copia y la lectura que necesita el cliente.
--
-- Una plantilla es un plan sin cliente (`client_id` nulo). Un plan asignado tiene cliente y estado: `draft` (solo lo ve el
-- profesional), `active` (el vigente: como mucho uno por cliente y tipo) o `archived` (histórico, inmutable).
--
-- Quién hace qué (los GRANT por columna lo hacen cumplir; RLS decide qué filas):
--   * Profesional: crea y edita sus plantillas y los planes de sus clientes con vínculo activo (plans y todo lo que cuelga
--     de ellos), mientras el plan no esté archivado. Borra plantillas y borradores, no planes ya publicados. Si el
--     vínculo termina deja de ver los planes del cliente (las plantillas siguen siendo suyas).
--   * Cliente: lee sus planes ya publicados (activos y archivados; los borradores no) y, de ellos, los ejercicios, aunque el
--     vínculo termine: son sus datos. No escribe nada.
--   * El estado, la versión, la fecha de publicación y la plantilla de origen NO los escribe la API: los fijan las RPC
--     de planes (T1.12: assign_template, publish_plan, duplicate_plan), que son SECURITY DEFINER. El profesional edita
--     un plan activo en el sitio y publica de nuevo para subir la versión (el cliente se resincroniza por `version`).
--   * `service_role` no recibe nada: ninguna tarea suya toca estas tablas todavía.
--
-- Copias (plan §4.1): cada ítem de dieta guarda el nombre y los macros de su alimento, calculados por un trigger; cada
-- ejercicio de rutina guarda su nombre. Así el cliente no necesita leer foods ni (salvo instrucciones y vídeo) exercises, y
-- editar o borrar un alimento del catálogo no cambia los planes ya hechos.
--
-- `plan_id` está repetido en días, comidas, ítems y ejercicios: un trigger lo copia del padre (el cliente de la API no lo
-- manda) y una clave foránea compuesta lo mantiene coherente. Así la RLS de todo el árbol es una sola consulta por plan.
--
-- Los ítems y los ejercicios solo admiten un alimento o ejercicio del catálogo global o del profesional dueño del plan, lo vea
-- o no quien escribe (también una RPC con privilegios).
--
-- Pendiente para T1.11 y T1.12 (RPC): `plans_one_active_per_client_kind` vale para todos los profesionales del cliente, no
-- solo para uno. `end_link` debe archivar en la misma transacción los planes activos del par, y `publish_plan` archivar el
-- activo del cliente sea de quien sea, o el siguiente profesional chocará con un 23505 (y el cliente seguiría viendo como
-- vigente un plan ajeno). Las RPC verifican ellas mismas la propiedad y el vínculo (`is_pro_of`) y bloquean la fila del
-- plan (`for update`): la RLS de las tablas hijas decide con el estado del plan al empezar la sentencia. Las hijas de un plan
-- archivado solo están protegidas por la RLS (sin trigger): quien escriba con privilegios tiene que comprobarlo.
-- Pendiente para T5.1: si la pantalla del cliente muestra la ración ("2 cucharadas"), hay que copiar su etiqueta y sus gramos
-- en el ítem (el cliente no lee food_portions).
-- Pendiente para T9.4 (borrado de cuenta): `plans.professional_id` borra en cascada, de modo que borrar a un profesional
-- borra los planes de sus clientes; el plan §4.7 quiere conservarlos anonimizados hasta que el cliente los borre.
-- Pendiente para T1.12: al copiar una plantilla, los ítems pasan por el trigger de macros y toman los del catálogo de ese
-- momento (si no se quiere, la RPC deberá fijar la copia de otra forma).

-- 1. Funciones auxiliares -------------------------------------------------------------------------------------
-- ¿Es una lista válida de días de la semana (1 = lunes … 7 = domingo), sin repetidos? CHECK la usa: los roles que escriben
-- necesitan EXECUTE.
create function private.is_valid_weekdays(p_days smallint[]) returns boolean
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select pg_catalog.array_ndims(p_days) = 1
    and pg_catalog.cardinality(p_days) between 1 and 7
    and not exists (select 1 from pg_catalog.unnest(p_days) as d where d not between 1 and 7)
    and (select pg_catalog.count(distinct d) from pg_catalog.unnest(p_days) as d) = pg_catalog.cardinality(p_days);
$$;
revoke all on function private.is_valid_weekdays(smallint[]) from public, anon;
grant execute on function private.is_valid_weekdays(smallint[]) to authenticated, service_role;

-- 2. plans ------------------------------------------------------------------------------------------------------
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  -- Si el profesional se borra, se borran sus planes (ver "Pendiente para T9.4" arriba).
  professional_id uuid not null references public.professional_profiles (user_id) on delete cascade,
  -- Nulo = plantilla. Si el cliente se borra, se borran sus planes.
  client_id uuid references public.profiles (id) on delete cascade,
  kind public.plan_kind not null,
  name text not null,
  description text,
  status public.plan_status not null default 'draft',
  starts_on date,
  ends_on date,
  -- Plantilla de la que salió la copia. Si la plantilla se borra, el plan sigue.
  source_template_id uuid references public.plans (id) on delete set null,
  version integer not null default 1,
  kcal_target numeric(6, 1),
  protein_target_g numeric(6, 1),
  carbs_target_g numeric(6, 1),
  fat_target_g numeric(6, 1),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plans_name_valid check (char_length(name) between 1 and 120 and private.is_visible_text(name)),
  constraint plans_description_length check (description is null or char_length(description) <= 2000),
  constraint plans_not_own_client check (client_id is distinct from professional_id),
  constraint plans_dates_order check (starts_on is null or ends_on is null or ends_on >= starts_on),
  constraint plans_version_positive check (version >= 1),
  -- Una plantilla no está activa (`active` es el plan vigente de un cliente).
  constraint plans_template_not_active check (client_id is not null or status <> 'active'),
  constraint plans_active_is_published check (status <> 'active' or published_at is not null),
  constraint plans_draft_unpublished check (status <> 'draft' or published_at is null),
  -- Un borrador de un cliente no se archiva (se borra): un plan archivado de un cliente se publicó alguna vez, y el cliente
  -- lee los archivados.
  constraint plans_archived_was_published check (client_id is null or status <> 'archived' or published_at is not null),
  constraint plans_dates_range check (
    (starts_on is null or starts_on between date '2000-01-01' and date '2100-12-31')
    and (ends_on is null or ends_on between date '2000-01-01' and date '2100-12-31')
  ),
  -- Los objetivos de kcal y macros son de las dietas.
  constraint plans_targets_diet_only check (
    kind = 'diet' or (kcal_target is null and protein_target_g is null and carbs_target_g is null and fat_target_g is null)
  ),
  constraint plans_targets_range check (
    (kcal_target is null or kcal_target between 0 and 10000)
    and (protein_target_g is null or protein_target_g between 0 and 1000)
    and (carbs_target_g is null or carbs_target_g between 0 and 1000)
    and (fat_target_g is null or fat_target_g between 0 and 1000)
  )
);
comment on table public.plans is 'Planes de dieta o de rutina. Sin client_id es una plantilla; con él, un plan asignado (draft, active o archived).';

-- Un cliente tiene como mucho un plan activo por tipo. Las plantillas no cuentan (client_id nulo).
create unique index plans_one_active_per_client_kind on public.plans (client_id, kind) where status = 'active';
-- También cubre la clave foránea de professional_id (el plan pedía un índice parcial solo para plantillas).
create index plans_professional_idx on public.plans (professional_id, kind);
create index plans_client_idx on public.plans (client_id, kind, status);
-- Para el on delete set null de la plantilla de origen.
create index plans_source_template_idx on public.plans (source_template_id) where source_template_id is not null;

create trigger plans_set_updated_at
before update on public.plans
for each row execute function private.set_updated_at();

-- Quién es quién y el ciclo de vida no cambian por una edición: el estado solo avanza (draft → active → archived, o
-- draft → archived), la versión no baja, la publicación no se reescribe y un plan archivado es histórico. Lo cumplen
-- también la RPC y service_role. Lo único que puede cambiar en un archivado es `source_template_id`, que pasa a nulo si
-- se borra la plantilla.
create function private.protect_plan() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.professional_id is distinct from old.professional_id
    or new.client_id is distinct from old.client_id
    or new.kind is distinct from old.kind then
    raise exception 'plan owner, client and kind are immutable' using errcode = '42501';
  end if;
  if new.source_template_id is distinct from old.source_template_id and new.source_template_id is not null then
    raise exception 'plan source template is immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'draft' and new.status in ('active', 'archived'))
    or (old.status = 'active' and new.status = 'archived')
  ) then
    raise exception 'invalid plan status transition' using errcode = '42501';
  end if;
  if new.version < old.version then
    raise exception 'plan version cannot decrease' using errcode = '42501';
  end if;
  if old.published_at is not null and new.published_at is distinct from old.published_at then
    raise exception 'plan publication date is immutable' using errcode = '42501';
  end if;
  if old.status = 'archived' and (
    new.name is distinct from old.name
    or new.description is distinct from old.description
    or new.starts_on is distinct from old.starts_on
    or new.ends_on is distinct from old.ends_on
    or new.version is distinct from old.version
    or new.published_at is distinct from old.published_at
    or new.kcal_target is distinct from old.kcal_target
    or new.protein_target_g is distinct from old.protein_target_g
    or new.carbs_target_g is distinct from old.carbs_target_g
    or new.fat_target_g is distinct from old.fat_target_g
  ) then
    raise exception 'archived plan is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_plan() from public, anon, authenticated;

create trigger plans_protect
before update on public.plans
for each row execute function private.protect_plan();

-- Planes que el usuario actual puede LEER: los suyos como profesional (plantillas y planes de clientes con vínculo
-- activo, en cualquier estado) y los suyos como cliente que no están en borrador. SECURITY DEFINER para que las políticas de
-- las tablas hijas no dependan de las de plans; devuelve un conjunto para que Postgres lo evalúe una vez por consulta.
create function private.my_visible_plan_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.plans p
  where (
      p.professional_id = (select auth.uid())
      and (p.client_id is null or p.client_id in (select private.my_client_ids()))
    )
    or (p.client_id = (select auth.uid()) and p.status <> 'draft' and p.published_at is not null);
$$;
revoke all on function private.my_visible_plan_ids() from public, anon;
grant execute on function private.my_visible_plan_ids() to authenticated;

-- Planes que el usuario actual puede ESCRIBIR: los suyos como profesional, no archivados, y si son de un cliente, con
-- vínculo activo.
create function private.my_editable_plan_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.plans p
  where p.professional_id = (select auth.uid())
    and p.status <> 'archived'
    and (p.client_id is null or p.client_id in (select private.my_client_ids()));
$$;
revoke all on function private.my_editable_plan_ids() from public, anon;
grant execute on function private.my_editable_plan_ids() to authenticated;

alter table public.plans enable row level security;

grant select, delete on public.plans to authenticated;
grant insert (professional_id, client_id, kind, name, description, starts_on, ends_on, kcal_target, protein_target_g, carbs_target_g, fat_target_g)
  on public.plans to authenticated;
grant update (name, description, starts_on, ends_on, kcal_target, protein_target_g, carbs_target_g, fat_target_g)
  on public.plans to authenticated;

-- En línea y sin leer plans (a diferencia de las tablas hijas, que usan my_visible_plan_ids): con `insert … returning`
-- Postgres aplica esta política a la fila recién creada, y una función STABLE que consulta plans no la ve todavía. Como la
-- API no elige el id, la app necesita el `returning` para conocerlo. Las dos definiciones tienen que decir lo mismo (lo
-- comprueba una prueba).
create policy plans_select_visible on public.plans
  for select to authenticated
  using (
    (professional_id = (select auth.uid()) and (client_id is null or client_id in (select private.my_client_ids())))
    or (client_id = (select auth.uid()) and status <> 'draft' and published_at is not null)
  );

-- Un plan nuevo es siempre un borrador (el estado no se puede elegir): de una plantilla propia o de un cliente con
-- vínculo activo.
create policy plans_insert_own on public.plans
  for insert to authenticated
  with check (
    professional_id = (select auth.uid())
    and (client_id is null or client_id in (select private.my_client_ids()))
  );

create policy plans_update_own on public.plans
  for update to authenticated
  using (id in (select private.my_editable_plan_ids()))
  with check (
    professional_id = (select auth.uid())
    and (client_id is null or client_id in (select private.my_client_ids()))
  );

-- Se borran plantillas (en cualquier estado) y borradores de clientes; un plan publicado se archiva, no se borra.
create policy plans_delete_own on public.plans
  for delete to authenticated
  using (
    (client_id is null and professional_id = (select auth.uid()))
    or (id in (select private.my_editable_plan_ids()) and status = 'draft')
  );

-- 3. plan_days --------------------------------------------------------------------------------------------------
create table public.plan_days (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans (id) on delete cascade,
  position integer not null,
  name text,
  -- Días de la semana en que toca (1 = lunes … 7 = domingo); nulo = sin día fijo.
  weekdays smallint[],
  created_at timestamptz not null default now(),
  constraint plan_days_position_range check (position >= 0),
  constraint plan_days_name_valid check (name is null or (char_length(name) between 1 and 80 and private.is_visible_text(name))),
  constraint plan_days_weekdays_valid check (weekdays is null or private.is_valid_weekdays(weekdays)),
  -- Destino de las claves foráneas compuestas de comidas y ejercicios.
  constraint plan_days_id_plan_key unique (id, plan_id),
  -- Diferida: se pueden intercambiar posiciones dentro de una transacción.
  constraint plan_days_plan_position_key unique (plan_id, position) deferrable initially deferred
);
comment on table public.plan_days is 'Días de un plan (una comida o rutina distinta por día).';

alter table public.plan_days enable row level security;

grant select, delete on public.plan_days to authenticated;
grant insert (plan_id, position, name, weekdays) on public.plan_days to authenticated;
grant update (position, name, weekdays) on public.plan_days to authenticated;

create policy plan_days_select_visible on public.plan_days
  for select to authenticated
  using (plan_id in (select private.my_visible_plan_ids()));

create policy plan_days_insert_own on public.plan_days
  for insert to authenticated
  with check (plan_id in (select private.my_editable_plan_ids()));

create policy plan_days_update_own on public.plan_days
  for update to authenticated
  using (plan_id in (select private.my_editable_plan_ids()))
  with check (plan_id in (select private.my_editable_plan_ids()));

create policy plan_days_delete_own on public.plan_days
  for delete to authenticated
  using (plan_id in (select private.my_editable_plan_ids()));

-- 4. diet_meals ---------------------------------------------------------------------------------------------------
create table public.diet_meals (
  id uuid primary key default gen_random_uuid(),
  plan_day_id uuid not null,
  -- Lo copia el trigger de abajo (no lo manda el cliente de la API).
  plan_id uuid not null,
  position integer not null,
  meal_type public.meal_type not null,
  label text,
  time_hint text,
  notes text,
  created_at timestamptz not null default now(),
  constraint diet_meals_day_fkey foreign key (plan_day_id, plan_id)
    references public.plan_days (id, plan_id) on delete cascade,
  constraint diet_meals_id_plan_key unique (id, plan_id),
  constraint diet_meals_position_range check (position >= 0),
  constraint diet_meals_label_valid check (label is null or (char_length(label) between 1 and 80 and private.is_visible_text(label))),
  constraint diet_meals_time_hint_valid check (time_hint is null or (char_length(time_hint) between 1 and 40 and private.is_visible_text(time_hint))),
  constraint diet_meals_notes_length check (notes is null or char_length(notes) <= 500)
);
comment on table public.diet_meals is 'Comidas de un día de un plan de dieta.';

create index diet_meals_day_position_idx on public.diet_meals (plan_day_id, position);
create index diet_meals_plan_idx on public.diet_meals (plan_id);

-- El plan se deduce del día (el cliente de la API no lo manda) y tiene que ser una dieta. Se lee con los permisos de quien
-- escribe: un día ajeno o inexistente da el mismo error.
create function private.fill_diet_meal_plan() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_plan uuid;
  v_kind public.plan_kind;
begin
  select d.plan_id, p.kind into v_plan, v_kind
  from public.plan_days d
  join public.plans p on p.id = d.plan_id
  where d.id = new.plan_day_id;
  if v_plan is null then
    raise exception 'plan day not available' using errcode = '42501';
  end if;
  if v_kind <> 'diet' then
    raise exception 'meals only belong to diet plans' using errcode = '23514';
  end if;
  new.plan_id := v_plan;
  return new;
end;
$$;
revoke all on function private.fill_diet_meal_plan() from public, anon, authenticated;

create trigger diet_meals_fill_plan
before insert on public.diet_meals
for each row execute function private.fill_diet_meal_plan();

alter table public.diet_meals enable row level security;

grant select, delete on public.diet_meals to authenticated;
grant insert (plan_day_id, position, meal_type, label, time_hint, notes) on public.diet_meals to authenticated;
grant update (position, meal_type, label, time_hint, notes) on public.diet_meals to authenticated;

create policy diet_meals_select_visible on public.diet_meals
  for select to authenticated
  using (plan_id in (select private.my_visible_plan_ids()));

create policy diet_meals_insert_own on public.diet_meals
  for insert to authenticated
  with check (plan_id in (select private.my_editable_plan_ids()));

create policy diet_meals_update_own on public.diet_meals
  for update to authenticated
  using (plan_id in (select private.my_editable_plan_ids()))
  with check (plan_id in (select private.my_editable_plan_ids()));

create policy diet_meals_delete_own on public.diet_meals
  for delete to authenticated
  using (plan_id in (select private.my_editable_plan_ids()));

-- 5. diet_meal_items ------------------------------------------------------------------------------------------------
create table public.diet_meal_items (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null,
  -- Lo copia el trigger de abajo.
  plan_id uuid not null,
  position integer not null,
  -- Si el alimento se borra del catálogo, el ítem se queda con su copia (food_id pasa a nulo).
  food_id uuid references public.foods (id) on delete set null,
  quantity_g numeric(7, 2) not null,
  -- Ración elegida para mostrar la cantidad (informativa: la cantidad real es quantity_g). No es clave foránea a propósito:
  -- el trigger comprueba al escribir que sea una ración del alimento. Con la clave foránea, borrar a un profesional falla si un
  -- ítem lleva alimento y ración: los dos `on delete set null` actualizan la misma fila y el segundo exige una comida que
  -- la cascada de los planes ya borró. Si se borra la ración, la referencia queda sin resolver (el cliente no lee food_portions).
  portion_id uuid,
  -- Copia del alimento y de sus macros para esa cantidad: la calcula el trigger (la API no las escribe).
  food_name text not null,
  kcal numeric(8, 2) not null,
  protein_g numeric(7, 2) not null,
  carbs_g numeric(7, 2) not null,
  fat_g numeric(7, 2) not null,
  fiber_g numeric(7, 2),
  notes text,
  created_at timestamptz not null default now(),
  constraint diet_meal_items_meal_fkey foreign key (meal_id, plan_id)
    references public.diet_meals (id, plan_id) on delete cascade,
  constraint diet_meal_items_position_range check (position >= 0),
  constraint diet_meal_items_quantity_range check (quantity_g > 0 and quantity_g <= 5000),
  constraint diet_meal_items_food_name_valid check (char_length(food_name) between 1 and 200 and private.is_visible_text(food_name)),
  constraint diet_meal_items_macros_range check (
    kcal between 0 and 50000 and protein_g >= 0 and carbs_g >= 0 and fat_g >= 0 and (fiber_g is null or fiber_g >= 0)
  ),
  constraint diet_meal_items_notes_length check (notes is null or char_length(notes) <= 500)
);
comment on table public.diet_meal_items is 'Alimentos de una comida, con la copia de nombre y macros que calcula un trigger.';

create index diet_meal_items_meal_position_idx on public.diet_meal_items (meal_id, position);
create index diet_meal_items_plan_idx on public.diet_meal_items (plan_id);
-- Para el on delete set null de un alimento borrado del catálogo.
create index diet_meal_items_food_idx on public.diet_meal_items (food_id) where food_id is not null;

-- El plan se deduce de la comida (mismas reglas que las comidas respecto a los días).
create function private.fill_diet_item_plan() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_plan uuid;
begin
  select m.plan_id into v_plan from public.diet_meals m where m.id = new.meal_id;
  if v_plan is null then
    raise exception 'meal not available' using errcode = '42501';
  end if;
  new.plan_id := v_plan;
  return new;
end;
$$;
revoke all on function private.fill_diet_item_plan() from public, anon, authenticated;

create trigger diet_meal_items_1_fill_plan
before insert on public.diet_meal_items
for each row execute function private.fill_diet_item_plan();

-- Calcula la copia de nombre y macros con el alimento y la cantidad (por 100 g, redondeado a 2 decimales). Solo al
-- crear el ítem o al cambiar de alimento o de cantidad: editar el catálogo no toca los planes hechos. El alimento se lee con
-- los permisos de quien escribe (RLS): uno ajeno o inexistente da el mismo error, así que no se pueden leer macros ajenos.
-- Un ítem sin alimento (se borró del catálogo) conserva su copia y no admite cambiar la cantidad.
create function private.snapshot_diet_item() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_food public.foods%rowtype;
begin
  if new.food_id is null then
    if tg_op = 'UPDATE' and new.quantity_g is distinct from old.quantity_g then
      raise exception 'cannot change the quantity of an item without a food' using errcode = '23514';
    end if;
    if new.portion_id is not null and (tg_op = 'INSERT' or new.portion_id is distinct from old.portion_id) then
      raise exception 'cannot set a portion on an item without a food' using errcode = '23514';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE'
    and new.food_id = old.food_id
    and new.quantity_g = old.quantity_g
    and new.portion_id is not distinct from old.portion_id then
    return new;
  end if;

  select * into v_food from public.foods f where f.id = new.food_id;
  -- Del catálogo global o del profesional dueño del plan, lo vea o no quien escribe: así una RPC con privilegios (que lee sin
  -- RLS) tampoco puede copiar macros de un alimento privado de otro profesional.
  if not found
    or (v_food.owner_id is not null
      and v_food.owner_id is distinct from (select p.professional_id from public.plans p where p.id = new.plan_id)) then
    raise exception 'food not available' using errcode = '42501';
  end if;
  if new.portion_id is not null and not exists (
    select 1 from public.food_portions fp where fp.id = new.portion_id and fp.food_id = new.food_id
  ) then
    raise exception 'portion does not belong to the food' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' or new.food_id is distinct from old.food_id or new.quantity_g is distinct from old.quantity_g then
    new.food_name := v_food.name;
    new.kcal := round(v_food.kcal_100g * new.quantity_g / 100, 2);
    new.protein_g := round(v_food.protein_100g * new.quantity_g / 100, 2);
    new.carbs_g := round(v_food.carbs_100g * new.quantity_g / 100, 2);
    new.fat_g := round(v_food.fat_100g * new.quantity_g / 100, 2);
    new.fiber_g := round(v_food.fiber_100g * new.quantity_g / 100, 2);
  end if;
  return new;
end;
$$;
revoke all on function private.snapshot_diet_item() from public, anon, authenticated;

create trigger diet_meal_items_2_snapshot
before insert or update on public.diet_meal_items
for each row execute function private.snapshot_diet_item();

alter table public.diet_meal_items enable row level security;

grant select, delete on public.diet_meal_items to authenticated;
grant insert (meal_id, position, food_id, quantity_g, portion_id, notes) on public.diet_meal_items to authenticated;
grant update (position, food_id, quantity_g, portion_id, notes) on public.diet_meal_items to authenticated;

create policy diet_meal_items_select_visible on public.diet_meal_items
  for select to authenticated
  using (plan_id in (select private.my_visible_plan_ids()));

create policy diet_meal_items_insert_own on public.diet_meal_items
  for insert to authenticated
  with check (plan_id in (select private.my_editable_plan_ids()));

create policy diet_meal_items_update_own on public.diet_meal_items
  for update to authenticated
  using (plan_id in (select private.my_editable_plan_ids()))
  with check (plan_id in (select private.my_editable_plan_ids()));

create policy diet_meal_items_delete_own on public.diet_meal_items
  for delete to authenticated
  using (plan_id in (select private.my_editable_plan_ids()));

-- 6. routine_exercises ----------------------------------------------------------------------------------------------
create table public.routine_exercises (
  id uuid primary key default gen_random_uuid(),
  plan_day_id uuid not null,
  -- Lo copia el trigger de abajo.
  plan_id uuid not null,
  position integer not null,
  -- Si el ejercicio se borra del catálogo, queda su nombre (exercise_id pasa a nulo).
  exercise_id uuid references public.exercises (id) on delete set null,
  -- Copia del nombre del ejercicio: la rellena el trigger (la API no la escribe).
  exercise_name text not null,
  sets integer not null,
  reps_min integer not null,
  reps_max integer not null,
  rest_seconds integer,
  target_rpe numeric(3, 1),
  notes text,
  created_at timestamptz not null default now(),
  constraint routine_exercises_day_fkey foreign key (plan_day_id, plan_id)
    references public.plan_days (id, plan_id) on delete cascade,
  constraint routine_exercises_position_range check (position >= 0),
  constraint routine_exercises_name_valid check (char_length(exercise_name) between 1 and 200 and private.is_visible_text(exercise_name)),
  constraint routine_exercises_sets_range check (sets between 1 and 20),
  constraint routine_exercises_reps_range check (reps_min between 1 and 100 and reps_max between reps_min and 100),
  constraint routine_exercises_rest_range check (rest_seconds is null or rest_seconds between 0 and 3600),
  constraint routine_exercises_rpe_range check (target_rpe is null or target_rpe between 1 and 10),
  constraint routine_exercises_notes_length check (notes is null or char_length(notes) <= 500)
);
comment on table public.routine_exercises is 'Ejercicios de un día de un plan de rutina (series, repeticiones, descanso y RPE objetivo).';

create index routine_exercises_day_position_idx on public.routine_exercises (plan_day_id, position);
create index routine_exercises_plan_idx on public.routine_exercises (plan_id);
-- Para el on delete set null de un ejercicio borrado del catálogo.
create index routine_exercises_exercise_idx on public.routine_exercises (exercise_id) where exercise_id is not null;

-- El plan se deduce del día y tiene que ser una rutina.
create function private.fill_routine_exercise_plan() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_plan uuid;
  v_kind public.plan_kind;
begin
  select d.plan_id, p.kind into v_plan, v_kind
  from public.plan_days d
  join public.plans p on p.id = d.plan_id
  where d.id = new.plan_day_id;
  if v_plan is null then
    raise exception 'plan day not available' using errcode = '42501';
  end if;
  if v_kind <> 'routine' then
    raise exception 'exercises only belong to routine plans' using errcode = '23514';
  end if;
  new.plan_id := v_plan;
  return new;
end;
$$;
revoke all on function private.fill_routine_exercise_plan() from public, anon, authenticated;

create trigger routine_exercises_1_fill_plan
before insert on public.routine_exercises
for each row execute function private.fill_routine_exercise_plan();

-- Copia el nombre del ejercicio al crear la fila o al cambiar de ejercicio. El ejercicio se lee con los permisos de quien
-- escribe (RLS): uno ajeno o inexistente da el mismo error. Si el ejercicio pasa a nulo (se borró del catálogo), se
-- conserva el nombre.
create function private.snapshot_routine_exercise() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_exercise public.exercises%rowtype;
begin
  if new.exercise_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.exercise_id = old.exercise_id then
    return new;
  end if;
  select * into v_exercise from public.exercises e where e.id = new.exercise_id;
  -- Del catálogo global o del profesional dueño del plan (ver snapshot_diet_item).
  if not found
    or (v_exercise.owner_id is not null
      and v_exercise.owner_id is distinct from (select p.professional_id from public.plans p where p.id = new.plan_id)) then
    raise exception 'exercise not available' using errcode = '42501';
  end if;
  new.exercise_name := v_exercise.name;
  return new;
end;
$$;
revoke all on function private.snapshot_routine_exercise() from public, anon, authenticated;

create trigger routine_exercises_2_snapshot
before insert or update on public.routine_exercises
for each row execute function private.snapshot_routine_exercise();

alter table public.routine_exercises enable row level security;

grant select, delete on public.routine_exercises to authenticated;
grant insert (plan_day_id, position, exercise_id, sets, reps_min, reps_max, rest_seconds, target_rpe, notes)
  on public.routine_exercises to authenticated;
grant update (position, exercise_id, sets, reps_min, reps_max, rest_seconds, target_rpe, notes)
  on public.routine_exercises to authenticated;

create policy routine_exercises_select_visible on public.routine_exercises
  for select to authenticated
  using (plan_id in (select private.my_visible_plan_ids()));

create policy routine_exercises_insert_own on public.routine_exercises
  for insert to authenticated
  with check (plan_id in (select private.my_editable_plan_ids()));

create policy routine_exercises_update_own on public.routine_exercises
  for update to authenticated
  using (plan_id in (select private.my_editable_plan_ids()))
  with check (plan_id in (select private.my_editable_plan_ids()));

create policy routine_exercises_delete_own on public.routine_exercises
  for delete to authenticated
  using (plan_id in (select private.my_editable_plan_ids()));

-- 7. Lectura de ejercicios por el cliente ---------------------------------------------------------------------------
-- El cliente lee (instrucciones, vídeo…) los ejercicios de sus planes que no están en borrador. Lo demás del catálogo, no.
-- Ejercicios de los planes (no en borrador) que el usuario actual tiene asignados como cliente.
create function private.my_plan_exercise_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.exercise_id
  from public.routine_exercises r
  where r.exercise_id is not null
    and r.plan_id in (
      select p.id from public.plans p
      where p.client_id = (select auth.uid()) and p.status <> 'draft' and p.published_at is not null
    );
$$;
revoke all on function private.my_plan_exercise_ids() from public, anon;
grant execute on function private.my_plan_exercise_ids() to authenticated;

create policy exercises_select_plan_client on public.exercises
  for select to authenticated
  using (id in (select private.my_plan_exercise_ids()));
