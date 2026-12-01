-- T1.8 · Migración 009: check-ins (checkin_templates, checkin_questions, checkins, checkin_answers) y las columnas de
-- asignación de client_links, con RLS y triggers.
--
-- Cómo funciona un check-in: el profesional diseña una plantilla de preguntas y la asigna a un cliente con un día de la
-- semana (columnas nuevas de client_links); un job (T7.8) crea cada semana el check-in `pending` del cliente; el cliente lo
-- responde y lo envía (RPC `submit_checkin`, T6.5: inserta las respuestas y pasa el check-in a `submitted`); el profesional lo
-- revisa y deja su comentario (RPC `review_checkin`, T7.10: `reviewed`).
--
-- Quién hace qué (los GRANT por columna lo hacen cumplir; RLS decide qué filas):
--   * Profesional: crea y edita sus plantillas y añade preguntas. Las plantillas se archivan, no se borran; las preguntas son
--     SOLO-AÑADIR: editar una pregunta es archivar la anterior y crear otra (las respuestas históricas siguen siendo de la
--     pregunta original); lo único que cambia de una pregunta es su posición y su archivado, que es de un solo sentido. Lee los
--     check-ins y las respuestas que le llegan de clientes con vínculo activo.
--   * Cliente: LEE sus plantillas y preguntas (las de sus check-ins y la asignada en su vínculo activo), sus check-ins y sus
--     respuestas, aunque el vínculo termine: son sus datos. No escribe nada por la API.
--   * checkins y checkin_answers los escriben el job y las RPC (SECURITY DEFINER, o `postgres`): la API solo lee. Esta migración
--     garantiza lo que hay que cumplir escriba quien escriba: un check-in nace `pending`, de un profesional con vínculo activo
--     con el cliente y con una plantilla suya; sigue el ciclo pending → submitted → reviewed y no vuelve atrás; sus claves no
--     cambian; no se envía sin las respuestas obligatorias; una respuesta es de una pregunta de su plantilla, encaja con el tipo
--     y la configuración de la pregunta y solo se escribe mientras el check-in está pendiente; enviarlo anota la actividad del
--     cliente (`client_activity.last_checkin_at`).
--   * `service_role` no recibe nada: el job corre como `postgres` y ninguna otra tarea suya toca estas tablas todavía.
--
-- Historial del cliente (como en la migración 008): `checkins.professional_id` y `.template_id` y `checkin_answers.question_id`
-- van SIN clave foránea, y cada respuesta guarda el texto y el tipo de su pregunta. Así el historial del cliente sobrevive a que
-- el profesional se dé de baja (sus plantillas y preguntas se borran en cascada con él, ver T9.4). Un trigger comprueba las
-- referencias al crear. La referencia queda sin resolver después del borrado.
--
-- Un check-in lleva el profesional al que va dirigido: un profesional con un vínculo nuevo NO lee los check-ins dirigidos a otro
-- (a diferencia del registro de la migración 008, donde la decisión sigue abierta; anotada allí).
--
-- Con `auth.uid()` informado (una RPC llamada por un usuario), los triggers comprueban además que quien escribe una respuesta
-- es el cliente dueño del check-in y que solo el cliente envía y solo el profesional revisa; el job corre como `postgres`, sin
-- usuario. Las respuestas bloquean la fila del check-in para que una respuesta no entre en uno que otra sesión acaba de enviar.
--
-- Pendiente: T6.5 (`submit_checkin`: exigir además vínculo activo, que aquí no se comprueba al responder: tras `end_link` el
-- cliente puede responder un check-in pendiente; `end_link` y T9.4 deberían cancelar los pendientes), T7.7 (RPC que asigna plantilla y día en el vínculo: client_links sigue siendo de solo
-- lectura para la API), T7.8 (job que crea los check-ins), T7.10 (`review_checkin`), T9.4 (borrado de cuenta), T10.5 (tope de
-- plantillas, preguntas y respuestas; los extremos de una pregunta numérica van acotados a lo que cabe en la respuesta). La
-- `step` de una pregunta numérica es una indicación para la pantalla: solo se exige que no baje de 0,0001. Una plantilla
-- archivada se puede restaurar; una pregunta archivada, no. Tras borrar al profesional, un check-in pendiente del cliente queda sin
-- plantilla ni preguntas (no se puede responder); el cliente conserva lo ya respondido y no lee el `config` de lo borrado.
-- Pendiente además (migración 008): en los registros del cliente, un `client_updated_at` explícitamente NULL se convierte en
-- 2000-01-01 en vez de fallar (`greatest` ignora el NULL); hay que reemplazar sus cuatro funciones `prepare_*` como aquí.

-- 1. Funciones auxiliares -------------------------------------------------------------------------------------
-- ¿Es válida la configuración de una pregunta de este tipo? Cada tipo admite solo sus claves:
--   scale, yes_no  {} (la escala es siempre de 1 a 10)
--   number         min, max (números de menos de 100 000 000 en valor absoluto: caben en la respuesta), step (número de
--                  0,0001 o más) y unit (texto de 1 a 20); min <= max
--   single_choice, multi_choice   options (de 2 a 20 textos distintos de 1 a 80 caracteres)
--   text           max_length (entero de 1 a 2000)
-- Un CHECK la usa: los roles que escriben necesitan EXECUTE.
create function private.is_valid_question_config(p_type public.question_type, p_config jsonb) returns boolean
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  v_keys text[];
  v_options jsonb;
begin
  if p_config is null or pg_catalog.jsonb_typeof(p_config) <> 'object' then
    return false;
  end if;
  v_keys := array(select k from pg_catalog.jsonb_object_keys(p_config) as k);
  if p_type in ('scale', 'yes_no') then
    return pg_catalog.cardinality(v_keys) = 0;
  elsif p_type = 'text' then
    if not v_keys <@ array['max_length']::text[] then
      return false;
    end if;
    return not p_config ? 'max_length'
      or (pg_catalog.jsonb_typeof(p_config -> 'max_length') = 'number'
        and (p_config ->> 'max_length') ~ '^[0-9]{1,4}$'
        and (p_config ->> 'max_length')::integer between 1 and 2000);
  elsif p_type = 'number' then
    if not v_keys <@ array['min', 'max', 'step', 'unit']::text[] then
      return false;
    end if;
    if p_config ? 'min' and pg_catalog.jsonb_typeof(p_config -> 'min') <> 'number' then
      return false;
    end if;
    if p_config ? 'max' and pg_catalog.jsonb_typeof(p_config -> 'max') <> 'number' then
      return false;
    end if;
    if p_config ? 'min' and pg_catalog.abs((p_config ->> 'min')::numeric) >= 100000000 then
      return false;
    end if;
    if p_config ? 'max' and pg_catalog.abs((p_config ->> 'max')::numeric) >= 100000000 then
      return false;
    end if;
    if p_config ? 'step' and (pg_catalog.jsonb_typeof(p_config -> 'step') <> 'number' or (p_config ->> 'step')::numeric < 0.0001) then
      return false;
    end if;
    if p_config ? 'min' and p_config ? 'max' and (p_config ->> 'min')::numeric > (p_config ->> 'max')::numeric then
      return false;
    end if;
    if p_config ? 'unit' and (
      pg_catalog.jsonb_typeof(p_config -> 'unit') <> 'string'
      or pg_catalog.char_length(p_config ->> 'unit') not between 1 and 20
      or not private.is_visible_text(p_config ->> 'unit')
    ) then
      return false;
    end if;
    return true;
  elsif p_type in ('single_choice', 'multi_choice') then
    if v_keys <> array['options']::text[] then
      return false;
    end if;
    v_options := p_config -> 'options';
    if pg_catalog.jsonb_typeof(v_options) <> 'array' or pg_catalog.jsonb_array_length(v_options) not between 2 and 20 then
      return false;
    end if;
    return not exists (
        select 1 from pg_catalog.jsonb_array_elements(v_options) as e
        where pg_catalog.jsonb_typeof(e) <> 'string'
          or pg_catalog.char_length(e #>> '{}') not between 1 and 80
          or not private.is_visible_text(e #>> '{}')
      )
      and (select pg_catalog.count(distinct e #>> '{}') from pg_catalog.jsonb_array_elements(v_options) as e)
        = pg_catalog.jsonb_array_length(v_options);
  end if;
  return false;
end;
$$;
revoke all on function private.is_valid_question_config(public.question_type, jsonb) from public, anon;
grant execute on function private.is_valid_question_config(public.question_type, jsonb) to authenticated, service_role;

-- 2. checkin_templates ------------------------------------------------------------------------------------------
create table public.checkin_templates (
  id uuid primary key default gen_random_uuid(),
  -- Si el profesional se borra, se borran sus plantillas (y sus preguntas): los check-ins ya hechos conservan las respuestas.
  professional_id uuid not null references public.professional_profiles (user_id) on delete cascade,
  name text not null,
  -- La plantilla que se propone por defecto al asignar: como mucho una activa por profesional.
  is_default boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint checkin_templates_name_valid check (char_length(name) between 1 and 120 and private.is_visible_text(name)),
  constraint checkin_templates_default_not_archived check (not (is_default and archived_at is not null)),
  -- Destino de la clave foránea compuesta de client_links: una plantilla de este profesional.
  constraint checkin_templates_id_professional_key unique (id, professional_id)
);
comment on table public.checkin_templates is 'Plantillas de check-in de un profesional (un conjunto de preguntas). Se archivan, no se borran.';

create index checkin_templates_professional_idx on public.checkin_templates (professional_id);
create unique index checkin_templates_one_default on public.checkin_templates (professional_id) where is_default;

-- El dueño de una plantilla no cambia.
create function private.protect_checkin_template() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.professional_id is distinct from old.professional_id
    or new.created_at is distinct from old.created_at then
    raise exception 'checkin template owner is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_checkin_template() from public, anon, authenticated;

create trigger checkin_templates_protect
before update on public.checkin_templates
for each row execute function private.protect_checkin_template();

-- 3. checkins (la tabla va antes que las funciones que la leen) ---------------------------------------------------
create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  -- Fija el rol del cliente: la clave foránea compuesta exige un perfil con rol 'client' (como en la migración 003).
  client_role public.user_role not null default 'client' check (client_role = 'client'),
  -- Profesional al que va dirigido y plantilla que lo origina: sin clave foránea, ver la cabecera.
  professional_id uuid not null,
  template_id uuid not null,
  -- Día (del cliente) en que toca.
  due_on date not null,
  status public.checkin_status not null default 'pending',
  submitted_at timestamptz,
  reviewed_at timestamptz,
  professional_feedback text,
  client_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint checkins_client_fkey foreign key (client_id, client_role)
    references public.profiles (id, role) on delete cascade,
  -- Un check-in por cliente y día.
  constraint checkins_client_due_key unique (client_id, due_on),
  -- Destino de la clave foránea compuesta de las respuestas.
  constraint checkins_id_parties_key unique (id, client_id, professional_id),
  constraint checkins_due_range check (due_on between date '2000-01-01' and date '2100-12-31'),
  -- Pendiente: sin enviar ni revisar. Enviado: enviado y sin revisar. Revisado: enviado y revisado después.
  constraint checkins_status_times check (
    (status = 'pending' and submitted_at is null and reviewed_at is null)
    or (status = 'submitted' and submitted_at is not null and reviewed_at is null)
    or (status = 'reviewed' and submitted_at is not null and reviewed_at is not null and reviewed_at >= submitted_at)
  ),
  -- El comentario solo existe en un check-in revisado.
  constraint checkins_feedback_valid check (
    professional_feedback is null
    or (status = 'reviewed' and char_length(professional_feedback) between 1 and 2000 and private.is_visible_text(professional_feedback))
  )
);
comment on table public.checkins is 'Check-ins de los clientes (pending, submitted, reviewed). Los crea el job y los envía y revisa una RPC: la API solo lee.';

create index checkins_professional_status_due_idx on public.checkins (professional_id, status, due_on);

-- 4. checkin_questions --------------------------------------------------------------------------------------------
create table public.checkin_questions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.checkin_templates (id) on delete cascade,
  position integer not null,
  type public.question_type not null,
  label text not null,
  help text,
  required boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint checkin_questions_position_range check (position >= 0),
  constraint checkin_questions_label_valid check (char_length(label) between 1 and 200 and private.is_visible_text(label)),
  constraint checkin_questions_help_length check (help is null or (char_length(help) between 1 and 500 and private.is_visible_text(help))),
  constraint checkin_questions_config_valid check (private.is_valid_question_config(type, config))
);
comment on table public.checkin_questions is 'Preguntas de una plantilla de check-in. Solo se añaden: editar una es archivarla y crear otra.';

create index checkin_questions_template_position_idx on public.checkin_questions (template_id, position);

-- Solo-añadir: el contenido de una pregunta no cambia nunca (las respuestas ya dadas son de esa pregunta); solo su posición y su
-- archivado, que es de un solo sentido.
create function private.protect_checkin_question() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.template_id is distinct from old.template_id
    or new.type is distinct from old.type
    or new.label is distinct from old.label
    or new.help is distinct from old.help
    or new.required is distinct from old.required
    or new.config is distinct from old.config
    or new.created_at is distinct from old.created_at then
    raise exception 'checkin question content is immutable' using errcode = '42501';
  end if;
  if old.archived_at is not null and new.archived_at is distinct from old.archived_at then
    raise exception 'archived checkin question cannot be restored' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_checkin_question() from public, anon, authenticated;

create trigger checkin_questions_protect
before update on public.checkin_questions
for each row execute function private.protect_checkin_question();

-- 5. checkin_answers ----------------------------------------------------------------------------------------------
create table public.checkin_answers (
  id uuid primary key default gen_random_uuid(),
  checkin_id uuid not null,
  -- Los dos los copia el trigger de abajo del check-in; la clave foránea compuesta los mantiene coherentes.
  client_id uuid not null,
  professional_id uuid not null,
  -- Pregunta de la plantilla del check-in (sin clave foránea, ver la cabecera) y copia de su texto y su tipo.
  question_id uuid not null,
  question_label text not null,
  question_type public.question_type not null,
  -- Exactamente uno, según el tipo: escala y número → value_number; sí/no (booleano) y opción múltiple (lista de textos) →
  -- value_json; opción única y texto → value_text.
  value_number numeric(12, 4),
  value_text text,
  value_json jsonb,
  created_at timestamptz not null default now(),
  constraint checkin_answers_checkin_fkey foreign key (checkin_id, client_id, professional_id)
    references public.checkins (id, client_id, professional_id) on delete cascade,
  -- Una respuesta por pregunta y check-in.
  constraint checkin_answers_natural_key unique (checkin_id, question_id),
  constraint checkin_answers_label_valid check (char_length(question_label) between 1 and 200),
  constraint checkin_answers_text_length check (value_text is null or char_length(value_text) <= 2000),
  constraint checkin_answers_one_value check (num_nonnulls(value_number, value_text, value_json) = 1),
  constraint checkin_answers_value_type check (
    case question_type
      when 'scale' then value_number is not null and value_number between 1 and 10 and value_number = trunc(value_number)
      when 'number' then value_number is not null and value_number <> 'NaN'::numeric
      when 'yes_no' then value_json is not null and jsonb_typeof(value_json) = 'boolean'
      when 'single_choice' then value_text is not null
      when 'multi_choice' then value_json is not null and jsonb_typeof(value_json) = 'array'
      when 'text' then value_text is not null
      else false
    end
  )
);
comment on table public.checkin_answers is 'Respuestas de un check-in, con copia del texto y el tipo de cada pregunta. Las escribe la RPC de envío: la API solo lee.';

-- Los predicados de lectura de la RLS filtran por cliente o por profesional.
create index checkin_answers_client_idx on public.checkin_answers (client_id);
create index checkin_answers_professional_idx on public.checkin_answers (professional_id);

-- 6. client_links: plantilla y día del check-in --------------------------------------------------------------------
-- Las deja pendientes la migración 003. La API sigue sin escribir client_links: la RPC de T7.7 las asigna. La plantilla tiene
-- que ser del profesional del vínculo (clave foránea compuesta); si se borra, el vínculo se queda sin plantilla.
alter table public.client_links
  add column checkin_template_id uuid,
  add column checkin_weekday smallint,
  add constraint client_links_checkin_weekday_range check (checkin_weekday is null or checkin_weekday between 1 and 7),
  add constraint client_links_checkin_template_fkey foreign key (checkin_template_id, professional_id)
    references public.checkin_templates (id, professional_id) on delete set null (checkin_template_id);
create index client_links_checkin_template_idx on public.client_links (checkin_template_id) where checkin_template_id is not null;

-- 7. Funciones y triggers que leen varias tablas ------------------------------------------------------------------
-- Plantillas que el usuario actual lee COMO CLIENTE: las de sus check-ins (también los pasados, para verlos) y la asignada en su
-- vínculo activo. SECURITY DEFINER para que las políticas no dependan de las de checkins ni client_links; devuelve un conjunto
-- para que Postgres lo evalúe una vez por consulta.
create function private.my_client_template_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.template_id
  from public.checkins c
  where c.client_id = (select auth.uid())
  union
  select l.checkin_template_id
  from public.client_links l
  where l.client_id = (select auth.uid()) and l.status = 'active' and l.checkin_template_id is not null;
$$;
revoke all on function private.my_client_template_ids() from public, anon;
grant execute on function private.my_client_template_ids() to authenticated;

-- Plantillas cuyas PREGUNTAS lee el usuario actual: las suyas como profesional y las que lee como cliente.
create function private.my_template_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id
  from public.checkin_templates t
  where t.professional_id = (select auth.uid())
  union
  select private.my_client_template_ids();
$$;
revoke all on function private.my_template_ids() from public, anon;
grant execute on function private.my_template_ids() to authenticated;

-- Plantillas que el usuario actual puede ESCRIBIR (añadir preguntas): las suyas, no archivadas.
create function private.my_editable_template_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id
  from public.checkin_templates t
  where t.professional_id = (select auth.uid()) and t.archived_at is null;
$$;
revoke all on function private.my_editable_template_ids() from public, anon;
grant execute on function private.my_editable_template_ids() to authenticated;

-- Lo que se cumple al crear y al cambiar un check-in, lo escriba quien lo escriba (el job, una RPC, `postgres`).
create function private.prepare_checkin() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'checkin must start pending' using errcode = '23514';
    end if;
    -- El profesional tiene vínculo activo con el cliente y la plantilla es suya.
    if not exists (
      select 1 from public.client_links l
      where l.client_id = new.client_id and l.professional_id = new.professional_id and l.status = 'active'
    ) then
      raise exception 'checkin link not available' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.checkin_templates t
      where t.id = new.template_id and t.professional_id = new.professional_id
    ) then
      raise exception 'checkin template not available' using errcode = '42501';
    end if;
  else
    if new.id is distinct from old.id
      or new.client_id is distinct from old.client_id
      or new.professional_id is distinct from old.professional_id
      or new.template_id is distinct from old.template_id
      or new.due_on is distinct from old.due_on then
      raise exception 'checkin key is immutable' using errcode = '42501';
    end if;
    if new.status is distinct from old.status and not (
      (old.status = 'pending' and new.status = 'submitted')
      or (old.status = 'submitted' and new.status = 'reviewed')
    ) then
      raise exception 'invalid checkin status transition' using errcode = '42501';
    end if;
    -- Con un usuario informado: el cliente envía y el profesional revisa (el job corre sin usuario).
    if new.status is distinct from old.status
      and (select auth.uid()) is not null
      and (select auth.uid()) is distinct from (case new.status when 'submitted' then old.client_id else old.professional_id end) then
      raise exception 'checkin transition not allowed' using errcode = '42501';
    end if;
    -- Una vez enviado, el envío no se toca; una vez revisado, nada.
    if old.status <> 'pending' and (
      new.submitted_at is distinct from old.submitted_at
      or new.client_updated_at is distinct from old.client_updated_at
    ) then
      raise exception 'submitted checkin is immutable' using errcode = '42501';
    end if;
    if old.status = 'reviewed' and (
      new.reviewed_at is distinct from old.reviewed_at
      or new.professional_feedback is distinct from old.professional_feedback
    ) then
      raise exception 'reviewed checkin is immutable' using errcode = '42501';
    end if;
    -- No se envía sin las respuestas de las preguntas obligatorias vigentes.
    if old.status = 'pending' and new.status = 'submitted' and exists (
      select 1
      from public.checkin_questions q
      where q.template_id = new.template_id and q.required and q.archived_at is null
        and not exists (select 1 from public.checkin_answers a where a.checkin_id = new.id and a.question_id = q.id)
    ) then
      raise exception 'checkin is incomplete' using errcode = '23514';
    end if;
  end if;
  -- Las horas se acotan entre 2000-01-01 y ahora (un NULL se deja pasar: lo rechaza el NOT NULL, no se disfraza de 2000-01-01).
  if new.client_updated_at is not null then
    new.client_updated_at := least(greatest(new.client_updated_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  if new.submitted_at is not null then
    new.submitted_at := least(greatest(new.submitted_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  if new.reviewed_at is not null then
    new.reviewed_at := least(greatest(new.reviewed_at, timestamptz '2000-01-01 00:00+00'), now());
  end if;
  return new;
end;
$$;
revoke all on function private.prepare_checkin() from public, anon, authenticated;

create trigger checkins_prepare
before insert or update on public.checkins
for each row execute function private.prepare_checkin();

-- Enviar un check-in es actividad del cliente (y el último check-in).
create function private.touch_activity_from_checkin() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status = 'submitted' then
    insert into public.client_activity as a (client_id, last_activity_at, last_checkin_at)
    values (new.client_id, new.client_updated_at, new.submitted_at)
    on conflict (client_id) do update
    set last_activity_at = greatest(a.last_activity_at, excluded.last_activity_at),
        last_checkin_at = greatest(a.last_checkin_at, excluded.last_checkin_at);
  end if;
  return null;
end;
$$;
revoke all on function private.touch_activity_from_checkin() from public, anon, authenticated;

create trigger checkins_touch_activity
after update on public.checkins
for each row execute function private.touch_activity_from_checkin();

-- La respuesta es de una pregunta de la plantilla del check-in, encaja con ella y se escribe mientras el check-in está
-- pendiente. Copia del check-in a los dos profesionales y del texto y el tipo de la pregunta. Un check-in o una pregunta ajenos
-- o inexistentes dan cada uno el mismo error.
create function private.prepare_checkin_answer() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_checkin public.checkins%rowtype;
  v_question public.checkin_questions%rowtype;
  v_options jsonb;
  v_max_length integer;
  v_ok boolean := true;
begin
  -- Se bloquea la fila: si otra sesión está enviando el check-in, se espera y se vuelve a leer su estado.
  select * into v_checkin from public.checkins c where c.id = new.checkin_id for share;
  if not found or ((select auth.uid()) is not null and v_checkin.client_id <> (select auth.uid())) then
    raise exception 'checkin not available' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (
    new.id is distinct from old.id
    or new.checkin_id is distinct from old.checkin_id
    or new.client_id is distinct from old.client_id
    or new.professional_id is distinct from old.professional_id
    or new.question_id is distinct from old.question_id
    or new.question_label is distinct from old.question_label
    or new.question_type is distinct from old.question_type
  ) then
    raise exception 'checkin answer key is immutable' using errcode = '42501';
  end if;
  if v_checkin.status <> 'pending' then
    raise exception 'checkin is not open' using errcode = '55000';
  end if;
  select * into v_question
  from public.checkin_questions q
  where q.id = new.question_id and q.template_id = v_checkin.template_id;
  if not found then
    raise exception 'question not available' using errcode = '42501';
  end if;
  -- El valor encaja con la configuración de la pregunta (el tipo lo comprueba el CHECK de la tabla).
  v_options := v_question.config -> 'options';
  if v_question.type = 'number' then
    v_ok := new.value_number is not null
      and (not v_question.config ? 'min' or new.value_number >= (v_question.config ->> 'min')::numeric)
      and (not v_question.config ? 'max' or new.value_number <= (v_question.config ->> 'max')::numeric);
  elsif v_question.type = 'single_choice' then
    v_ok := new.value_text is not null and v_options ? new.value_text;
  elsif v_question.type = 'multi_choice' then
    v_ok := new.value_json is not null and pg_catalog.jsonb_typeof(new.value_json) = 'array';
    if v_ok then
      v_ok := pg_catalog.jsonb_array_length(new.value_json) between 1 and pg_catalog.jsonb_array_length(v_options)
        and not exists (
          select 1 from pg_catalog.jsonb_array_elements(new.value_json) as e
          where pg_catalog.jsonb_typeof(e) <> 'string' or not (v_options ? (e #>> '{}'))
        )
        and (select pg_catalog.count(distinct e #>> '{}') from pg_catalog.jsonb_array_elements(new.value_json) as e)
          = pg_catalog.jsonb_array_length(new.value_json);
    end if;
  elsif v_question.type = 'text' then
    v_max_length := coalesce((v_question.config ->> 'max_length')::integer, 2000);
    v_ok := new.value_text is not null
      and pg_catalog.char_length(new.value_text) between 1 and v_max_length
      and private.is_visible_text(new.value_text);
  end if;
  if not v_ok then
    raise exception 'answer does not match the question' using errcode = '23514';
  end if;
  new.client_id := v_checkin.client_id;
  new.professional_id := v_checkin.professional_id;
  new.question_label := v_question.label;
  new.question_type := v_question.type;
  return new;
end;
$$;
revoke all on function private.prepare_checkin_answer() from public, anon, authenticated;

create trigger checkin_answers_prepare
before insert or update on public.checkin_answers
for each row execute function private.prepare_checkin_answer();

-- 8. RLS y permisos -----------------------------------------------------------------------------------------------
alter table public.checkin_templates enable row level security;
alter table public.checkin_questions enable row level security;
alter table public.checkins enable row level security;
alter table public.checkin_answers enable row level security;

grant select on public.checkin_templates, public.checkin_questions, public.checkins, public.checkin_answers to authenticated;
grant insert (professional_id, name, is_default) on public.checkin_templates to authenticated;
grant update (name, is_default, archived_at) on public.checkin_templates to authenticated;
grant insert (template_id, position, type, label, help, required, config) on public.checkin_questions to authenticated;
grant update (position, archived_at) on public.checkin_questions to authenticated;

-- En línea y sin leer checkin_templates en la parte del profesional: con `insert … returning` Postgres aplica esta política a la
-- fila recién creada y una función STABLE que consulta la tabla no la ve todavía (como en plans).
create policy checkin_templates_select on public.checkin_templates
  for select to authenticated
  using (professional_id = (select auth.uid()) or id in (select private.my_client_template_ids()));

create policy checkin_templates_insert_own on public.checkin_templates
  for insert to authenticated
  with check (professional_id = (select auth.uid()));

create policy checkin_templates_update_own on public.checkin_templates
  for update to authenticated
  using (professional_id = (select auth.uid()))
  with check (professional_id = (select auth.uid()));

create policy checkin_questions_select on public.checkin_questions
  for select to authenticated
  using (template_id in (select private.my_template_ids()));

create policy checkin_questions_insert_own on public.checkin_questions
  for insert to authenticated
  with check (template_id in (select private.my_editable_template_ids()));

create policy checkin_questions_update_own on public.checkin_questions
  for update to authenticated
  using (template_id in (select private.my_editable_template_ids()))
  with check (template_id in (select private.my_editable_template_ids()));

create policy checkins_select on public.checkins
  for select to authenticated
  using (
    client_id = (select auth.uid())
    or (professional_id = (select auth.uid()) and client_id in (select private.my_client_ids()))
  );

create policy checkin_answers_select on public.checkin_answers
  for select to authenticated
  using (
    client_id = (select auth.uid())
    or (professional_id = (select auth.uid()) and client_id in (select private.my_client_ids()))
  );
