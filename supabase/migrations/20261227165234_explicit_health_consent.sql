-- T10.5 · Migración 044: el permiso de los datos de salud lo exige la base, no la app (ADR 0096).
--
-- La 035 paraba lo que viniera después de RETIRAR el permiso, pero daba por bueno no haber contestado nunca, porque la app guarda la respuesta
-- antes de terminar el alta (ADR 0016). Eso es una garantía de la app, no de la base: llamando a la API se podía completar el alta con un código,
-- quedar vinculado y registrar el peso sin que constara ningún consentimiento, que es la base legal del tratamiento (art. 9.2.a, plan §7.1).
-- Ahora hace falta que la ÚLTIMA respuesta sea que sí, para vincularse y para guardar peso, medidas y fotos.
--
-- Los vínculos y las filas que ya estén no se tocan (los triggers solo miran lo que se escribe). El permiso de las FOTOS sigue igual (036): no haber
-- contestado es la decisión abierta de la 011 (T0.14, §5.4), y el profesional no las ve sin un sí expreso (`my_photo_client_ids`).
--
-- Además, los triggers de peso y fotos decían si OTRA persona había retirado su permiso: se ejecutan antes que el `WITH CHECK` de la RLS y miraban el
-- `client_id` que mandara cualquiera, así que un exprofesional distinguía «consent_missing» del error de siempre. Una fila ajena la rechaza la
-- RLS, con el mismo error para todas; aquí solo se mira el permiso de quien escribe lo suyo.

create function private.health_consent_given(p_client uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select c.granted
    from public.consents c
    where c.user_id = p_client and c.purpose = 'health_data'
    order by c.id desc
    limit 1
  ), false);
$$;
-- Nadie la llama por la API: solo los triggers de abajo, que se ejecutan con los permisos de su dueño.
revoke all on function private.health_consent_given(uuid) from public, anon, authenticated;

-- ¿Es una fila de otra persona? Sin sesión (la semilla, un job) no lo es de nadie: ahí manda el permiso, como siempre.
create function private.is_someone_elses(p_client uuid) returns boolean
language sql
stable
set search_path = ''
as $$
  select (select auth.uid()) is not null and p_client is distinct from (select auth.uid());
$$;
revoke all on function private.is_someone_elses(uuid) from public, anon, authenticated;

create or replace function private.require_health_consent_for_link() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- El mismo bloqueo que `record_consent`: una retirada simultánea espera a que este vínculo exista (y lo termina), o este la ve.
  perform pg_advisory_xact_lock(hashtextextended('consent:' || new.client_id::text || ':health_data', 0));
  if not private.health_consent_given(new.client_id) then
    raise exception 'consent_missing' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function private.require_health_consent() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_someone_elses(new.client_id) then
    return new;
  end if;
  if not private.health_consent_given(new.client_id) then
    raise exception 'consent_missing' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Igual que en la 036 salvo la primera condición.
create or replace function private.require_photo_consent() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_someone_elses(new.client_id) then
    return new;
  end if;
  if not coalesce((
    select c.granted
    from public.consents c
    where c.user_id = new.client_id and c.purpose = 'progress_photos'
    order by c.id desc
    limit 1
  ), true) then
    raise exception 'consent_missing' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop function private.health_consent_withdrawn(uuid);
