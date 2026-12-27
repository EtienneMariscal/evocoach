-- T10.5 · Migración 047: topes por cuenta (ADR 0097).
--
-- La RLS dice QUÉ filas puede escribir cada uno, no CUÁNTAS. Con una cuenta propia y la API se podía llenar la base o el almacenamiento, que pagamos
-- nosotros y que comparten todos. Las migraciones 006, 008, 009, 011, 012, 013 y 022 lo dejaron anotado para esta tarea.
--
-- Son topes contra el abuso, no de producto: nadie que use la app con normalidad debería verlos. Por eso hay uno por tabla, holgado, y no un plan de
-- cuotas. El error es `limit_reached` (P0001), del catálogo de la app, que no se reintenta.
--
-- Cómo cuentan: un trigger por ORDEN y no por fila, así que insertar mil filas de golpe cuesta una cuenta y no mil. Mira solo a los dueños de las
-- filas nuevas y deja de contar al pasar del tope; siempre hay un índice que empieza por la columna. Dos órdenes a la vez no se ven entre sí y
-- pueden pasarse un poco: para esto da igual, y un bloqueo haría esperar a quien no abusa. Editar lo que ya hay no cuenta, ni siquiera con el tope
-- alcanzado.
--
-- Sin tope propio, porque ya lo tienen: comidas marcadas (una por comida y día), peso y medidas (una por tipo y día), series (las de su
-- entreno), preferencias de aviso (una por tipo), invitaciones (50 activas y 20 por hora) y consentimientos (30 por hora).

-- 1. El tope de filas -------------------------------------------------------------------------------------------------------------------------
-- Argumentos: el tope y las columnas que dicen de quién es la fila. Un dueño nulo (el catálogo, que es de todos) no tiene tope.
create function private.enforce_row_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit constant integer := tg_argv[0]::integer;
  v_owner text;
  v_same text;
  v_over boolean;
begin
  select
    pg_catalog.string_agg(pg_catalog.format('n.%I', c), ', '),
    pg_catalog.string_agg(pg_catalog.format('t.%1$I = o.%1$I', c), ' and ')
  into v_owner, v_same
  from pg_catalog.unnest(tg_argv[1:]) as c;

  execute pg_catalog.format(
    'select exists (
       select 1 from (select distinct %s from inserted n) o
       where (select count(*) from (select 1 from %I.%I t where %s limit $1 + 1) c) > $1
     )',
    v_owner, tg_table_schema, tg_table_name, v_same
  ) into v_over using v_limit;

  if v_over then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
-- Nadie la llama por la API: solo los triggers de abajo, que se ejecutan con los permisos de su dueño.
revoke all on function private.enforce_row_limit() from public, anon, authenticated;

-- Biblioteca y planes del profesional
create trigger foods_limit after insert on public.foods
referencing new table as inserted for each statement execute function private.enforce_row_limit(5000, 'owner_id');
create trigger food_portions_limit after insert on public.food_portions
referencing new table as inserted for each statement execute function private.enforce_row_limit(50, 'food_id');
create trigger exercises_limit after insert on public.exercises
referencing new table as inserted for each statement execute function private.enforce_row_limit(2000, 'owner_id');
create trigger plans_limit after insert on public.plans
referencing new table as inserted for each statement execute function private.enforce_row_limit(10000, 'professional_id');
create trigger plan_days_limit after insert on public.plan_days
referencing new table as inserted for each statement execute function private.enforce_row_limit(120, 'plan_id');
create trigger diet_meals_limit after insert on public.diet_meals
referencing new table as inserted for each statement execute function private.enforce_row_limit(20, 'plan_day_id');
create trigger diet_meal_items_limit after insert on public.diet_meal_items
referencing new table as inserted for each statement execute function private.enforce_row_limit(60, 'meal_id');
create trigger routine_exercises_limit after insert on public.routine_exercises
referencing new table as inserted for each statement execute function private.enforce_row_limit(60, 'plan_day_id');
create trigger checkin_templates_limit after insert on public.checkin_templates
referencing new table as inserted for each statement execute function private.enforce_row_limit(200, 'professional_id');
create trigger checkin_questions_limit after insert on public.checkin_questions
referencing new table as inserted for each statement execute function private.enforce_row_limit(300, 'template_id');

-- Registro del cliente
create trigger workout_logs_day_limit after insert on public.workout_logs
referencing new table as inserted for each statement execute function private.enforce_row_limit(20, 'client_id', 'local_date');
create trigger progress_photos_day_limit after insert on public.progress_photos
referencing new table as inserted for each statement execute function private.enforce_row_limit(30, 'client_id', 'local_date');
create trigger progress_photos_limit after insert on public.progress_photos
referencing new table as inserted for each statement execute function private.enforce_row_limit(3000, 'client_id');
create trigger reminders_limit after insert on public.reminders
referencing new table as inserted for each statement execute function private.enforce_row_limit(20, 'user_id');

-- 2. Planes por hora -------------------------------------------------------------------------------------------------------------------------------
-- Asignar, duplicar y guardar como plantilla copian un árbol entero de una llamada. Un trigger en `plans` cubre las tres y el alta de un plan vacío,
-- sin volver a crear esas funciones. Sin sesión (la semilla, un job) no cuenta.
create function private.limit_new_plans() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    perform private.hit_rate_limit('new_plan', 300, interval '1 hour');
  end if;
  return null;
end;
$$;
revoke all on function private.limit_new_plans() from public, anon, authenticated;
create trigger plans_hourly_limit before insert on public.plans
for each statement execute function private.limit_new_plans();

-- 3. Los archivos de las fotos ---------------------------------------------------------------------------------------------------------------------
-- El archivo se sube ANTES que su fila, y uno sin fila no lo ve el tope de arriba. Una política restrictiva se suma a la que ya hay (013) sin
-- tocarla: 60 archivos al día y 3300 en total por carpeta, algo más que las filas, para que quien use la app se encuentre antes con
-- `limit_reached`, que tiene un texto claro, que con el rechazo de Storage, que no lo tiene.
create function private.has_photo_storage_left() returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) < 3300 and count(*) filter (where f.created_at > now() - interval '1 day') < 60
  from (
    select o.created_at
    from storage.objects o
    where o.bucket_id = 'progress-photos'
      -- Lo que empieza por «<id>/»: «0» es el carácter que va detrás de «/». Así usa el índice (bucket_id, name) de Storage.
      and o.name collate "C" >= (select auth.uid())::text || '/'
      and o.name collate "C" < (select auth.uid())::text || '0'
    limit 3300
  ) f;
$$;
revoke all on function private.has_photo_storage_left() from public, anon;
grant execute on function private.has_photo_storage_left() to authenticated;

create policy progress_photos_objects_quota on storage.objects
  as restrictive
  for insert to authenticated
  with check (bucket_id <> 'progress-photos' or (select private.has_photo_storage_left()));

-- 4. Los móviles de cada uno -------------------------------------------------------------------------------------------------------------------------
-- Aquí un error dejaría sin avisos a quien reinstala la app muchas veces (cada instalación es un token nuevo). En vez de rechazar el último, se
-- quedan los 10 vistos más recientemente.
create function private.keep_latest_push_tokens() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.push_tokens t
  where t.id in (
    select r.id
    from (
      select p.id, row_number() over (
        partition by p.user_id
        order by (p.revoked_at is null and p.invalidated_at is null) desc, p.last_seen_at desc, p.created_at desc, p.id
      ) as n
      from public.push_tokens p
      where p.user_id in (select i.user_id from inserted i)
    ) r
    where r.n > 10
  );
  return null;
end;
$$;
revoke all on function private.keep_latest_push_tokens() from public, anon, authenticated;
create trigger push_tokens_keep_latest after insert on public.push_tokens
referencing new table as inserted for each statement execute function private.keep_latest_push_tokens();
