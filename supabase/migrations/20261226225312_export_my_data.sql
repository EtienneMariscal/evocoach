-- T9.6 · Migración 040: exportar los datos de la propia cuenta (art. 20 del RGPD; ADR 0091).
--
--   request_data_export()       cualquiera con sesión   la exportación vigente, o una nueva si no hay
--   export_my_data()            cualquiera con sesión   todos sus datos, en un JSON
--   data_export_photos()        su dueño                las fotos que van en el siguiente archivo
--   advance_data_export()       service_role            anota un archivo ya subido y, si era el último, la da por lista
--
-- Las llama la Edge Function `export-my-data`, que hace los .zip y los sube al bucket privado `exports`. Con la sesión de quien pide, salvo
-- `advance_data_export`: que un archivo existe solo lo puede decir quien lo ha subido.
--
-- Decisiones:
--   * Varios archivos y no uno: el primero son los datos; los siguientes, las fotos, de 25 MiB en 25 MiB. Un proceso de una Edge Function tiene 256 MB de
--     memoria y 2 s de CPU, y un archivo de Storage, 50 MB en el plan gratuito: las fotos de un año ya no cabrían. Se hace UNO por llamada, y si se
--     corta a medias, la siguiente llamada sigue por donde iba.
--   * Las fotos se reparten con un cursor (la última incluida) y no por páginas: subir o borrar una foto mientras se prepara no repite ni se salta otra.
--   * Una exportación vigente por persona. Lista, vale 24 horas; a medias, otras 24 (sus datos se quedan viejos). Mientras vale no se hace otra.
--   * Sus archivos sobran en cuanto caduca, aunque la fila siga: son una copia de todos sus datos de salud. Los borra el barrido diario (038). La fila
--     la quitará T9.9.
--   * Cada quien exporta lo SUYO. El cliente: su perfil, su registro, sus fotos, sus check-ins (con lo que le contestaron) y los planes que ha visto (no
--     los borradores). El profesional: su perfil, su biblioteca, sus plantillas y sus cuestionarios; de sus clientes, solo cuántos vínculos ha tenido
--     y cuándo: los datos de salud y los planes de un cliente los exporta el cliente.
--   * No sale nada que sirva para suplantar un dispositivo (`expo_token`) ni las columnas internas de los avisos.
--   * Una tabla nueva de `public` tiene que entrar aquí o en la lista de excepciones de la prueba 052, que falla si no.

-- 1. La fila: por dónde va --------------------------------------------------------------------------------------------------------------------
alter table public.data_exports
  add column files smallint not null default 0,
  add column last_photo_id uuid,
  add constraint data_exports_files_valid check (files >= 0);
comment on column public.data_exports.files is 'Archivos ya subidos: `{user_id}/{id}.zip` (los datos) y, desde el segundo, `{user_id}/{id}-N.zip` (las fotos).';
comment on column public.data_exports.last_photo_id is 'La última foto incluida: el archivo siguiente empieza después. Sin clave ajena: puede borrarse mientras tanto.';

-- 2. Pedirla --------------------------------------------------------------------------------------------------------------------------------------
create function private.request_data_export()
returns table (id uuid, user_id uuid, files smallint, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  -- El perfil hace de cerrojo: dos móviles a la vez no crean dos.
  perform 1 from public.profiles p where p.id = v_uid for no key update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select e.id into v_id
  from public.data_exports e
  where e.user_id = v_uid
    and (e.expires_at > now() or (e.ready_at is null and e.requested_at > now() - interval '24 hours'))
  order by e.requested_at desc
  limit 1;
  if v_id is null then
    delete from public.data_exports e where e.user_id = v_uid and e.ready_at is null;
    insert into public.data_exports (user_id) values (v_uid) returning data_exports.id into v_id;
  end if;
  return query select e.id, e.user_id, e.files, e.expires_at from public.data_exports e where e.id = v_id;
end;
$$;

-- 3. Los datos ------------------------------------------------------------------------------------------------------------------------------------
-- Cada clave de `tables` es el nombre de su tabla y cada fila va entera: una columna nueva sale sola.
create function private.export_my_data() returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.user_role;
  v_account jsonb;
  v_tables jsonb;
  v_plans uuid[];
begin
  select p.role, jsonb_build_object('email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at)
  into v_role, v_account
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = v_uid;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.hit_rate_limit('export_my_data', 10, interval '1 hour');

  v_tables := jsonb_build_object(
    'profiles', (select jsonb_agg(to_jsonb(t)) from public.profiles t where t.id = v_uid),
    'consents', (select jsonb_agg(to_jsonb(t) order by t.id) from public.consents t where t.user_id = v_uid),
    'access_logs', (
      select jsonb_agg(to_jsonb(t) || jsonb_build_object('actor_name', a.full_name) order by t.id)
      from public.access_logs t
      left join public.profiles a on a.id = t.actor_id
      where t.subject_id = v_uid
    ),
    'deletion_requests', (select jsonb_agg(to_jsonb(t) order by t.requested_at) from public.deletion_requests t where t.user_id = v_uid),
    'data_exports', (select jsonb_agg(to_jsonb(t) order by t.requested_at) from public.data_exports t where t.user_id = v_uid),
    'push_tokens', (select jsonb_agg(to_jsonb(t) - 'expo_token' order by t.created_at) from public.push_tokens t where t.user_id = v_uid),
    'notification_preferences', (select jsonb_agg(to_jsonb(t) order by t.kind) from public.notification_preferences t where t.user_id = v_uid),
    'reminders', (select jsonb_agg(to_jsonb(t) order by t.created_at) from public.reminders t where t.user_id = v_uid),
    'notifications', (
      select jsonb_agg(
        to_jsonb(t) - array['payload', 'dedupe_key', 'expo_ticket_id', 'error', 'claimed_at', 'attempts'] order by t.created_at, t.id
      )
      from public.notifications t
      where t.user_id = v_uid
    )
  );

  if v_role = 'client' then
    -- Los que ha podido ver, como en la app: ningún borrador.
    v_plans := array(select p.id from public.plans p where p.client_id = v_uid and p.status <> 'draft');
    v_tables := v_tables || jsonb_build_object(
      'client_profiles', (select jsonb_agg(to_jsonb(t)) from public.client_profiles t where t.user_id = v_uid),
      'client_links', (
        select jsonb_agg(to_jsonb(t) || jsonb_build_object('professional_name', p.full_name) order by t.created_at)
        from public.client_links t
        left join public.profiles p on p.id = t.professional_id
        where t.client_id = v_uid
      ),
      'client_activity', (select jsonb_agg(to_jsonb(t)) from public.client_activity t where t.client_id = v_uid),
      'meal_completions', (select jsonb_agg(to_jsonb(t) order by t.local_date, t.id) from public.meal_completions t where t.client_id = v_uid),
      'workout_logs', (select jsonb_agg(to_jsonb(t) order by t.local_date, t.id) from public.workout_logs t where t.client_id = v_uid),
      'workout_set_logs', (
        select jsonb_agg(to_jsonb(t) order by t.workout_log_id, t.exercise_name, t.set_index, t.id)
        from public.workout_set_logs t
        where t.client_id = v_uid
      ),
      'body_measurements', (select jsonb_agg(to_jsonb(t) order by t.local_date, t.id) from public.body_measurements t where t.client_id = v_uid),
      'progress_photos', (select jsonb_agg(to_jsonb(t) order by t.id) from public.progress_photos t where t.client_id = v_uid),
      'checkins', (select jsonb_agg(to_jsonb(t) order by t.due_on, t.id) from public.checkins t where t.client_id = v_uid),
      'checkin_answers', (select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.checkin_answers t where t.client_id = v_uid)
    );
  elsif v_role = 'professional' then
    v_plans := array(select p.id from public.plans p where p.professional_id = v_uid and p.client_id is null);
    v_tables := v_tables || jsonb_build_object(
      'professional_profiles', (select jsonb_agg(to_jsonb(t)) from public.professional_profiles t where t.user_id = v_uid),
      'invitations', (select jsonb_agg(to_jsonb(t) - 'redeemed_by' order by t.created_at) from public.invitations t where t.professional_id = v_uid),
      -- Sin decir de quién: es un dato de esa persona.
      'client_links', (
        select jsonb_agg(
          jsonb_build_object('id', t.id, 'status', t.status, 'started_at', t.started_at, 'ended_at', t.ended_at) order by t.created_at
        )
        from public.client_links t
        where t.professional_id = v_uid
      ),
      'foods', (select jsonb_agg(to_jsonb(t) order by t.name, t.id) from public.foods t where t.owner_id = v_uid),
      'food_portions', (
        select jsonb_agg(to_jsonb(t) order by t.food_id, t.label)
        from public.food_portions t
        join public.foods f on f.id = t.food_id
        where f.owner_id = v_uid
      ),
      'exercises', (select jsonb_agg(to_jsonb(t) order by t.name, t.id) from public.exercises t where t.owner_id = v_uid),
      'checkin_templates', (select jsonb_agg(to_jsonb(t) order by t.created_at) from public.checkin_templates t where t.professional_id = v_uid),
      'checkin_questions', (
        select jsonb_agg(to_jsonb(t) order by t.template_id, t.position)
        from public.checkin_questions t
        join public.checkin_templates c on c.id = t.template_id
        where c.professional_id = v_uid
      )
    );
  end if;

  if v_role is not null then
    v_tables := v_tables || jsonb_build_object(
      'plans', (select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.plans t where t.id = any (v_plans)),
      'plan_days', (select jsonb_agg(to_jsonb(t) order by t.plan_id, t.position) from public.plan_days t where t.plan_id = any (v_plans)),
      'diet_meals', (select jsonb_agg(to_jsonb(t) order by t.plan_day_id, t.position) from public.diet_meals t where t.plan_id = any (v_plans)),
      'diet_meal_items', (select jsonb_agg(to_jsonb(t) order by t.meal_id, t.position) from public.diet_meal_items t where t.plan_id = any (v_plans)),
      'routine_exercises', (select jsonb_agg(to_jsonb(t) order by t.plan_day_id, t.position) from public.routine_exercises t where t.plan_id = any (v_plans))
    );
  end if;

  return jsonb_build_object(
    'version', 1,
    'generated_at', now(),
    'account', v_account,
    -- Una tabla sin filas sale como lista vacía, no como nulo: «no hay nada» también es una respuesta.
    'tables', (select jsonb_object_agg(e.key, case when e.value = 'null'::jsonb then '[]'::jsonb else e.value end) from jsonb_each(v_tables) e)
  );
end;
$$;

-- 4. Las fotos del siguiente archivo --------------------------------------------------------------------------------------------------------------------
-- El tamaño es el del archivo guardado, no el que declara la fila; `stored` es falso si ya no hay archivo. La primera va siempre: si no, una demasiado grande la
-- dejaría parada. Con límite: cada archivo baja y sube hasta 25 MiB.
create function private.data_export_photos(p_export_id uuid)
returns table (photo_id uuid, storage_path text, local_date date, pose public.photo_pose, stored boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('export_my_photos', 120, interval '1 hour');
  return query
  with candidates as (
    select
      p.id,
      p.storage_path,
      p.local_date,
      p.pose,
      o.id is not null as stored,
      row_number() over (order by p.id) as place,
      sum(coalesce((o.metadata ->> 'size')::bigint, 0)) over (order by p.id) as total
    from public.data_exports e
    join public.progress_photos p
      on p.client_id = e.user_id and p.created_at <= e.requested_at and (e.last_photo_id is null or p.id > e.last_photo_id)
    left join storage.objects o on o.bucket_id = 'progress-photos' and o.name = p.storage_path
    where e.id = p_export_id and e.user_id = (select auth.uid()) and e.files >= 1
  )
  select c.id, c.storage_path, c.local_date, c.pose, c.stored
  from candidates c
  where c.place = 1 or (c.total <= 26214400 and c.place <= 100)
  order by c.id;
end;
$$;

-- 5. Un archivo más ---------------------------------------------------------------------------------------------------------------------------------------
-- `p_files` son los que había cuando se empezó a preparar: si otro móvil se ha adelantado, no cuenta dos veces. `p_uploaded` es falso si a ninguna de esas
-- fotos le quedaba archivo: se pasa a las siguientes sin subir nada.
create function private.advance_data_export(p_export_id uuid, p_files smallint, p_last_photo_id uuid, p_uploaded boolean)
returns table (files smallint, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.data_exports e
  set files = e.files + case when p_uploaded then 1 else 0 end,
      last_photo_id = coalesce(p_last_photo_id, e.last_photo_id)
  where e.id = p_export_id and e.ready_at is null and e.files = p_files;
  update public.data_exports e
  set ready_at = now(),
      storage_path = e.user_id::text || '/' || e.id::text || '.zip',
      expires_at = now() + interval '24 hours'
  where e.id = p_export_id
    and e.ready_at is null
    and e.files >= 1
    and not exists (
      select 1
      from public.progress_photos p
      where p.client_id = e.user_id and p.created_at <= e.requested_at and (e.last_photo_id is null or p.id > e.last_photo_id)
    );
  return query select e.files, e.expires_at from public.data_exports e where e.id = p_export_id;
end;
$$;

-- 6. Lo que ve la API ---------------------------------------------------------------------------------------------------------------------------------------
create function public.request_data_export()
returns table (id uuid, user_id uuid, files smallint, expires_at timestamptz)
language sql volatile security invoker set search_path = ''
as $$ select * from private.request_data_export() $$;
create function public.export_my_data() returns jsonb
language sql volatile security invoker set search_path = ''
as $$ select private.export_my_data() $$;
create function public.data_export_photos(p_export_id uuid)
returns table (photo_id uuid, storage_path text, local_date date, pose public.photo_pose, stored boolean)
language sql volatile security invoker set search_path = ''
as $$ select * from private.data_export_photos(p_export_id) $$;
create function public.advance_data_export(p_export_id uuid, p_files smallint, p_last_photo_id uuid, p_uploaded boolean)
returns table (files smallint, expires_at timestamptz)
language sql volatile security invoker set search_path = ''
as $$ select * from private.advance_data_export(p_export_id, p_files, p_last_photo_id, p_uploaded) $$;

revoke all on function private.request_data_export() from public, anon;
revoke all on function private.export_my_data() from public, anon;
revoke all on function private.data_export_photos(uuid) from public, anon;
revoke all on function public.request_data_export() from public, anon;
revoke all on function public.export_my_data() from public, anon;
revoke all on function public.data_export_photos(uuid) from public, anon;
grant execute on function private.request_data_export() to authenticated;
grant execute on function private.export_my_data() to authenticated;
grant execute on function private.data_export_photos(uuid) to authenticated;
grant execute on function public.request_data_export() to authenticated;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.data_export_photos(uuid) to authenticated;
revoke all on function private.advance_data_export(uuid, smallint, uuid, boolean) from public, anon, authenticated;
revoke all on function public.advance_data_export(uuid, smallint, uuid, boolean) from public, anon, authenticated;
grant execute on function private.advance_data_export(uuid, smallint, uuid, boolean) to service_role;
grant execute on function public.advance_data_export(uuid, smallint, uuid, boolean) to service_role;

comment on function public.request_data_export() is
  'La exportación vigente de quien llama (lista, o a medias) o una nueva. Errores: forbidden.';
comment on function public.export_my_data() is
  'Todos los datos de quien llama, por tabla. No incluye los de sus clientes. Errores: forbidden, rate_limited (10 por hora).';
comment on function public.data_export_photos(uuid) is
  'Las fotos propias que van en el siguiente archivo de una exportación a medias (hasta 25 MiB). Vacía si no es suya o no quedan. Errores: rate_limited (120 por hora).';
comment on function public.advance_data_export(uuid, smallint, uuid, boolean) is
  'Anota un archivo de una exportación y la da por lista si no quedan fotos. Solo la Edge Function export-my-data.';

-- 7. Los archivos caducados sobran -----------------------------------------------------------------------------------------------------------------------------
-- Igual que en la 038 salvo la condición de `exports`: respalda un archivo la fila de SU exportación (los de fotos llevan `-N`) mientras no haya caducado. Uno a
-- medias no tiene caducidad, así que sobra a las 24 horas de subirse: su exportación ya no vale.
create or replace function private.orphan_storage_objects(p_limit integer default 100, p_now timestamptz default now())
returns table (bucket_id text, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  return query
  select o.bucket_id, o.name
  from storage.objects o
  where o.created_at <= p_now - interval '24 hours'
    and (
      (o.bucket_id = 'progress-photos' and not exists (select 1 from public.progress_photos p where p.storage_path = o.name))
      or (
        o.bucket_id = 'exports'
        and not exists (
          select 1
          from public.data_exports e
          where o.name ~ ('^' || e.user_id::text || '/' || e.id::text || '(-[0-9]+)?\.zip$')
            and e.expires_at > p_now
        )
      )
    )
  order by o.created_at, o.bucket_id, o.name
  limit p_limit;
end;
$$;
comment on function private.orphan_storage_objects(integer, timestamptz) is
  'Archivos de Storage que sobran, subidos hace más de 24 horas: fotos sin fila y exportaciones sin fila o caducadas, los más antiguos primero. Solo los lista: los borra la Edge Function purge-orphans.';
